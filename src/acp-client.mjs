import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';

export class AcpError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'AcpError';
    this.code = code;
    Object.assign(this, extra);
  }
}

const error = (code, message, extra) => new AcpError(code, message, extra);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const normalize = value => String(value).toLowerCase().replace(/[\s_-]/g, '');
const choices = options => (options || []).flatMap(option => Array.isArray(option.options) ? choices(option.options) : [option]);

function rpcError(value, method) {
  // Never propagate arbitrary server diagnostics: they can contain prompts or credentials.
  const message = typeof value?.message === 'string' ? value.message : '';
  const extra = { rpcCode: value?.code, method };
  if (/auth(?:entication)?[ _-]?(?:required|failed)|sign.?in|unauthenticated|credentials|login required/i.test(message)) {
    return error('agy_auth_required', 'Google sign-in is required; run agy acp --login on the AGY host.', extra);
  }
  if (/quota|rate.?limit|resource_exhausted|insufficient.*credit/i.test(message)) {
    return error('agy_quota_exceeded', 'Antigravity reports an account usage limit. Check its official usage page.', extra);
  }
  if (value?.code === -32601) return error('agy_method_unsupported', `Antigravity does not support ${method}.`, extra);
  if (value?.code === -32602) return error('agy_invalid_parameters', `Antigravity rejected the parameters for ${method}.`, extra);
  return error('agy_rpc_failed', `Antigravity could not complete ${method}.`, extra);
}

/** A client of the original AGY runtime. It never executes model tool calls itself. */
export class AcpClient extends EventEmitter {
  constructor({ binary, env = process.env, prefixArgs = [], requestTimeoutMs = 45_000,
    startupTimeoutMs = 90_000, turnTimeoutMs = 900_000, cancelTimeoutMs = 8_000,
    shutdownGraceMs = 1_500, maxMessageBytes = 8 * 1024 * 1024 } = {}) {
    super();
    if (!binary) throw new TypeError('An Antigravity executable is required.');
    Object.assign(this, { binary, env, prefixArgs, requestTimeoutMs, startupTimeoutMs,
      turnTimeoutMs, cancelTimeoutMs, shutdownGraceMs, maxMessageBytes });
    this.sessionId = null;
    this.capabilities = {};
    this.authMethods = [];
    this.configOptions = [];
    this.sessionInfo = null;
    this.models = null;
    this.modes = null;
    this.tier = null;
    this.agentInfo = null;
    this.usage = null;
    this._pending = new Map();
    this._permissions = new Map();
    this._toolCalls = new Map();
    this._nextId = 1;
    this._buffer = '';
    this._ready = false;
    this._expectedExit = false;
    this._closed = false;
    this._turn = null;
  }

  get running() { return this._ready && !this._closed && !!this.child && this.child.exitCode === null && this.child.signalCode === null; }

  start(options) {
    if (this._startPromise) return this._startPromise;
    this._startPromise = this._start(options);
    return this._startPromise;
  }

  async _start({ sessionId, cwd, mcpServers = [], agent, geminiDir, appDataDir,
    sandbox = true, includeDefaultCustomizations = false, additionalDirectories = [] } = {}) {
    if (this._closed) throw error('agy_closed', 'This Antigravity connection is closed.');
    if (typeof cwd !== 'string' || !cwd.startsWith('/')) throw new TypeError('An absolute workspace directory is required.');
    const args = [...this.prefixArgs, 'acp', '--process-per-session', '--disable-telemetry',
      `--include-default-customizations=${Boolean(includeDefaultCustomizations)}`];
    for (const [flag, value] of [['--agent', agent], ['--gemini-dir', geminiDir], ['--app-data-dir', appDataDir]]) {
      if (value) args.push(flag, value);
    }
    if (sandbox) args.push('--sandbox');
    for (const directory of additionalDirectories) args.push('--add-dir', directory);
    this._processGroup = process.platform !== 'win32';
    this.child = spawn(this.binary, args, {
      cwd, env: this.env, stdio: ['pipe', 'pipe', 'pipe'], detached: this._processGroup,
    });
    this._exitPromise = new Promise(resolve => { this._resolveExit = resolve; });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', chunk => this._read(chunk));
    // CLI logs can contain request bodies. Drain them without forwarding or retaining them.
    this.child.stderr.resume();
    this.child.stdin.on('error', () => this._fatal(error('agy_pipe_closed', 'The Antigravity connection closed.')));
    this.child.on('error', () => this._fatal(error('agy_start_failed', 'The official Antigravity executable could not be started.')));
    this.child.once('close', (code, signal) => {
      this._ready = false;
      this._closed = true;
      this._failPending(this._failure || error('agy_process_exited', 'Antigravity exited before the operation completed.', { exitCode: code }));
      this._permissions.clear();
      this._resolveExit({ code, signal });
      this.emit('exit', { code, signal, expected: this._expectedExit });
    });
    try {
      const initialized = await this._request('initialize', {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: 'counterpoint', title: 'Counterpoint', version: '1.0.0' },
      }, this.startupTimeoutMs);
      if (initialized?.protocolVersion !== 1) throw error('agy_protocol_unsupported', 'Antigravity returned an unsupported ACP protocol version.');
      this.capabilities = initialized.agentCapabilities || {};
      this.authMethods = initialized.authMethods || [];
      this.agentInfo = initialized.agentInfo || null;
      let method = 'session/new';
      const params = { cwd, mcpServers };
      if (sessionId) {
        if (this.capabilities.sessionCapabilities?.resume) method = 'session/resume';
        else if (this.capabilities.loadSession) method = 'session/load';
        else throw error('agy_resume_unsupported', 'This Antigravity version cannot restore the saved conversation.');
        this.sessionId = sessionId;
        params.sessionId = sessionId;
      }
      this._replaying = method === 'session/load';
      const session = await this._request(method, params, this.startupTimeoutMs);
      this._replaying = false;
      this.sessionId = session?.sessionId || sessionId;
      if (!this.sessionId) throw error('agy_invalid_session', 'Antigravity did not return a conversation ID.');
      this._sessionState(session);
      this._ready = true;
      return this;
    } catch (cause) {
      this._replaying = false;
      await this.close();
      throw cause;
    }
  }

  _sessionState(value) {
    if (!value || typeof value !== 'object') return;
    this.sessionInfo = { ...(this.sessionInfo || {}), ...value };
    if (Array.isArray(value.configOptions)) this.configOptions = value.configOptions;
    if (value.models) this.models = value.models;
    if (value.modes) this.modes = value.modes;
    if (value._meta?.antigravity?.tier) this.tier = value._meta.antigravity.tier;
  }

  async configure({ model, effort, mode } = {}) {
    for (const [kind, value] of [['model', model], ['effort', effort], ['mode', mode]]) {
      if (value == null || value === '' || (kind !== 'mode' && value === 'auto')) continue;
      const option = kind !== 'effort'
        ? this.configOptions.find(item => item.category === kind || item.id === kind)
        : this.configOptions.find(item => /effort|think|reason|thought/i.test(`${item.id} ${item.name}`));
      if (!option) throw error(`agy_${kind}_unsupported`, `Antigravity did not expose a ${kind} selector for this session.`);
      const wanted = kind === 'effort' && normalize(value) === 'xhigh' ? ['xhigh', 'extra'] : [normalize(value)];
      const selected = choices(option.options).find(item => wanted.includes(normalize(item.value)) || wanted.includes(normalize(item.name)));
      if (!selected) throw error(`agy_invalid_${kind}`, `Choose a ${kind} offered by Antigravity for this account.`);
      if (option.currentValue === selected.value) continue;
      const result = await this._request('session/set_config_option', {
        sessionId: this.sessionId, configId: option.id, value: selected.value,
      });
      if (Array.isArray(result?.configOptions)) this._sessionState(result);
      else throw error('agy_invalid_config', 'Antigravity did not confirm the selected session configuration.');
    }
    return this.configOptions;
  }

  async prompt(text, { signal, model, effort, mode, images = [], onDelta, onActivity, onStarted } = {}) {
    if (!this.running) throw error('agy_not_ready', 'Antigravity is not connected.');
    if (this._turn) throw error('agy_session_busy', 'This Antigravity conversation already has an active turn.');
    if (typeof text !== 'string') throw new TypeError('The prompt must be text.');
    if (images.length && this.capabilities.promptCapabilities?.image !== true) throw error('agy_image_unsupported', 'This AGY session cannot receive images.');
    const turn = { text: '', images: [], skipped: 0, onDelta, onActivity, sent: false, cancelled: false };
    this._turn = turn;
    this._toolCalls.clear();
    const aborted = () => { void this.cancel(); };
    signal?.addEventListener('abort', aborted, { once: true });
    let timeout;
    try {
      await this.configure({ model, effort, mode });
      if (signal?.aborted || turn.cancelled) return { sessionId: this.sessionId, stopReason: 'cancelled', text: '' };
      onStarted?.({ sessionId: this.sessionId });
      turn.sent = true;
      if (this.turnTimeoutMs > 0) timeout = setTimeout(() => {
        turn.timeoutError = error('agy_turn_timeout', 'The Antigravity turn exceeded its time limit.');
        void this.cancel();
      }, this.turnTimeoutMs);
      const result = await this._request('session/prompt', {
        sessionId: this.sessionId, prompt: [{ type: 'text', text }, ...images],
      }, 0);
      if (turn.timeoutError) throw turn.timeoutError;
      if (turn.callbackError) throw turn.callbackError;
      if (typeof result?.stopReason !== 'string') throw error('agy_incomplete_turn', 'Antigravity did not confirm that the turn completed.');
      return { sessionId: this.sessionId, stopReason: result.stopReason, text: turn.text, images: turn.images, skipped: turn.skipped, usage: this.usage };
    } finally {
      clearTimeout(timeout);
      clearTimeout(turn.cancelTimer);
      signal?.removeEventListener('abort', aborted);
      for (const id of this._permissions.keys()) this._respondPermission(id, null);
      this._turn = null;
    }
  }

  async cancel() {
    const turn = this._turn;
    if (!turn || turn.cancelled) return;
    turn.cancelled = true;
    for (const id of this._permissions.keys()) this._respondPermission(id, null);
    if (!turn.sent || this._closed) return;
    try { this._write({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.sessionId } }); }
    catch { return; }
    turn.cancelTimer = setTimeout(() => {
      this._fatal(error('agy_cancel_timeout', 'Antigravity did not acknowledge cancellation; its process was stopped.'));
    }, this.cancelTimeoutMs);
  }

  _read(chunk) {
    if (this._closed) return;
    this._buffer += chunk;
    let newline;
    while ((newline = this._buffer.indexOf('\n')) >= 0) {
      const line = this._buffer.slice(0, newline);
      this._buffer = this._buffer.slice(newline + 1);
      if (!line.trim()) continue;
      if (Buffer.byteLength(line) > this.maxMessageBytes) {
        this._fatal(error('agy_message_too_large', 'Antigravity returned an oversized protocol message.'));
        return;
      }
      let message;
      try { message = JSON.parse(line); }
      catch { this._fatal(error('agy_invalid_protocol', 'Antigravity returned invalid ACP output.')); return; }
      if (!message || message.jsonrpc !== '2.0') {
        this._fatal(error('agy_invalid_protocol', 'Antigravity returned invalid ACP output.'));
        return;
      }
      this._receive(message);
      if (this._closed) return;
    }
    if (Buffer.byteLength(this._buffer) > this.maxMessageBytes) this._fatal(error('agy_message_too_large', 'Antigravity returned an oversized protocol message.'));
  }

  _receive(message) {
    if (!message.method && has(message, 'id')) {
      const request = this._pending.get(message.id);
      if (!request) return;
      this._pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.reject(rpcError(message.error, request.method));
      else if (has(message, 'result')) request.resolve(message.result);
      else request.reject(error('agy_invalid_response', 'Antigravity returned an incomplete RPC response.'));
      return;
    }
    const params = message.params || {};
    if (message.method === 'session/update') {
      if (this.sessionId && params.sessionId !== this.sessionId) return;
      let update = params.update;
      if (!update || typeof update.sessionUpdate !== 'string') return;
      if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
        const present = Object.fromEntries(Object.entries(update).filter(([key, value]) => !(['rawInput', 'rawOutput'].includes(key) && value == null)));
        update = { ...(this._toolCalls.get(update.toolCallId) || {}), ...present };
        this._toolCalls.set(update.toolCallId, update);
      }
      if (update.sessionUpdate === 'config_option_update') this._sessionState(update);
      if (update._meta?.antigravity?.tier) this.tier = update._meta.antigravity.tier;
      if (update.sessionUpdate === 'usage_update') this.usage = update;
      this.emit('update', update, { sessionId: params.sessionId, replay: Boolean(this._replaying) });
      const turn = this._turn;
      if (!turn || this._replaying) return;
      try {
        if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
          const delta = update.content.text || '';
          turn.text += delta;
          turn.onDelta?.(delta, update);
        } else if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'image') {
          const {mimeType, data} = update.content;
          if (turn.images.length < 4 && typeof data === 'string' && data.length <= 5592408) turn.images.push({mimeType, data});
          else turn.skipped++;
        } else turn.onActivity?.(update);
      } catch {
        turn.callbackError = error('agy_stream_callback_failed', 'The Antigravity output handler failed.');
        void this.cancel();
      }
      return;
    }
    if (message.method === 'session/request_permission' && has(message, 'id')) {
      const call = params.toolCall || {};
      const present = Object.fromEntries(Object.entries(call).filter(([key, value]) => !(['rawInput', 'rawOutput'].includes(key) && value == null)));
      const toolCall = { ...(this._toolCalls.get(call.toolCallId) || {}), ...present };
      const options = Array.isArray(params.options) ? params.options : [];
      this._permissions.set(message.id, { options });
      const request = { id: message.id, sessionId: params.sessionId, toolCall, options,
        respond: optionId => this._respondPermission(message.id, optionId) };
      if (this._turn?.cancelled || this.listenerCount('permission') === 0) request.respond(null);
      else this.emit('permission', request);
      return;
    }
    if (has(message, 'id')) this._write({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Client method not supported' } });
  }

  _respondPermission(id, optionId) {
    const request = this._permissions.get(id);
    if (!request) return false;
    if (optionId != null && !request.options.some(option => option.optionId === optionId)) return false;
    this._permissions.delete(id);
    if (this._closed) return false;
    const outcome = optionId == null ? { outcome: 'cancelled' } : { outcome: 'selected', optionId };
    try { this._write({ jsonrpc: '2.0', id, result: { outcome } }); return true; }
    catch { return false; }
  }

  _request(method, params, timeoutMs = this.requestTimeoutMs) {
    return new Promise((resolve, reject) => {
      const id = this._nextId++;
      const request = { method, resolve, reject };
      if (timeoutMs > 0) request.timer = setTimeout(() => {
        this._pending.delete(id);
        const cause = error('agy_request_timeout', `Antigravity did not answer ${method} in time.`, { method });
        reject(cause);
        this._fatal(cause);
      }, timeoutMs);
      this._pending.set(id, request);
      try { this._write({ jsonrpc: '2.0', id, method, params }); }
      catch (cause) { this._pending.delete(id); clearTimeout(request.timer); reject(cause); }
    });
  }

  _write(message) {
    if (this._closed || !this.child?.stdin?.writable) throw error('agy_pipe_closed', 'The Antigravity connection is not writable.');
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  _failPending(cause) {
    for (const request of this._pending.values()) { clearTimeout(request.timer); request.reject(cause); }
    this._pending.clear();
  }

  _fatal(cause) {
    if (this._failure || this._closed) return;
    this._failure = cause;
    this._failPending(cause);
    void this.close();
  }

  _kill(signal) {
    if (!this.child?.pid) return;
    try {
      if (this._processGroup) process.kill(-this.child.pid, signal);
      else this.child.kill(signal);
    } catch { /* Already exited. */ }
  }

  close() {
    if (this._closePromise) return this._closePromise;
    this._expectedExit = true;
    this._ready = false;
    for (const id of this._permissions.keys()) this._respondPermission(id, null);
    this._closed = true;
    this._failPending(this._failure || error('agy_closed', 'The Antigravity connection was closed.'));
    if (!this.child) return Promise.resolve();
    this.child.stdin.end();
    this._kill('SIGTERM');
    this._closePromise = new Promise(resolve => {
      const timer = setTimeout(() => { this._kill('SIGKILL'); resolve(); }, this.shutdownGraceMs);
      this._exitPromise.then(() => { clearTimeout(timer); resolve(); });
    });
    return this._closePromise;
  }
}
