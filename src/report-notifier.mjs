import {createHash} from 'node:crypto';

const agents={work:'Codex',agy:'Antigravity'};
const timeoutMs=2500;

function endpoint(value){
  if(typeof value!=='string'||value.length>2048||/[?#]/.test(value)||!/^http:\/\/(?:127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?(?:\/|$)/.test(value))return null;
  try{
    const url=new URL(value);
    if(url.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash)return null;
    return url.href;
  }catch{return null;}
}

function payload(report){
  if(!report||!Object.hasOwn(agents,report.lane)||!Number.isSafeInteger(report.reportId)||report.reportId<1||
    typeof report.at!=='string'||report.at.length>64)return null;
  const stamp=Date.parse(report.at);
  if(!Number.isFinite(stamp))return null;
  const eventId=createHash('sha256').update(JSON.stringify(['fudiao.report.completed/v1',report.lane,report.reportId,stamp])).digest('hex');
  const agent=agents[report.lane];
  return {type:'fudiao.report.completed',eventId,agent,reportId:report.reportId,title:'复调 · '+agent,body:'交了一份任务回报。'};
}

export function createReportNotifier({env=process.env,fetchImpl=globalThis.fetch,log=()=>{}}={}){
  const config=env.FUDIAO_REPORT_WEBHOOK_URL;
  if(!config)return async()=>false;
  const url=endpoint(config),token=env.FUDIAO_REPORT_WEBHOOK_TOKEN||'';
  // Never log the endpoint, credentials, report, or exception message.
  const warn=code=>{try{log(code);}catch{}};
  if(!url||typeof token!=='string'||(token&&!/^[A-Za-z0-9._~+\/-]{24,256}={0,2}$/.test(token))){
    warn('report_webhook_invalid_config');
    return async()=>false;
  }
  const headers={'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})};
  return async report=>{
    const event=payload(report);
    if(!event)return false;
    try{
      const response=await fetchImpl(url,{
        method:'POST',redirect:'error',cache:'no-store',headers,
        body:JSON.stringify(event),signal:AbortSignal.timeout(timeoutMs)
      });
      if(response.body)void response.body.cancel().catch(()=>{});
      if(response.ok)return true;
      warn('report_webhook_rejected');
    }catch{warn('report_webhook_unavailable');}
    return false;
  };
}
