import {clip,clipLimit} from './terminal-videos.mjs';
import {randomBytes} from 'node:crypto';
import {constants} from 'node:fs';
import {chmod, open, realpath} from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

const mib = 1024 * 1024;
const types = new Map(Object.entries({
  '.html':'text/html; charset=utf-8','.htm':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json',
  '.svg':'image/svg+xml','.png':'image/png','.apng':'image/apng','.jpg':'image/jpeg','.jpeg':'image/jpeg',
  '.gif':'image/gif','.webp':'image/webp','.avif':'image/avif','.ico':'image/x-icon',
  '.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.otf':'font/otf','.wasm':'application/wasm',
  '.webmanifest':'application/manifest+json','.mp4':'video/mp4','.webm':'video/webm','.vtt':'text/vtt'
}));
const inside = (root, name) => name === root || name.startsWith(root + path.sep);
const fail = message => Object.assign(Error(message), {publicMessage:message});

async function fileUnder(root, relative, limit, observe) {
  const name = await realpath(path.resolve(root, relative));
  if (!inside(root, name) || path.relative(root,name).split(path.sep).some(p=>p.startsWith('.')||p==='node_modules')) throw Error('outside_project');
  observe?.(name);
  const fd = await open(name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('unsupported_file');
    // Linux is the production host. Verify the opened inode rather than trusting a parent directory lookup.
    if (process.platform === 'linux' && !inside(root, await realpath('/proc/self/fd/' + fd.fd))) throw Error('outside_project');
    // 限制实际读出的字节数，防止文件在读取前被扩充而越过上限。
    const data = Buffer.alloc(stat.size); let used = 0;
    while (used < data.length) {
      const {bytesRead} = await fd.read(data,used,data.length-used,used);
      if (!bytesRead) throw Error('file_changed');
      used += bytesRead;
    }
    if ((await fd.stat()).size !== stat.size) throw Error('file_changed');
    return data;
  } finally { await fd.close(); }
}

function relativeAsset(pathname) {
  const relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  const segments = relative.split('/');
  if (relative.includes('\\') || /[\u0000-\u001f]/.test(relative) ||
      segments.some(s => s.startsWith('.') || s.toLowerCase()==='node_modules')) throw Error('invalid_path');
  return relative.endsWith('/') || !relative ? relative + 'index.html' : relative;
}

function sourceServer(root,observe,onRecording) {
  let total = 0, count = 0;
  return http.createServer(async (req,res) => {
    try {
      if(req.method==='POST'&&req.url==='/__terminal_recording'&&onRecording){
        const accept=onRecording;onRecording=null;
        const expected=Number(req.headers['content-length']);
        if(req.headers['content-type']!=='video/mp4'||!Number.isSafeInteger(expected)||expected<32||expected>clipLimit){res.writeHead(413);res.end();return;}
        const chunks=[];let size=0;
        for await(const part of req){size+=part.length;if(size>expected)throw Error('invalid recording');chunks.push(part);}
        if(size!==expected)throw Error('incomplete recording');
        accept(clip(Buffer.concat(chunks,size),'页面录屏.mp4'));res.writeHead(201);res.end();return;
      }
      if (req.method !== 'GET' || ++count > 1600) throw Error('bad_request');
      const name = relativeAsset(req.url.split('?')[0]);
      const type = types.get(path.extname(name).toLowerCase());
      if (!type) throw Error('unsupported_type');
      const local=path.resolve(root,name);
      if(inside(root,local))observe?.(local);
      const data = await fileUnder(root, name, 12 * mib,observe);
      total += data.length;
      if (total > 96 * mib) throw Error('project_too_large');
      res.writeHead(200, {'content-type':type,'content-length':data.length});
      res.end(data);
    } catch { res.writeHead(404); res.end(); }
  });
}

function parsePage(item, defaultTheme) {
  if (typeof item === 'string') item = {path:item};
  if (!item || typeof item.path !== 'string' || item.path.length > 700 ||
      /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(item.path) || item.path.includes('\\')) throw fail('请输入项目里的 HTML 页面路径');
  const parsed = new URL(item.path, 'https://fudiao-preview.invalid/');
  const entry = relativeAsset(parsed.pathname);
  if (!/\.html?$/i.test(entry)) throw fail('入口须为 HTML 文件');
  if (item.ready !== undefined && (typeof item.ready !== 'string' || item.ready.length > 160)) throw fail('等待元素须为简短的 CSS 选择器');
  const theme = item.theme ?? defaultTheme;
  if (!['light','dark'].includes(theme)) throw fail('主题可选 light 或 dark');
  return {path:parsed.pathname + parsed.search + parsed.hash, entry, ready:item.ready || '', theme};
}

function size(value, fallback, min, max) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw fail('截图尺寸超出支持范围');
  return value;
}

function callRenderer(sockDir, spec, signal) {
  return new Promise((resolve,reject) => {
    const req = http.request({socketPath:path.join(sockDir,'render.sock'), method:'POST', path:'/capture',
      headers:{'content-type':'application/json'}, signal}, async res => {
      try {
        const chunks = [];
        let n = 0;
        for await (const chunk of res) {
          n += chunk.length;
          if (n > 15*mib) throw Error('capture_response_too_large');
          chunks.push(chunk);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (res.statusCode !== 200 || !Array.isArray(body.pages)) throw fail(body.error || '截图服务暂不可用');
        resolve(body.pages);
      } catch(e) { reject(e); }
    });
    req.once('error',reject);
    req.end(JSON.stringify(spec));
  });
}

export async function captureTurn(outbox, workspace, {signal,onActivity,observe,socketDir} = {}) {
  let manifest;
  try { manifest = await fileUnder(outbox, 'capture.json', 16384); }
  catch(e) {
    if (e.code === 'ENOENT') return {pictures:[], note:''};
    return {pictures:[], note:'网页预览未生成：无法读取本轮 capture.json。'};
  }
  let server;
  try {
    signal?.throwIfAborted();
    onActivity?.('正在截取网页预览');
    let plan;
    try { plan = JSON.parse(manifest.toString('utf8')); } catch { throw fail('capture.json 不是有效的 JSON'); }
    const inputs=plan?.pages??[];
    if(!Array.isArray(inputs)||inputs.length>4||(!inputs.length&&!plan?.record))throw fail('请指定截图页面或一段录像');
    if(plan.record&&(!Array.isArray(plan.record.steps)||!plan.record.steps.length||plan.record.steps.length>80))throw fail('视频需要一组页面操作');
    const record=plan.record?{...parsePage(plan.record,plan.theme??'light'),steps:plan.record.steps}:null;
    if(record)onActivity?.('正在录制网页演示');
    if (plan.root !== undefined && (typeof plan.root !== 'string' || !plan.root || plan.root.length > 900)) throw fail('项目目录无效');
    const work = await realpath(workspace);
    if (plan.root!==undefined&&(path.isAbsolute(plan.root)||plan.root.split(/[\\/]/).some(p=>p==='..'||p.startsWith('.')&&p!=='.'))) throw fail('项目目录须是工作区内的相对路径');
    const requested = plan.root === undefined ? outbox : path.resolve(work, plan.root);
    const root = await realpath(requested).catch(()=>{throw fail('找不到项目目录，请使用工作区内的路径');});
    if (!inside(work,root)) throw fail('页面须位于本成员的工作区');
    if (!socketDir) throw fail('尚未启用可选渲染器');
    const width=size(plan.width,390,240,1920), height=size(plan.height,844,240,1800), scale=size(plan.scale,record?1:2,1,3);
    if (width*height*scale**2 > 6_000_000) throw fail('截图像素过多，请降低 scale');
    const pages = inputs.map(p=>parsePage(p,plan.theme ?? 'light'));
    const sourceId = randomBytes(16).toString('hex');
    const sourcePath = path.join(socketDir,'src-'+sourceId+'.sock');
    let video;
    server = sourceServer(root,observe,record?v=>{video=v;}:null);
    await new Promise((resolve,reject)=>server.once('error',reject).listen(sourcePath,resolve));
    await chmod(sourcePath,0o660);
    const timer = AbortSignal.timeout(145000);
    const result = await callRenderer(socketDir,{sourceId,width,height,scale,pages,...(record?{record}:{})},signal ? AbortSignal.any([signal,timer]) : timer);
    const pictures=[], notes=[];
    for (const [i,page] of pages.entries()) {
      const output = result.find(r=>r.index===i);
      const name = path.basename(page.entry);
      if (!output?.data) { notes.push(name+'：'+(output?.error || '未生成图片')); continue; }
      const stem = name.replace(/\.html?$/i,'').replace(/[^\p{L}\p{N}_.-]+/gu,'-').slice(0,55) || '预览';
      pictures.push({data:output.data,name:String(i+1).padStart(2,'0')+'-'+stem+(output.mime==='image/jpeg'?'.jpg':'.png')});
      if (output.missing || output.external) {
        const items=[];
        if (output.missing) items.push(output.missing+' 个本地资源未加载');
        if (output.external) items.push(output.external+' 个外部或不支持的请求已跳过');
        notes.push(name+'：'+items.join('，'));
      }
    }
    if(record){const resultClip=result.find(r=>r.index===-1);if(!video||!resultClip?.video||resultClip.bytes!==video.bytes.length){video=null;notes.push('录像失败：'+(resultClip?.error||'未收到完整 MP4'));}}
    return {pictures,...(video?{videos:[video]}:{}),note:notes.length?'网页预览：'+notes.join('；')+'。':''};
  } catch(e) {
    signal?.throwIfAborted();
    return {pictures:[], note:'网页预览未生成：'+(e.publicMessage || (e.name==='TimeoutError'?'截图服务超时':'截图服务暂不可用'))+'。'};
  } finally {
    if (server?.listening) {
      const closed = new Promise(resolve=>server.close(resolve));
      server.closeAllConnections();
      await closed;
    }
  }
}
