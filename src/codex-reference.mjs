import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,readFile,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,relative,resolve,isAbsolute} from 'node:path';

const error=(code,message)=>Object.assign(Error(message),{code});
const idPattern=/^[a-zA-Z0-9_:-]{1,160}$/;
const instructions='你是复调的工程成员。只处理这次工作群派给你的任务；不要碰私人会话或账号资料。先核对工作区和权限，不自行部署或对外发送内容。给出结果、实际验证和还没验证的部分。';
const effortOptions=new Set(['','auto','minimal','low','medium','high','xhigh']);
const inside=(parent,child)=>{const r=relative(parent,child);return !r||(!r.startsWith('..')&&!isAbsolute(r));};
function rpcError(o){
  return /unauthori[sz]ed|login required|not logged in|authentication|\b401\b/i.test(String(o?.message||''))
    ?error('codex_auth_required','请先在复调的 Codex 专用目录登录。')
    :error('codex_request_failed','Codex 拒绝了请求，请检查 CLI 版本、账户和工程设置。');
}

export async function loadCodexProfile({data,env=process.env}){
  if(!['linux','darwin'].includes(process.platform))throw Error('Codex 参考接入仅面向 macOS / Linux。');
  let cfg={};
  if(env.TERMINAL_CODEX_PROFILE){
    const bytes=await readFile(resolve(env.TERMINAL_CODEX_PROFILE));
    if(bytes.length>32768)throw Error('Codex 工程配置不能超过 32 KiB。');
    try{cfg=JSON.parse(bytes.toString('utf8'));}catch{throw Error('Codex 工程配置不是有效 JSON。');}
  }
  if(!cfg||typeof cfg!=='object'||Array.isArray(cfg)||Object.keys(cfg).some(k=>!['model','effort','instructions'].includes(k)))throw Error('Codex 工程配置支持 model、effort、instructions。');
  if(cfg.model!==undefined&&(typeof cfg.model!=='string'||!/^[a-zA-Z0-9._-]{0,120}$/.test(cfg.model)))throw Error('Codex 模型字段格式错误。');
  if(cfg.effort!==undefined&&!effortOptions.has(cfg.effort))throw Error('Codex 推理强度字段格式错误。');
  if(cfg.instructions!==undefined&&(typeof cfg.instructions!=='string'||cfg.instructions.length>10000))throw Error('Codex 工程指令不能超过 10,000 字。');
  const userHome=await realpath(homedir());
  const home=resolve(data,'codex-home'),workspace=resolve(data,'codex-workspace');
  // Reject symlinked roots that point outside the application’s local data directory.
  await mkdir(resolve(data),{recursive:true,mode:0o700});
  const root=await realpath(resolve(data));
  await mkdir(home,{recursive:true,mode:0o700});await mkdir(workspace,{recursive:true,mode:0o700});
  const cleanHome=await realpath(home),cwd=await realpath(workspace);
  if(!inside(root,cleanHome)||!inside(root,cwd)||inside(cleanHome,cwd)||inside(cwd,cleanHome)||cleanHome===userHome||cwd===userHome||cleanHome===root||cwd===root)throw Error('Codex 登录目录和工作区必须位于本地数据目录且彼此分开。');
  const binary=env.TERMINAL_CODEX_BIN||'codex';
  const childEnv={HOME:cleanHome,CODEX_HOME:cleanHome,PATH:env.PATH||'/usr/bin:/bin',LANG:env.LANG||'C.UTF-8'};
  if(env.USER)childEnv.USER=env.USER;
  const profile={home:cleanHome,cwd,binary,env:childEnv,model:cfg.model||'',effort:cfg.effort==='auto'?'':cfg.effort||'',instructions:cfg.instructions||instructions};
  return {...profile,fingerprint:createHash('sha256').update(JSON.stringify([cleanHome,cwd,binary,profile.model,profile.effort,profile.instructions])).digest('hex').slice(0,24)};
}

class AppServer {
  #id=0; #pending=new Map(); #buffer=''; #stop; #exited; #onEvent;
  constructor(profile,onEvent){
    this.#onEvent=onEvent;
    // No network listening socket, no personal environment or keychain login storage.
    this.child=spawn(profile.binary,['app-server','--listen','stdio://','-c','cli_auth_credentials_store="file"','-c','web_search="disabled"','-c','project_doc_max_bytes=0'],{
      cwd:profile.cwd,env:profile.env,detached:true,stdio:['pipe','pipe','pipe']
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data',text=>this.#read(text));
    this.child.stderr.resume();  // Do not forward CLI diagnostics: they may contain task content.
    this.child.stdin.on('error',()=>this.#fail(error('codex_disconnected','Codex 连接已断开。')));
    this.child.once('error',()=>this.#fail(error('codex_start_failed','找不到 Codex CLI。请核对 TERMINAL_CODEX_BIN。')));
    this.#exited=new Promise(resolve=>this.child.once('close',()=>{this.#fail(error('codex_process_exited','Codex 进程已退出。'));resolve();}));
  }
  #fail(e){
    this.failure??=e;
    for(const req of this.#pending.values()){clearTimeout(req.timer);req.reject(this.failure);}
    this.#pending.clear();
    this.#onEvent(null,this.failure);
  }
  #read(text){
    if(this.failure)return;
    this.#buffer+=text;
    if(Buffer.byteLength(this.#buffer)>40*1024*1024){this.#fail(error('codex_msg_too_large','Codex 事件过大。'));void this.close();return;}
    let cut;
    while((cut=this.#buffer.indexOf('\n'))>=0){
      const line=this.#buffer.slice(0,cut);
      this.#buffer=this.#buffer.slice(cut+1);
      if(!line.trim())continue;
      let msg;
      try{msg=JSON.parse(line);}catch{this.#fail(error('codex_protocol','Codex 返回了无效消息。'));void this.close();return;}
      if(msg?.method&&Object.hasOwn(msg,'id')){
        // Fail closed for server-initiated approvals, dynamic tools and other requests.
        this.#send({id:msg.id,error:{code:-32601,message:'此接入不批准额外权限或外部工具请求。'}});
      }else if(msg?.method)this.#onEvent(msg);
      else if(msg&&Object.hasOwn(msg,'id')){
        const req=this.#pending.get(msg.id);
        if(!req)continue;
        this.#pending.delete(msg.id);clearTimeout(req.timer);
        if(msg.error)req.reject(rpcError(msg.error));
        else req.resolve(msg.result);
      }
    }
  }
  #send(message){
    if(this.failure||!this.child.stdin.writable)return false;
    this.child.stdin.write(JSON.stringify(message)+'\n',err=>{if(err)this.#fail(error('codex_disconnected','Codex 连接已断开。'));});
    return true;
  }
  call(method,params,timeout=20000){
    if(this.failure)return Promise.reject(this.failure);
    const id=++this.#id;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        this.#pending.delete(id);
        reject(error('codex_timeout','Codex 未在预期时间内响应。'));
      },timeout);
      this.#pending.set(id,{resolve,reject,timer});
      if(!this.#send({id,method,params})){
        this.#pending.delete(id);clearTimeout(timer);reject(error('codex_disconnected','Codex 连接已断开。'));
      }
    });
  }
  notify(method,params){this.#send(params===undefined?{method}:{method,params});}
  close(){
    if(this.#stop)return this.#stop;
    this.#stop=(async()=>{
      this.#fail(error('codex_disconnected','Codex 连接已关闭。'));
      if(!this.child.pid||this.child.exitCode!==null||this.child.signalCode!==null)return;
      this.child.stdin.end();
      try{process.kill(-this.child.pid,'SIGTERM');}catch{}
      let timer;
      try{await Promise.race([this.#exited,new Promise(resolve=>{
        timer=setTimeout(()=>{try{process.kill(-this.child.pid,'SIGKILL');}catch{}resolve();},1500);
      })]);}finally{clearTimeout(timer);}
    })();
    return this.#stop;
  }
}

export function createCodexReference({profile,getSession,rememberSession}){
  let connection,thread,opening,active,closed=false;
  const sandboxPolicy={type:'workspaceWrite',networkAccess:false,writableRoots:[profile.cwd],excludeTmpdirEnvVar:true,excludeSlashTmp:true};
  function onEvent(message,failure){
    const turn=active;if(!turn)return;
    if(failure){turn.reject(failure);return;}
    const p=message.params||{};
    if(p.threadId!==turn.thread)return;
    const candidate=p.turnId??p.turn?.id;
    if(!candidate||!idPattern.test(candidate))return;
    if(turn.id!==candidate){
      if(!turn.id&&turn.early.length<200)turn.early.push(message);
      return;
    }
    try{
      if(message.method==='item/agentMessage/delta'){
        if(typeof p.delta==='string'&&turn.text.length+p.delta.length<=1_000_000){
          turn.text+=p.delta;turn.hooks.delta?.(p.delta);
        }
      }else if(['item/started','item/completed'].includes(message.method)){
        const item=p.item||{},finished=message.method==='item/completed';
        if(finished&&item.type==='agentMessage'&&typeof item.text==='string'&&item.text.length<=1_000_000)turn.final=item.text;
        if(item.type==='commandExecution'&&typeof item.command==='string'){
          turn.hooks.workbench?.({id:item.id,kind:'command',name:'终端命令',command:item.command.slice(0,1200),
            status:finished?(item.status==='failed'?'failed':'completed'):'running'});
        }else if(['mcpToolCall','dynamicToolCall','fileChange','webSearch'].includes(item.type)){
          turn.hooks.workbench?.({id:item.id,kind:'tool',name:item.type==='fileChange'?'修改文件':'调用工具',
            status:finished?(item.status==='failed'?'failed':'completed'):'running'});
        }
      }else if(message.method==='turn/completed'){
        if(p.turn?.status==='completed')turn.resolve({text:turn.final||turn.text});
        else if(turn.hooks.signal.aborted)turn.resolve({text:''});
        else turn.reject(rpcError(p.turn?.error));
      }
    }catch{turn.reject(error('codex_stream_failed','工作台暂时读不到 Codex 更新。'));}
  }
  async function reset(current){
    if(connection===current){connection=null;thread=null;}
    await current?.close();
  }
  async function ready(){
    if(closed)throw error('codex_disconnected','Codex 已关闭。');
    if(connection&&!connection.failure&&thread)return {server:connection,thread};
    if(opening)return opening;
    const current=new AppServer(profile,onEvent);connection=current;thread=null;
    opening=(async()=>{
      try{
        await current.call('initialize',{clientInfo:{name:'fudiao',title:'复调',version:'0.1.0'},capabilities:{experimentalApi:false}});
        current.notify('initialized');
        const saved=getSession();
        if(saved&&!idPattern.test(saved))throw error('codex_bad_session','保存的 Codex 会话编号无效。');
        const params={cwd:profile.cwd,approvalPolicy:'never',sandbox:'workspace-write',developerInstructions:profile.instructions,
          ...(profile.model?{model:profile.model}:{})};
        const reply=await current.call(saved?'thread/resume':'thread/start',saved?{...params,threadId:saved,excludeTurns:true}:params);
        if(!idPattern.test(reply?.thread?.id||'')||(saved&&reply.thread.id!==saved))throw error('codex_bad_session','Codex 返回了不同的线程，未继续运行。');
        thread=reply.thread.id;rememberSession(thread);
        return {server:current,thread};
      }catch(e){await reset(current);throw e;}
      finally{opening=null;}
    })();
    return opening;
  }
  return {
    async run(prompt,hooks){
      const {signal}=hooks;
      signal.throwIfAborted();
      if(active)throw error('codex_busy','Codex 正在处理另一件任务。');
      const {server,thread:threadId}=await ready();
      signal.throwIfAborted();
      if(active)throw error('codex_busy','Codex 正在处理另一件任务。');
      let resolve,reject,interruption,endTimer;
      const done=new Promise((yes,no)=>{resolve=yes;reject=no;});done.catch(()=>{});
      const turn=active={id:null,thread:threadId,hooks,text:'',final:'',early:[],resolve,reject};
      const abort=()=>{
        if(!turn.id||interruption)return;
        interruption=server.call('turn/interrupt',{threadId,turnId:turn.id},5000).catch(e=>{reject(e);});
        endTimer=setTimeout(()=>reject(error('codex_timeout','Codex 未确认暂停，已关闭这一轮连接。')),6000);
      };
      const limit=setTimeout(()=>reject(error('codex_timeout','Codex 任务运行超时。')),20*60*1000);
      signal.addEventListener('abort',abort,{once:true});
      try{
        const input=[{type:'text',text:prompt},...(hooks.pictures||[]).map(p=>({type:'image',url:'data:'+p.mime+';base64,'+p.bytes.toString('base64')}))];
        const result=await server.call('turn/start',{threadId,input,cwd:profile.cwd,approvalPolicy:'never',sandboxPolicy,
          ...(profile.model?{model:profile.model}:{}),...(profile.effort?{effort:profile.effort}:{})});
        if(!idPattern.test(result?.turn?.id||''))throw error('codex_bad_turn','Codex 没有返回任务编号。');
        turn.id=result.turn.id;hooks.started?.(threadId,turn.id);
        for(const event of turn.early.splice(0))onEvent(event);
        if(signal.aborted)abort();
        const value=await done;
        signal.throwIfAborted();
        return value;
      }catch(e){
        // If the run stopped cleanly with a native cancellation, its thread can be reused immediately.
        // Other failures close the child to avoid a task continuing invisibly.
        if(!(signal.aborted&&e===signal.reason))await reset(server);
        signal.throwIfAborted();throw e;
      }finally{
        clearTimeout(limit);clearTimeout(endTimer);signal.removeEventListener('abort',abort);
        if(active===turn)active=null;
      }
    },
    async close(){closed=true;await reset(connection);}
  };
}
