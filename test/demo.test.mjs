import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {startDemo} from '../src/server.mjs';

async function fixture(t){
  const data=await mkdtemp(join(tmpdir(),'terminal-demo-test-')),runs=[];
  const app=await startDemo({port:0,data,run:(lane,prompt,h)=>new Promise((resolve,reject)=>{
    h.signal.addEventListener('abort',()=>reject(h.signal.reason),{once:true});
    h.started(lane+'-room','mock-'+h.job.id);
    runs.push({lane,prompt,...h,finish:()=>resolve({text:'模拟回报'})});
  })});
  t.after(async()=>{await app.close();await delay(10);app.room.db.close();await rm(data,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+app.port,api='/api/work/terminal';
  const request=(path='',obj,headers={})=>fetch(base+api+path,obj===undefined?{}:{
    method:'POST',headers:{origin:base,'content-type':'application/json',...headers},body:JSON.stringify(obj)
  });
  return {runs,base,request,state:()=>request().then(r=>r.json())};
}
async function waitFor(get,match){
  for(let i=0;i<40;i++){const value=await get();if(match(value))return value;await delay(25);}
  throw Error('state transition timed out');
}
test('用空数据库启动，不需要账号或外部服务',async t=>{
  const {base,state,request}=await fixture(t);
  const info=await fetch(base).then(r=>r.json());assert.equal(info.service,'复调');
  assert.deepEqual(await fetch(base+'/demo-info').then(r=>r.json()),{agy:'mock',codex:'mock',quota:'mock'});
  assert.deepEqual((await state()).events,[]);
  assert.equal((await fetch(base+'/modules/work-terminal.js')).status,404);
  assert.equal((await request('/usage')).status,200);
  assert.equal((await request('',{text:'should not run',id:'wrong'},{origin:'https://other.invalid'})).status,403);
  assert.deepEqual((await state()).events,[]);
});
test('通过真实本地接口测试附件、暂停、另派任务和续做',async t=>{
  const {runs,request,state}=await fixture(t);
  const txt=Buffer.from('An ordinary local attachment.').toString('base64');
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAH0AGPsAAAAASUVORK5CYII=';
  assert.equal((await request('',{text:'@Codex first task',id:'demo-first',documents:[{name:'note.txt',data:txt}],images:[{name:'demo.png',mime:'image/png',data:png}]})).status,201);
  const before=await waitFor(state,x=>x.lanes.work.state==='running');
  const file=before.events[0].documents[0],pic=before.events[0].images[0],old=before.lanes.work.workbench;
  assert.equal(await request('/documents/'+file.key).then(r=>r.text()),'An ordinary local attachment.');
  assert.equal((await request('/images/'+pic.key)).headers.get('content-type'),'image/png');
  runs[0].delta('draft on original');
  const control=(action,job)=>request('/control',{action,lane:'work',jobId:job.jobId,attempt:job.attempt});
  assert.equal((await control('stop',old)).status,200);
  await waitFor(state,x=>x.lanes.work.state==='paused');
  await request('',{text:'@Codex second task',id:'demo-second'});
  const moved=await waitFor(state,x=>x.lanes.work.state==='running'&&x.lanes.work.parked?.length===1);
  assert.equal(moved.lanes.work.parked[0].workbench.draft,'draft on original');
  await request('',{text:'@AGY independent',id:'demo-agy'});
  const both=await waitFor(state,x=>x.lanes.agy.state==='running');
  assert.equal(both.lanes.work.state,'running');
  assert.equal((await control('resume',old)).status,200);
  assert.equal((await state()).lanes.work.parked[0].state,'queued');
  runs.find(x=>x.job.id===moved.lanes.work.workbench.jobId).finish();
  const resumed=await waitFor(state,x=>x.lanes.work.workbench?.jobId===old.jobId&&x.lanes.work.state==='running');
  assert.equal(resumed.lanes.work.workbench.attempt,old.attempt+1);
  assert.match(runs.at(-1).prompt,/draft on original/);assert.match(runs.at(-1).prompt,/note\.txt/);
  runs.at(-1).finish();runs.find(x=>x.lane==='agy').finish();
  await waitFor(state,x=>x.lanes.work.state==='idle'&&x.lanes.agy.state==='idle');
});
