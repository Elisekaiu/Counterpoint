import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {startDemo,mockAgent} from './server.mjs';

const data=await mkdtemp(join(tmpdir(),'fudiao-demo-'));
const app=await startDemo({port:0,data,run:mockAgent(350)});
const base='http://127.0.0.1:'+app.port,api=base+'/api/work/terminal';
async function post(path,value){
  const r=await fetch(api+path,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(value)});
  if(!r.ok)throw Error((await r.json()).error);
  return r.json();
}
async function getWhen(filter){
  for(let i=0;i<120;i++){
    const state=await fetch(api).then(r=>r.json());
    if(filter(state))return state;
    await wait(40);
  }
  throw Error('没有等到预期状态。');
}
try{
  console.log('复调 · 两位模拟成员，不登录、不运行模型或命令');
  await post('',{id:'fixture-team',text:'@Codex @Antigravity 一起核对合成任务。'});
  const state=await getWhen(s=>s.lanes.work.workbench&&s.lanes.agy.workbench);
  const {jobId,attempt}=state.lanes.work.workbench;
  console.log('两位成员在工作；先把 Codex 的任务停住。');
  await post('/control',{lane:'work',jobId,attempt,action:'stop'});
  await getWhen(s=>s.lanes.work.state==='paused');
  console.log('Codex 的工单保留了，现在继续。');
  await post('/control',{lane:'work',jobId,attempt,action:'resume'});
  const end=await getWhen(s=>s.lanes.work.state==='idle'&&s.lanes.agy.state==='idle');
  for(const e of end.events)if(['work','agy'].includes(e.actor))console.log(e.body);
}finally{
  await app.close();await wait(10);app.room.db.close();
  await rm(data,{recursive:true,force:true});
}
