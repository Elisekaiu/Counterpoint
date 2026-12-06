import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const port=Number(process.env.TERMINAL_PORT||8787);
const token=process.env.FUDIAO_COORDINATOR_TOKEN;
const note=process.argv.slice(2).join(' ').trim();
if(!token||!note)throw Error('先配置专用交办令牌，再传入一段不含私人记录的任务简报。');
if(!Number.isInteger(port)||port<1||port>65535)throw Error('TERMINAL_PORT 格式不对。');
const base='http://127.0.0.1:'+port+'/api/coordinator/tasks';
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
async function json(url,config){
  const r=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(10000),...config});
  if(!r.ok)throw Error('本机工作群接口返回 HTTP '+r.status);
  return r.json();
}
const {taskId}=await json(base,{method:'POST',body:JSON.stringify({id:randomUUID(),lanes:['work','agy'],text:note})});
console.log('已记录交办 #'+taskId);
for(let i=0;i<60;i++){
  const state=await json(base+'/'+taskId);
  if(state.jobs.length&&state.jobs.every(j=>['done','failed','interrupted'].includes(j.state))){
    // 真实主 Agent 应先理解再用用户熟悉的表达总结，不要盲转原始工具输出。
    for(const j of state.jobs){console.log(j.lane,j.state,j.report?.text||'没有正式回报。');}
    break;
  }
  if(i===59){console.log('这项工作还没交齐，可以稍后查同一任务编号。');break;}
  await wait(1000);
}
