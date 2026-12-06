import {createServer} from 'node:http';
import {mkdir,realpath} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {TerminalRoom} from './terminal-room.mjs';
import {uploadBodyLimit} from './terminal-media.mjs';
import {loadAgyProfile,createAgyReference} from './agy-reference.mjs';
import {localAccess} from './local-access.mjs';
import {serveLocalVideo} from './local-video.mjs';
import {terminalUsage} from './quota-guard.mjs';
import {quotaFile} from './quota-file.mjs';
import {loadCodexProfile,createCodexReference} from './codex-reference.mjs';
import {mediaSocketDir,withFudiaoMedia} from './fudiao-capture-runner.mjs';
import {createCoordinator} from './coordinator.mjs';
import {createReportNotifier} from './report-notifier.mjs';
import {decodeLocalDocument} from './local-document-decoder.mjs';

const api='/api/work/terminal';
const fail=(status,message)=>Object.assign(Error(message),{status});
const validHost=(host,port)=>['localhost','127.0.0.1','[::1]'].some(h=>host===h+':'+port||(port===80&&host===h));

async function requestBody(req,max){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail(415,'需要 JSON');
  if(Number(req.headers['content-length'])>max)throw fail(413,'请求太大');
  const chunks=[];let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>max)throw fail(413,'请求太大');
    chunks.push(chunk);
  }
  try{
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
    return data;
  }catch{throw fail(400,'请求格式不正确');}
}

export function mockAgent(stepMs=2400){
  return async(lane,_prompt,{signal,job,started,workbench,delta,pictures})=>{
    const who={work:'Codex',agy:'Antigravity',coordinator:'协调员'}[lane];
    started('demo-'+lane,'demo-'+lane+'-'+job.id+'-'+job.attempt);
    const plan=lane==='agy'?['git status --short','npm run check-layout']:['git diff --stat','npm run test:ui'];
    for(let i=0;i<plan.length;i++){
      const id='mock-'+job.attempt+'-'+i;
      const activity={id,kind:'command',command:plan[i],status:'running'};
      signal.throwIfAborted();workbench(activity);
      await delay(stepMs,undefined,{signal});
      workbench({...activity,status:'completed'});
      if(!i)delta('已完成第一步模拟检查。');
      await delay(stepMs*0.6,undefined,{signal});
    }
    return {text:'**'+who+' · 模拟回报**\n\n'+(job.checkpoint?'已从保留的任务进度继续。':'已完成两步模拟检查。')+
      (pictures.length?' 本次收到 '+pictures.length+' 张图像或文档页面。':'')+'\n\n这是演示结果，未运行任何命令，也未请求模型。'};
  };
}

const modelSettings=()=>({version:1,memberNames:{work:'Codex',agy:'Antigravity'}});
const defaultUsage=()=>({mode:'off',agy5h:15,agyWeekly:15,codexWeekly:15});
function usage(room){
  const settings=JSON.parse(room.meta('demo.usage')||JSON.stringify(defaultUsage()));
  return {settings,held:[],windows:Object.fromEntries([['agy5h',71,5],['agyWeekly',84,7*24],['codexWeekly',67,7*24]].map(([key,remaining,hours])=>[
    key,{remaining,resetAt:new Date(Date.now()+hours*3600000).toISOString()}
  ]))};
}

export async function startDemo({port=8787,docker=false,data='data',run=mockAgent(),agyProfile=null,codexProfile=null,socketDir=null,review=false,accessToken='',coordinatorToken='',reportCommitted=null,quotaFilePath=''}={}){
  if(accessToken&&coordinatorToken&&accessToken===coordinatorToken)throw Error('交办令牌与本机访问口令请分别生成。');
  const authorized=localAccess(accessToken);
  await mkdir(data,{recursive:true,mode:0o700});
  data=await realpath(data);
  let agy,codex,coordinator;
  const nativeRuns=new Map();
  const room=new TerminalRoom(join(data,'terminal.sqlite'),{run:(lane,prompt,hooks)=>nativeRuns.has(lane)?nativeRuns.get(lane)(prompt,hooks):run(lane,prompt,hooks),
    publicError:e=>({agy_start_failed:'找不到 Antigravity CLI。请核对 TERMINAL_AGY_BIN。',agy_auth_required:'请在专用 HOME 中登录 Antigravity。',agy_resume_unsupported:'当前 CLI 不支持恢复已保存会话。',agy_incomplete_turn:'Antigravity 这轮未正常结束。',codex_start_failed:'找不到 Codex CLI，请核对 TERMINAL_CODEX_BIN。',codex_auth_required:'请在指定的独立目录中登录 Codex。',codex_bad_session:'旧 Codex 会话未恢复。',codex_timeout:'Codex 连接超时。'})[e?.code]||'任务未完成。请检查运行环境或重试。',
    externalCoordinator:!!coordinatorToken, reportCommitted,
    didCommit:(...args)=>coordinator?.commit(...args),
    documentDirectory:resolve(data,'documents'),
    decodeDocument:decodeLocalDocument});
  coordinator=createCoordinator(room,coordinatorToken);
  if(agyProfile){
    const scope='agy.reference:'+agyProfile.fingerprint;
    agy=createAgyReference({profile:agyProfile,getSession:()=>room.meta(scope),rememberSession:id=>room.remember(scope,id)});
  }
  if(codexProfile){
    const scope='codex.reference:'+codexProfile.fingerprint;
    codex=createCodexReference({profile:codexProfile,getSession:()=>room.meta(scope),rememberSession:id=>room.remember(scope,id)});
  }
  if(agy)nativeRuns.set('agy',withFudiaoMedia(agy.run.bind(agy),{workspace:agyProfile.cwd,socketDir,review}));
  if(codex)nativeRuns.set('work',withFudiaoMedia(codex.run.bind(codex),{workspace:codexProfile.cwd,socketDir,review}));
  const quota=quotaFilePath?terminalUsage({room,readWindows:quotaFile(resolve(quotaFilePath))}):null;
  if(quota)room.usage=quota;
  await room.recover();
  const server=createServer(async(req,res)=>{
    const send=(status,value,contentType='application/json; charset=utf-8',extra={})=>{
      res.writeHead(status,{'content-type':contentType,'x-content-type-options':'nosniff','cache-control':'no-store',
        'cross-origin-resource-policy':'same-origin','referrer-policy':'no-referrer','x-frame-options':'DENY',
        'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",...extra});
      res.end(contentType.startsWith('application/json')?JSON.stringify(value):value);
    };
    try{
      const actualPort=server.address().port,host=req.headers.host;
      if(!validHost(host,actualPort))throw fail(403,'此服务只接受本地访问。');
      const local='http://'+host,url=new URL(req.url,local);
      if(url.origin!==local)throw fail(403,'非本地请求');
      const bridge=/^\/api\/coordinator\/tasks(?:\/([1-9][0-9]{0,14}))?$/.exec(url.pathname);
      if(bridge){
        if(!coordinator)throw fail(404,'交办接口尚未开启。');
        if(!coordinator.authorized(req.headers.authorization)||req.headers.origin)throw fail(403,'交办接口仅供授权的本机主 Agent。');
        if(!bridge[1]&&req.method==='POST')return send(201,coordinator.assign(await requestBody(req,44000)));
        if(bridge[1]&&req.method==='GET'){
          const result=coordinator.result(Number(bridge[1]));
          return result?send(200,result):send(404,{error:'找不到这项交办。'});
        }
        throw fail(405,'请使用对应的交办方法。');
      }
      if(req.method==='POST'&&(req.headers.origin!==local||(req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site']))))throw fail(403,'请使用当前本机服务的 Origin。');
      if(!authorized(req.headers.authorization))return send(401,{error:'需要本机访问口令。'},'application/json; charset=utf-8',{'www-authenticate':'Basic realm="Fudiao", charset="UTF-8"'});
      const pathname=url.pathname;
      const video=/^\/api\/work\/terminal\/videos\/([a-f0-9]{64})$/.exec(pathname);
      if(video&&['GET','HEAD'].includes(req.method)){
        if(await serveLocalVideo(req,res,start=>room.videos.read(video[1],start)))return;
        throw fail(404,'找不到这段录屏。');
      }
      if(!['GET','POST'].includes(req.method))throw fail(405,'不支持的操作');
      if(pathname==='/'&&req.method==='GET')return send(200,{service:'复调',mode:'本机任务接口',version:1,api});
      if(pathname==='/demo-info'&&req.method==='GET')return send(200,{agy:agy?'native':'mock',codex:codex?'native':'mock',quota:quota?'local':'mock'});
      if(pathname===api&&req.method==='GET'){
        return send(200,{...room.snapshot(Number(url.searchParams.get('before')||0),Number(url.searchParams.get('after')||0)),workModelVersion:1});
      }
      if(pathname===api&&req.method==='POST'){
        const p=await requestBody(req,uploadBodyLimit);
        if(Object.keys(p).some(k=>!['text','id','images','documents'].includes(k)))throw fail(400,'无效消息');
        return send(201,await room.postOwner(p));
      }
      if(pathname===api+'/control'&&req.method==='POST')return send(200,room.control(await requestBody(req,4096)));
      if(pathname===api+'/model'&&req.method==='GET')return send(200,modelSettings());
      if(pathname===api+'/usage'){
        if(quota){
          if(req.method==='POST')return send(200,quota.configure(await requestBody(req,4096)));
          return send(200,await quota.status(url.searchParams.get('refresh')==='1'));
        }
        if(req.method==='POST'){
          const p=await requestBody(req,4096);
          if(Object.keys(p).length!==4||!['off','warn','hold'].includes(p.mode)||['agy5h','agyWeekly','codexWeekly'].some(k=>!Number.isInteger(p[k])||p[k]<1||p[k]>90))throw fail(400,'用量设置无效');
          room.remember('demo.usage',JSON.stringify(p));
        }
        return send(200,usage(room));
      }
      const media=/^\/api\/work\/terminal\/(images|documents)\/([a-f0-9]{64})$/.exec(pathname);
      if(media&&req.method==='GET'){
        const file=(media[1]==='images'?room.pictures:room.documents).get(media[2]);
        if(!file)throw fail(404,'找不到附件。');
        if(media[1]==='images')return send(200,Buffer.from(file.data,'base64'),file.mime);
        const encoded=encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
        return send(200,Buffer.from(file.data,'base64'),'application/octet-stream',{'content-disposition':"attachment; filename*=UTF-8''"+encoded});
      }
      throw fail(404,'没有这个页面。');
    }catch(e){if(!res.headersSent&&!res.destroyed)send(e.status||500,{error:e.status?e.message:'演示暂时不可用。'});}
  });
  server.requestTimeout=30000;
  await new Promise((done,reject)=>{server.once('error',reject);server.listen(port,docker?'0.0.0.0':'127.0.0.1',done);});
  return {server,room,port:server.address().port,close:async()=>{quota?.close();await room.close();await Promise.allSettled([agy?.close(),codex?.close()]);await new Promise(done=>server.close(done));}};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const p=Number(process.env.TERMINAL_PORT??8787);
  if(!Number.isInteger(p)||p<1||p>65535)throw Error('TERMINAL_PORT 需要是 1–65535 的端口。');
  try{
    const data=process.env.TERMINAL_DATA||'data';
    const docker=process.env.TERMINAL_BIND==='docker';
    const agyOn=process.argv.includes('--agy'),codexOn=process.argv.includes('--codex');
    if((agyOn||codexOn)&&docker)throw Error('默认 Docker 演示不包含模型 CLI。请安装自己的官方 CLI 后在主机启动对应模式。');
    const agyProfile=agyOn?await loadAgyProfile({data}):null;
    const codexProfile=codexOn?await loadCodexProfile({data}):null;
    const socketDir=(agyOn||codexOn)?await mediaSocketDir():null;
    const app=await startDemo({port:p,docker,data,agyProfile,codexProfile,socketDir,review:process.env.FUDIAO_SELF_REVIEW==='1',accessToken:process.env.FUDIAO_ACCESS_TOKEN||'',coordinatorToken:process.env.FUDIAO_COORDINATOR_TOKEN||'',reportCommitted:createReportNotifier({log:code=>console.warn(code)}),quotaFilePath:process.env.FUDIAO_QUOTA_FILE||''});
    console.log('复调 · http://127.0.0.1:'+app.port+' · '+([agyOn?'Antigravity':null,codexOn?'Codex':null].filter(Boolean).join(' ＋ ')||'模拟模式')+(agyOn||codexOn?'（原生账号计量）':''));
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>void app.close());
  }catch(e){
    console.error(e.code==='EADDRINUSE'?'端口 '+p+' 已被占用，请换一个 TERMINAL_PORT。':e.message);
    process.exitCode=1;
  }
}
