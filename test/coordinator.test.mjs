import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {startDemo} from '../src/server.mjs';
import {splitReport,reportLayout,addressText} from '../src/terminal-report.mjs';

test('主 Agent 只能交办指定成员并取自己的报告，不能读取普通群记录',async t=>{
 const temp=await mkdtemp(join(tmpdir(),'fudiao-main-agent-'));const token='example-placeholder-fixture-123';
 let executions=0;
 const app=await startDemo({port:0,data:temp,accessToken:'fixture-other-access-token',coordinatorToken:token,
   run:async (lane,prompt)=>{executions++;assert.equal(lane,'agy');assert.match(prompt,/合成任务/);
      return {text:'这版已查看。\n\n## 交接详情\n边距已检查，下一步看较小屏幕。'};}});
 t.after(async()=>{await app.close();await wait(40);app.room.db.close();await rm(temp,{recursive:true,force:true});});
 const url='http://127.0.0.1:'+app.port;
 const api=url+'/api/coordinator/tasks';
 const headers={authorization:'Bearer '+token,'content-type':'application/json'};
 const id=app.room.event('owner',[],'普通工作消息');
 assert.equal((await fetch(api+'/'+id,{headers})).status,404);
 assert.equal((await fetch(url+'/api/work/terminal',{headers})).status,401);
 const body=JSON.stringify({id:'work-1',lanes:['agy'],text:'@Codex 只是举例。做合成任务。'});
 assert.equal((await fetch(api,{method:'POST',body,headers:{...headers,origin:url}})).status,403);
 const first=await fetch(api,{method:'POST',body,headers});assert.equal(first.status,201);
 const {taskId}=await first.json();
 const second=await fetch(api,{method:'POST',body,headers}).then(r=>r.json());
 assert.deepEqual(second,{taskId,duplicate:true});
 let result;
 for(let i=0;i<50;i++){result=await fetch(api+'/'+taskId,{headers}).then(r=>r.json());if(result.jobs[0]?.state==='done')break;await wait(20);}
 assert.equal(executions,1);
 assert.equal(result.jobs[0].lane,'agy');
 assert.equal(result.jobs[0].report.summary,'这版已查看。');
 assert.equal(result.jobs[0].report.handoff,'边距已检查，下一步看较小屏幕。');
});

test('只在代码块外按交接标题切分；短回报不添空的折叠段落',()=>{
 const text='先说结果。\n\n```md\n## 交接详情\n假标题\n```\n\n## 技术交接\n下一位看基线截图。';
 const parts=splitReport('work',text);
 assert.match(parts.summary,/假标题/);
 assert.equal(parts.handoff,'下一位看基线截图。');
 assert.equal(addressText(text).trim(),parts.summary);
 assert.equal(reportLayout('owner',text),null);
 assert.deepEqual(splitReport('agy','收到啦。'),{summary:'收到啦。',handoff:'',excerpt:false});
});
