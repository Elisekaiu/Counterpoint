import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReportNotifier} from '../src/report-notifier.mjs';

const report={lane:'work',reportId:17,at:'2026-12-06T11:22:33Z',text:'sensitive content',media:['private.png']};
const webhookToken='example-replace-with-unique-token';
function on(url,token=''){return {FUDIAO_REPORT_WEBHOOK_URL:url,FUDIAO_REPORT_WEBHOOK_TOKEN:token};}
async function listen(t,handler){
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  return 'http://127.0.0.1:'+server.address().port;
}

test('本机接收器收到精简的完成事件、可选认证和稳定编号',async t=>{
  const received=[];
  const root=await listen(t,async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    received.push({url:req.url,method:req.method,auth:req.headers.authorization,event:JSON.parse(raw)});
    res.writeHead(204).end();
  });
  const notify=createReportNotifier({env:on(root+'/reports',webhookToken)});
  assert.equal(await notify(report),true);
  assert.equal(await notify({...report,at:'2026-12-06T11:22:33.000Z',text:'different private text'}),true);
  assert.equal(await notify({...report,reportId:18}),true);
  assert.equal(received[0].url,'/reports');assert.equal(received[0].method,'POST');
  assert.equal(received[0].auth,'Bearer '+webhookToken);
  const expected={type:'fudiao.report.completed',eventId:received[0].event.eventId,agent:'Codex',reportId:17,
    title:'复调 · Codex',body:'交了一份任务回报。'};
  assert.deepEqual(received[0].event,expected);
  assert.match(expected.eventId,/^[a-f0-9]{64}$/);
  assert.equal(received[1].event.eventId,expected.eventId);
  assert.notEqual(received[2].event.eventId,expected.eventId);
});

test('收到重定向或失败时停止本次投递',async t=>{
  let attempts=0;const logs=[];
  const root=await listen(t,(_,res)=>{attempts++;res.writeHead(307,{Location:'/should-not-receive'}).end();});
  const notify=createReportNotifier({env:on(root+'/first'),log:m=>logs.push(m)});
  assert.equal(await notify({...report,lane:'agy'}),false);
  assert.equal(attempts,1);
  assert.deepEqual(logs,['report_webhook_unavailable']);
});

test('未启用或配置无效时跳过通知',async()=>{
  let calls=0;const fetchImpl=async()=>{calls++;throw Error('should not call');};const logs=[];
  for(const env of [{},on('https://127.0.0.1:5000'),on('http://localhost:5000'),on('http://127.1:5000'),
    on('http://0x7f000001:5000'),on('http://127.0.0.1@203.0.113.1'),on('http://127.0.0.1:5000/?token=test'),
    on('http://127.0.0.1:5000/#secret'),on('http://127.0.0.1:5000/?'),on('http://127.0.0.1:5000','a\n b')]){
    assert.equal(await createReportNotifier({env,fetchImpl,log:m=>logs.push(m)})(report),false);
  }
  const notify=createReportNotifier({env:on('http://[::1]:5000'),fetchImpl});
  for(const invalid of [null,{...report,lane:'unknown'},{...report,reportId:0},{...report,at:'-'}]){
    assert.equal(await notify(invalid),false);
  }
  assert.equal(calls,0);
  assert.equal(logs.length,9);
  assert(logs.every(m=>m==='report_webhook_invalid_config'));
});

test('请求设定超时，失败事件由接收器补发',async()=>{
  const logs=[];let n=0;
  const notify=createReportNotifier({env:on('http://[::1]:5000'),log:m=>logs.push(m),fetchImpl:async(url,opts)=>{
    n++;assert.equal(url,'http://[::1]:5000/');assert.equal(opts.method,'POST');assert.equal(opts.redirect,'error');
    assert(opts.signal instanceof AbortSignal);assert.equal(opts.headers.Authorization,undefined);
    return new Response(null,{status:503});
  }});
  assert.equal(await notify(report),false);assert.equal(n,1);assert.deepEqual(logs,['report_webhook_rejected']);
});

test('接收器无响应时在期限内结束请求',{timeout:4500},async t=>{
  let n=0;const root=await listen(t,req=>{n++;req.resume();});
  const logs=[];
  const notify=createReportNotifier({env:on(root+'/hang'),log:m=>logs.push(m)});
  assert.equal(await notify(report),false);
  assert.equal(n,1);
  assert.deepEqual(logs,['report_webhook_unavailable']);
});
