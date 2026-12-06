import test from 'node:test';
import assert from 'node:assert/strict';
import {chmod,mkdtemp,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir,homedir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadCodexProfile,createCodexReference} from '../src/codex-reference.mjs';

const skip=!['linux','darwin'].includes(process.platform);
test('Codex 隔开工程目录、登录目录和个人环境',{skip},async t=>{
  const data=await mkdtemp(join(tmpdir(),'fudiao-codex-profile-'));
  t.after(()=>rm(data,{recursive:true,force:true}));
  const profile=await loadCodexProfile({data,env:{OPENAI_API_KEY:'test-should-not-pass',CODEX_HOME:'/not-used'}});
  assert.notEqual(profile.home,profile.cwd);
  assert.equal(profile.env.CODEX_HOME,profile.env.HOME);
  assert.equal(profile.env.OPENAI_API_KEY,undefined);
  const json=join(data,'profile.json');
  await writeFile(json,JSON.stringify({model:'example-model',effort:'medium',instructions:'只做这次工程任务。'}));
  const custom=await loadCodexProfile({data,env:{TERMINAL_CODEX_PROFILE:json}});
  assert.equal(custom.model,'example-model');assert.equal(custom.effort,'medium');
  assert.notEqual(profile.fingerprint,custom.fingerprint);
  await rm(profile.home,{recursive:true});
  await symlink(homedir(),join(data,'codex-home'));
  await assert.rejects(loadCodexProfile({data}),/必须位于本地数据目录/);
});

test('用模拟 Codex CLI 验证 App Server 握手、流式工作台、取消和恢复',{skip},async t=>{
  const data=await mkdtemp(join(tmpdir(),'fudiao-codex-wire-'));
  t.after(()=>rm(data,{recursive:true,force:true}));
  const binary=join(data,'codex-test');
  await writeFile(binary,'#!'+process.execPath+'\n'+`
const rl=require('node:readline').createInterface({input:process.stdin});
const argv=process.argv.slice(2);
if(argv[0]!=='app-server'||!argv.includes('stdio://')||process.env.CODEX_HOME!==process.env.HOME||process.env.OPENAI_API_KEY) process.exit(90);
const emit=obj=>process.stdout.write(JSON.stringify(obj)+'\\n');
const note=(method,params)=>emit({method,params});
let init=false, turnCount=0, pending, resume=false;
rl.on('line',line=>{
 const x=JSON.parse(line),p=x.params||{},reply=result=>emit({id:x.id,result});
 switch(x.method){
 case 'initialize': reply({userAgent:'fake'});break;
 case 'initialized': init=true;break;
 case 'thread/start': case 'thread/resume':
   if(!init||p.approvalPolicy!=='never'||p.sandbox!=='workspace-write'||!p.developerInstructions)process.exit(91);
   resume=x.method==='thread/resume';if(resume&&p.threadId!=='fudiao-work-thread')process.exit(92);
   reply({thread:{id:'fudiao-work-thread'}});break;
 case 'turn/start': {
   const checkpoint=p.input[0].text, turnId=resume?'resumed-turn':'work-turn-'+(++turnCount);
   if(p.threadId!=='fudiao-work-thread'||p.sandboxPolicy.networkAccess!==false||p.sandboxPolicy.writableRoots[0]!==process.cwd())process.exit(93);
   if(checkpoint==='continue'&&!resume)process.exit(94);
   if(checkpoint==='pause-me'&&!p.input[1]?.url.startsWith('data:image/png;base64,'))process.exit(95);
   const info={threadId:p.threadId,turnId};
   // The official server can stream notifications before its turn/start response.
   note('item/started',{...info,item:{id:'tool-1',type:'commandExecution',command:'pwd'}});
   note('item/agentMessage/delta',{...info,delta:checkpoint==='pause-me'?'未完成草稿':'已完成'});
   reply({turn:{id:turnId,status:'inProgress'}});
   if(checkpoint==='pause-me')pending=info;
   else{
     note('item/completed',{...info,item:{id:'msg-1',type:'agentMessage',text:'任务完成'}});
     note('turn/completed',{threadId:p.threadId,turn:{id:turnId,status:'completed'}});
   }
   break;
 }
 case 'turn/interrupt':
   if(!pending||p.turnId!==pending.turnId||p.threadId!==pending.threadId)process.exit(96);
   reply({});note('turn/completed',{threadId:p.threadId,turn:{id:p.turnId,status:'interrupted'}});pending=null;break;
 }
});
`,{mode:0o700});await chmod(binary,0o700);
  const profile=await loadCodexProfile({data,env:{PATH:process.env.PATH,TERMINAL_CODEX_BIN:binary,OPENAI_API_KEY:'test-should-not-pass'}});
  let session,starts=[],updates=[],draft=[];
  const open=()=>createCodexReference({profile,getSession:()=>session,rememberSession:s=>{session=s}});
  let runner=open();
  t.after(()=>runner.close());
  const hooks=signal=>({signal,pictures:[{mime:'image/png',bytes:Buffer.from('fixture')}],delta:s=>draft.push(s),started:(s,id)=>starts.push([s,id]),workbench:e=>updates.push(e)});
  const stop=new AbortController(),first=runner.run('pause-me',hooks(stop.signal));
  const rejected=assert.rejects(first,e=>e.name==='AbortError');
  for(let i=0;i<1200&&!draft.length;i++)await delay(10);
  assert.deepEqual(draft,['未完成草稿']);assert.equal(updates[0].command,'pwd');
  stop.abort();await rejected;await runner.close();
  runner=open();
  assert.deepEqual(await runner.run('continue',hooks(new AbortController().signal)),{text:'任务完成'});
  assert.equal(starts[0][0],starts[1][0]);assert.notEqual(starts[0][1],starts[1][1]);
});
