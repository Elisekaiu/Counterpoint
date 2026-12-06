import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {chmod,mkdir,mkdtemp,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {withFudiaoMedia,mediaSocketDir} from '../src/fudiao-capture-runner.mjs';
import {validSteps} from '../renderer/record.mjs';

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAH0AGPsAAAAASUVORK5CYII=';
const boxFrom=txt=>txt.match(/交付目录：(.+)（/)[1];
const atoms=(type,body)=>{const h=Buffer.alloc(8);h.writeUInt32BE(body.length+8);h.write(type,4);return Buffer.concat([h,body]);};
const videoTrack=atoms('hdlr',Buffer.from('\x00\x00\x00\x00\x00\x00\x00\x00vide'));
const tinyClip=Buffer.concat([atoms('ftyp',Buffer.from('isom')),atoms('moov',atoms('trak',atoms('mdia',videoTrack))),atoms('mdat',Buffer.from('fixture-only'))]);
function listen(server,sock){return new Promise((resolve,reject)=>server.once('error',reject).listen(sock,resolve));}
function request(socket,path,bytes){
  return new Promise((resolve,reject)=>{
    const options=bytes?{method:'POST',headers:{'content-length':bytes.length,'content-type':'video/mp4'}}:{};
    const req=http.request({socketPath:socket,path,...options},res=>{
      const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,text:Buffer.concat(chunks).toString()}));
    });
    req.on('error',reject);req.end(bytes);
  });
}

test('直接附上图和一段视频，不要求启动额外服务，并清掉任务临时目录',{skip:process.platform==='win32'},async t=>{
  const root=await realpath(await mkdtemp(join('/tmp','fc-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const workspace=join(root,'workspace');
  const runner=withFudiaoMedia(async prompt=>{
    const outbox=boxFrom(prompt);
    await writeFile(join(outbox,'图.png'),Buffer.from(png,'base64'));
    await writeFile(join(outbox,'短片.mp4'),tinyClip);
    return {text:'回报'};
  },{workspace});
  const result=await runner('做一个演示',{signal:new AbortController().signal});
  assert.equal(result.text,'回报');assert.equal(result.pictures[0].width,1);
  assert.deepEqual(result.videos[0].bytes,tinyClip);
  assert.deepEqual(await readdir(workspace),[]);
});

test('通过专用 Unix 套接字传递本地资源和录屏，再关闭任务资源服务',{skip:process.platform==='win32'},async t=>{
  const root=await realpath(await mkdtemp(join('/tmp','fc-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const workspace=join(root,'workspace'),dir=join(root,'socket');
  await mkdir(dir,{mode:0o700});assert.equal(await mediaSocketDir(dir),dir);
  await chmod(dir,0o755);await assert.rejects(mediaSocketDir(dir),/0700/);await chmod(dir,0o700);
  const sockets=[];
  const server=http.createServer(async(req,res)=>{
    try{
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const spec=JSON.parse(Buffer.concat(chunks));const socket=join(dir,'src-'+spec.sourceId+'.sock');sockets.push(socket);
      const asset=await request(socket,'/index.html');assert.equal(asset.status,200);assert.equal(asset.text,'<main>测试</main>');
      const silent=await request(socket,'/.env');assert.equal(silent.status,404);
      assert.equal((await request(socket,'/__terminal_recording',tinyClip)).status,201);
      res.end(JSON.stringify({pages:[{index:0,mime:'image/png',data:png},{index:-1,video:true,bytes:tinyClip.length}]}));
    }catch(e){res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  });
  try{await listen(server,join(dir,'render.sock'));}
  catch(e){if(e.code==='EPERM'||e.code==='EACCES')return t.skip('测试环境不给 Unix 套接字监听权限');throw e;}
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  let count=0;
  const runner=withFudiaoMedia(async (prompt,hooks)=>{
    if(++count===2){
      assert.match(prompt,/不要执行命令/);
      assert.equal(hooks.pictures.length,1);
      return {text:'手机布局已看到'};
    }
    const outbox=boxFrom(prompt);await writeFile(join(outbox,'index.html'),'<main>测试</main>');
    await writeFile(join(outbox,'capture.json'),JSON.stringify({pages:['index.html'],record:{path:'index.html',steps:[{wait:400}]}}));
    return {text:'交付'};
  },{workspace,socketDir:dir,review:true});
  const result=await runner('画页面',{signal:new AbortController().signal});
  assert.equal(result.text,'交付\n\n截图自查：手机布局已看到');assert.equal(count,2);assert.equal(result.pictures.length,1);assert.equal(result.videos.length,1);
  assert.deepEqual(await readdir(workspace),[]);
  assert.equal(sockets.length,1);await assert.rejects(request(sockets[0],'/index.html'));
});

test('停止或任务出错后仍清理临时目录，录屏步骤有明确预算',{skip:process.platform==='win32'},async t=>{
  const root=await realpath(await mkdtemp(join('/tmp','fc-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const signal=new AbortController();
  const runner=withFudiaoMedia(async prompt=>{
    await writeFile(join(boxFrom(prompt),'trace.txt'),'测试');
    signal.abort();
    return {text:'不应该发布'};
  },{workspace:root});
  await assert.rejects(runner('开始',{signal:signal.signal}),{name:'AbortError'});
  assert.deepEqual(await readdir(root),[]);
  assert.equal(validSteps([{click:'button'},{wait:400},{key:'Enter'}],390,844),true);
  assert.equal(validSteps(Array(10).fill({wait:16000}),390,844),false);
});
