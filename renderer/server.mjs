import http from 'node:http';
import path from 'node:path';
import {chmod, lstat, unlink} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {recordPage,validSteps} from './record.mjs';

const socketDir = process.env.FUDIAO_RENDER_SOCKET_DIR || '/run/fudiao-render';
const socket = path.join(socketDir, 'render.sock');
const origin = 'https://fudiao-preview.invalid';
const mib = 1024 * 1024;
const waiting = [];
let busy = false;

function json(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(value));
}

function integer(value, low, high) {
  return Number.isInteger(value) && value >= low && value <= high;
}

function valid(spec) {
  return /^[a-f0-9]{32}$/.test(spec?.sourceId || '') &&
    integer(spec.width, 240, 1920) && integer(spec.height, 240, 1800) &&
    integer(spec.scale, 1, 3) && spec.width * spec.height * spec.scale ** 2 <= 6_000_000 &&
    Array.isArray(spec.pages) && (spec.pages.length || spec.record) && spec.pages.length <= 4 &&
    (!spec.record || (spec.width*spec.height*spec.scale**2<=1500000 && validSteps(spec.record.steps,spec.width,spec.height))) &&
    [...spec.pages,...(spec.record?[spec.record]:[])].every(p => typeof p?.path === 'string' && p.path.length <= 700 &&
      new URL(p.path, origin).origin === origin && ['light', 'dark'].includes(p.theme) &&
      typeof p.ready === 'string' && p.ready.length <= 160);
}

async function sourceAsset(sourceId, pathname, signal) {
  const request = http.get({socketPath: path.join(socketDir, 'src-' + sourceId + '.sock'), path: pathname, signal});
  return new Promise((resolve, reject) => {
    request.once('error', reject);
    request.once('response', async res => {
      try {
        let n = 0;
        const chunks = [];
        for await (const chunk of res) {
          n += chunk.length;
          if (n > 12 * mib) throw Error('asset_too_large');
          chunks.push(chunk);
        }
        resolve({status: res.statusCode, contentType: res.headers['content-type'] || 'application/octet-stream',
          headers: {'cache-control':'no-store','x-content-type-options':'nosniff',
            'content-security-policy': "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; connect-src 'self'; base-uri 'self'; form-action 'none'"},
          body: Buffer.concat(chunks)});
      } catch (e) { res.destroy(); reject(e); }
    });
  });
}

async function takePage(browser, spec, item, signal, remaining) {
  const mobile = spec.width <= 768;
  const context = await browser.newContext({viewport:{width:spec.width, height:spec.height}, deviceScaleFactor:spec.scale,
    isMobile:mobile, hasTouch:mobile, colorScheme:item.theme, locale:'zh-CN',
    serviceWorkers:'block', acceptDownloads:false});
  try {
    let count = 0, missing = 0, external = 0;
    const page = await context.newPage();
    context.on('page', popup => { if (popup !== page) void popup.close().catch(()=>{}); });
    const assetCache = new Map();
    await context.routeWebSocket('**/*', ws => ws.close());
    await context.route('**/*', async route => {
      try {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin || req.method() !== 'GET' || ++count > 640) {
          external++;
          return await route.abort();
        }
        let response = assetCache.get(url.pathname);
        if (!response) {
          response = sourceAsset(spec.sourceId, url.pathname, signal);
          assetCache.set(url.pathname, response);
        }
        const data = await response;
        if (data.status >= 400 && url.pathname !== '/favicon.ico') missing++;
        await route.fulfill(data);
      } catch { await route.abort().catch(()=>{}); }
    });
    const start = new URL(item.path, origin);
    const response = await page.goto(start.href, {waitUntil:'load', timeout:12000});
    if (response?.status() !== 200 || new URL(page.url()).origin !== origin ||
        !(await response.headerValue('content-type'))?.startsWith('text/html')) throw Error('页面入口无法读取');
    if (item.ready) await page.locator(item.ready).first().waitFor({state:'visible', timeout:6000});
    await page.evaluate(async () => {
      await Promise.race([Promise.all([document.fonts.ready, ...Array.from(document.images, i => i.decode().catch(()=>{}))]),
        new Promise(resolve => setTimeout(resolve, 2200))]);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    if (!item.ready) await page.waitForTimeout(180);
    if(item===spec.record)return await recordPage(page,spec,signal,socketDir);
    let mime = 'image/png';
    let bytes = await page.screenshot({type:'png', timeout:8000, caret:'hide'});
    if (bytes.length > Math.min(4*mib, remaining)) {
      mime = 'image/jpeg';
      bytes = await page.screenshot({type:'jpeg', quality:82, timeout:8000, caret:'hide'});
    }
    if (bytes.length > Math.min(4*mib, remaining)) throw Error('图片超过群附件大小限制');
    return {mime, data:bytes.toString('base64'), bytes:bytes.length, missing, external};
  } finally { await context.close().catch(()=>{}); }
}

async function capture(spec, signal) {
  signal.throwIfAborted();
  const browser = await chromium.launch({executablePath:'/usr/bin/chromium-headless-shell', headless:true,
    args:['--disable-dev-shm-usage','--disable-background-networking','--disable-extensions','--disable-sync'],
    timeout:15000});
  const stop = () => { void browser.close().catch(()=>{}); };
  signal.addEventListener('abort', stop, {once:true});
  try {
    const pages = [];
    let remaining = 10*mib;
    for (const [index, item] of spec.pages.entries()) {
      signal.throwIfAborted();
      try {
        const pic = await takePage(browser, spec, item, signal, remaining);
        remaining -= pic.bytes;
        pages.push({index, ...pic});
      } catch (e) {
        signal.throwIfAborted();
        const reason = e.name === 'TimeoutError' ? '页面加载或等待元素超时' :
          (/^(页面入口无法读取|图片超过群附件大小限制)$/.test(e.message) ? e.message : '页面未能完成截图');
        pages.push({index, error:reason});
      }
    }
    if(spec.record){
      try{pages.push({index:-1,...await takePage(browser,spec,spec.record,signal,0)});}
      catch(e){signal.throwIfAborted();pages.push({index:-1,video:true,error:e.name==='TimeoutError'?'录像操作未找到目标':String(e.message).split('\n')[0].slice(0,100)});}
    }
    return pages;
  } finally { signal.removeEventListener('abort',stop); await browser.close().catch(()=>{}); }
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (waiting.length) {
      const job = waiting.shift();
      if (job.controller.signal.aborted) continue;
      const timer = setTimeout(()=>job.controller.abort(), job.spec.record?115000:65000);
      try { json(job.res, 200, {pages:await capture(job.spec, job.controller.signal)}); }
      catch (e) {
        console.error('复调渲染任务未完成');
        json(job.res, 503, {error:job.controller.signal.aborted ? '截图已取消或超时' : '截图浏览器未能启动'});
      } finally { clearTimeout(timer); }
    }
  } finally { busy = false; }
}

const server = http.createServer(async (req,res) => {
  if (req.method === 'GET' && req.url === '/health') return json(res,200,{ok:true,busy,waiting:waiting.length});
  if (req.method !== 'POST' || req.url !== '/capture') return json(res,404,{error:'不支持的请求'});
  if (waiting.length >= 3) return json(res,429,{error:'截图队列已满，请稍后重试'});
  try {
    let size = 0, chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16384) return json(res,413,{error:'截图清单过大'});
      chunks.push(chunk);
    }
    const spec = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!valid(spec)) return json(res,400,{error:'截图参数无效'});
    const controller = new AbortController();
    res.once('close',()=>controller.abort());
    if (waiting.length >= 3) return json(res,429,{error:'截图队列已满，请稍后重试'});
    waiting.push({spec,res,controller});
    void pump();
  } catch { json(res,400,{error:'截图清单无效'}); }
});
server.requestTimeout = 15000;
try { const file = await lstat(socket); if (!file.isSocket()) throw Error('unexpected_socket_path'); await unlink(socket); }
catch(e) { if(e.code !== 'ENOENT') throw e; }
await new Promise((resolve,reject)=>server.once('error',reject).listen(socket,resolve));
await chmod(socket,0o600);
