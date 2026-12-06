import assert from 'node:assert/strict';
import {test} from 'node:test';
import {localAccess} from '../src/local-access.mjs';
test('本机开发默认免登录；选填访问口令后必须用自己的口令',()=>{
 const sample='this-is-only-a-test-token';
 const header=(name,value)=>'Basic '+Buffer.from(name+':'+value).toString('base64');
 assert.equal(localAccess()(),true);
 assert.equal(localAccess(sample)(header('fudiao',sample)),true);
 assert.equal(localAccess(sample)(header('fudiao','wrong')),false);
 assert.equal(localAccess(sample)(header('somebody',sample)),false);
 assert.throws(()=>localAccess('too-short'));
});

test('本机额度守卫保留待办，只有新读数恢复才放行',async()=>{
 const [{terminalUsage},{TerminalRoom}]=await Promise.all([import('../src/quota-guard.mjs'),import('../src/terminal-room.mjs')]);
 const room=new TerminalRoom(':memory:',{});let now=Date.now(),state={};
 const guard=terminalUsage({room,readWindows:async()=>state,now:()=>now,interval:0});
 try{
  guard.configure({mode:'hold',agy5h:15,agyWeekly:15,codexWeekly:15});
  assert.equal(await guard.allow('work'),true);
  now+=60000;state={codexWeekly:{remaining:8,at:new Date(now).toISOString()}};
  assert.equal(await guard.allow('work'),false);
  now+=60000;state={};
  assert.equal(await guard.allow('work'),false);
  now+=60000;state={codexWeekly:{remaining:73,at:new Date(now).toISOString()}};
  assert.equal(await guard.allow('work'),true);
 }finally{guard.close();await room.close();room.db.close();}
});

test('浏览器可分段读取已交付视频，不需要把整个视频一次读入内存',async()=>{
 const {createServer}=await import('node:http');
 const {once}=await import('node:events');
 const {serveLocalVideo}=await import('../src/local-video.mjs');
 const bytes=Buffer.from('0123456789');
 const server=createServer((req,res)=>void serveLocalVideo(req,res,start=>start===null?{size:bytes.length}:{data:bytes.subarray(Number(start),Number(start)+3).toString('base64')}));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const url='http://127.0.0.1:'+server.address().port;
  const part=await fetch(url,{headers:{Range:'bytes=2-7'}});
  assert.equal(part.status,206);
  assert.equal(part.headers.get('content-range'),'bytes 2-7/10');
  assert.equal(await part.text(),'234567');
  const bad=await fetch(url,{headers:{Range:'bytes=20-'}});
  assert.equal(bad.status,416);
 }finally{server.close();}
});
