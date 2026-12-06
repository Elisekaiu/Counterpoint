import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {loadAgyProfile,createAgyReference} from '../src/agy-reference.mjs';

test('AGY 需要独立目录，MCP 可执行文件必须使用绝对路径',{skip:process.platform==='win32'},async t=>{
  const d=await mkdtemp(join(tmpdir(),'terminal-profile-'));
  t.after(()=>rm(d,{recursive:true,force:true}));
  const file=join(d,'profile.json');
  await writeFile(file,JSON.stringify({mcpServers:[{name:'test',command:'relative-command',args:[]}]}));
  await assert.rejects(loadAgyProfile({data:d,env:{TERMINAL_AGY_PROFILE:file}}),/MCP/);
  await assert.rejects(loadAgyProfile({data:d,env:{TERMINAL_AGY_HOME:homedir()}}),/HOME/);
  await writeFile(file,JSON.stringify({mcpServers:[{name:'read_only',command:process.execPath,args:[]}]}));
  const p=await loadAgyProfile({data:d,env:{TERMINAL_AGY_PROFILE:file,OPENAI_API_KEY:'test-should-not-pass'}});
  assert.equal(p.env.OPENAI_API_KEY,undefined);
  assert.deepEqual(p.mcpServers[0].env,[]);
  assert.notEqual(p.env.HOME,homedir());
});

test('用模拟 CLI 验证 ACP 通讯、文本、取消和原生会话复用',{skip:process.platform==='win32'},async t=>{
  const d=await mkdtemp(join(tmpdir(),'terminal-acp-'));
  t.after(()=>rm(d,{recursive:true,force:true}));
  const binary=join(d,'fake-agy');
  await writeFile(binary,'#!'+process.execPath+'\n'+`
const rl=require('node:readline').createInterface({input:process.stdin});
if(!process.argv.includes('--sandbox')||!process.argv.includes('--include-default-customizations=false'))process.exit(7);
const send=x=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...x})+'\\n');
let pending, current='session-for-work-only';
rl.on('line',line=>{
 const q=JSON.parse(line);const reply=result=>send({id:q.id,result});
 if(q.method==='initialize'){reply({protocolVersion:1,agentCapabilities:{sessionCapabilities:{resume:true},promptCapabilities:{image:true}}});return;}
 if(q.method==='session/new'||q.method==='session/resume'){if(q.method==='session/resume'&&q.params.sessionId!==current)process.exit(8);reply({sessionId:current});return;}
 if(q.method==='session/prompt'){
   const stream=text=>send({method:'session/update',params:{sessionId:current,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});
   const text=q.params.prompt[0].text;
   if(text.includes('pause-me')){pending=q.id;stream('partial');return;}
   stream('delivered');reply({stopReason:'end_turn'});return;
 }
 if(q.method==='session/cancel'&&pending){send({id:pending,result:{stopReason:'cancelled'}});pending=undefined;}
});
`,{mode:0o700});
  const profile=await loadAgyProfile({data:d,env:{PATH:process.env.PATH,TERMINAL_AGY_BIN:binary}});
  let session,starts=[],delta=[];
  const adapter=()=>createAgyReference({profile,getSession:()=>session,rememberSession:s=>{session=s}});
  let runner=adapter();
  t.after(()=>runner.close());
  const hooks=signal=>({signal,pictures:[],delta:s=>delta.push(s),started:(s,id)=>starts.push([s,id]),workbench(){}});
  const first=new AbortController(),run=runner.run('pause-me',hooks(first.signal));
  const cancelled=assert.rejects(run,e=>e.name==='AbortError');
  for(let i=0;i<1200&&!delta.includes('partial');i++)await delay(10);
  assert(delta.includes('partial'));first.abort();
  await cancelled;await runner.close();
  runner=adapter();
  assert.deepEqual(await runner.run('continue',hooks(new AbortController().signal)),{text:'delivered',pictures:[]});
  assert.equal(starts[0][0],starts[1][0]);assert.notEqual(starts[0][1],starts[1][1]);
});
