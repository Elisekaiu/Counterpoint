import {spawn} from 'node:child_process';
import {mkdtemp,stat,rm} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {once} from 'node:events';
import {pipeline} from 'node:stream/promises';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';

const fps=24,maxBytes=16*1024*1024;
const between=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
export function validSteps(steps,w,h){
  if(!Array.isArray(steps)||!steps.length||steps.length>80)return false;
  const point=p=>Array.isArray(p)&&p.length===2&&between(p[0],0,w-1)&&between(p[1],0,h-1);
  let cost=1200;
  for(const s of steps){
    if(!s||typeof s!=='object'||Array.isArray(s))return false;
    const keys=Object.keys(s).sort().join(',');
    if(keys==='wait'&&between(s.wait,1,16000))cost+=s.wait;
    else if(keys==='tap'&&point(s.tap))cost+=150;
    else if(keys==='drag,ms'&&Array.isArray(s.drag)&&s.drag.length>=2&&s.drag.length<=12&&s.drag.every(point)&&between(s.ms,120,4000))cost+=s.ms;
    else if(keys==='click'&&typeof s.click==='string'&&s.click.length>0&&s.click.length<=160)cost+=350;
    else if(keys==='key'&&['Escape','Enter','ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Tab'].includes(s.key))cost+=100;
    else return false;
  }
  return cost<=75000;
}

async function interact(page,steps,signal){
  for(const s of steps){
    signal.throwIfAborted();
    if(s.wait)await delay(s.wait,undefined,{signal});
    else if(s.click)await page.locator(s.click).first().click({timeout:4000});
    else if(s.tap)await page.mouse.click(...s.tap);
    else if(s.key)await page.keyboard.press(s.key);
    else {
      const points=s.drag,segments=points.length-1,count=Math.max(2,Math.round(s.ms/25));
      const start=performance.now();await page.mouse.move(...points[0]);await page.mouse.down();
      try{for(let n=1;n<=count;n++){
        const d=n/count*segments,i=Math.min(segments-1,Math.floor(d)),f=d-i;
        await delay(Math.max(0,start+s.ms*n/count-performance.now()),undefined,{signal});
        await page.mouse.move(points[i][0]+(points[i+1][0]-points[i][0])*f,points[i][1]+(points[i+1][1]-points[i][1])*f);
      }}finally{await page.mouse.up().catch(()=>{});}
    }
  }
}

async function publish(file,size,sourceId,dir,signal){
  const req=http.request({socketPath:path.join(dir,'src-'+sourceId+'.sock'),method:'POST',path:'/__terminal_recording',headers:{'content-type':'video/mp4','content-length':size},signal});
  const reply=once(req,'response').then(([res])=>{res.resume();if(res.statusCode!==201)throw Error('录像未能交回工作会话');});
  await Promise.all([reply,pipeline(createReadStream(file),req,{signal})]);
}

export async function recordPage(page,spec,signal,dir){
  const tmp=await mkdtemp(path.join(os.tmpdir(),'terminal-record-')),file=path.join(tmp,'clip.mp4');
  let completed=false,encoder,capture,errors,frame,frames=0,session;
  const control=new AbortController(),bound=AbortSignal.any([signal,control.signal,AbortSignal.timeout(90000)]);
  const stop=()=>encoder?.kill('SIGKILL');bound.addEventListener('abort',stop,{once:true});
  try{
    session=await page.context().newCDPSession(page);
    bound.throwIfAborted();
    frame=await page.screenshot({type:'jpeg',quality:85,caret:'hide'});
    session.on('Page.screencastFrame',e=>{frame=Buffer.from(e.data,'base64');void session.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});});
    await session.send('Page.startScreencast',{format:'jpeg',quality:85,maxWidth:spec.width*spec.scale,maxHeight:spec.height*spec.scale,everyNthFrame:1});
    encoder=spawn('/usr/bin/ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-c:v','mjpeg','-framerate',String(fps),'-i','pipe:0','-an','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-c:v','libx264','-preset','veryfast','-threads','1','-crf','22','-maxrate','1400k','-bufsize','2800k','-pix_fmt','yuv420p','-movflags','+faststart',file],{stdio:['pipe','ignore','pipe']});
    encoder.stderr.resume();encoder.stdin.on('error',()=>{});
    errors=once(encoder,'close').then(([code])=>{if(code!==0)throw Error('录像编码中断');});errors.catch(()=>{});
    const start=performance.now();let end=Infinity;
    capture=(async()=>{while(!completed||frames<Math.ceil((end-start)*fps/1000)){
      bound.throwIfAborted();if(encoder.exitCode!==null||encoder.stdin.destroyed)throw Error('录像编码中断');
      if(!encoder.stdin.write(frame))await once(encoder.stdin,'drain',{signal:bound});
      frames++;const next=start+frames*1000/fps;
      if(next>performance.now())await delay(next-performance.now(),undefined,{signal:bound});
    }})();capture.catch(()=>{});
    await Promise.race([interact(page,spec.record.steps,bound),errors,capture]);
    await delay(350,undefined,{signal:bound});
    end=performance.now();completed=true;await capture;
    encoder.stdin.end();await errors;
    const bytes=(await stat(file)).size;
    if(bytes<128||bytes>maxBytes)throw Error('录像超过 16 MiB，请缩短片段');
    await publish(file,bytes,spec.sourceId,dir,bound);
    return {video:true,bytes,durationMs:Math.round(frames*1000/fps)};
  }finally{completed=true;control.abort();await capture?.catch(()=>{});await session?.send('Page.stopScreencast').catch(()=>{});await session?.detach().catch(()=>{});stop();await errors?.catch(()=>{});await rm(tmp,{recursive:true,force:true});}
}
