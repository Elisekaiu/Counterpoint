const WEEK=10080, MAX_AGE=3*60_000, PULL_MS=90000;
const specs=[
  {id:'agy5h',label:'Antigravity 5 小时',lane:'agy'},
  {id:'agyWeekly',label:'Antigravity 每周',lane:'agy'},
  {id:'codexWeekly',label:'Codex 每周',lane:'work'}
];
const modes=new Set(['off','warn','hold']);
const defaults={mode:'off',agy5h:15,agyWeekly:15,codexWeekly:15};
const keys=Object.keys(defaults);
export function normalizeGuard(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||!keys.every(k=>Object.hasOwn(value,k))||!modes.has(value.mode)||specs.some(x=>!Number.isInteger(value[x.id])||value[x.id]<1||value[x.id]>90))
    throw Object.assign(Error('请选择预警模式，并输入 1–90% 的剩余额度阈值。'),{status:400});
  return Object.fromEntries(keys.map(k=>[k,value[k]]));
}
function agyWindow(value,window){
  const group=value?.groups?.find(g=>g.buckets?.some(b=>/^gemini(?:[-_]|$)/i.test(b.id)));
  const b=group?.buckets.find(b=>b.window===window&&Number.isFinite(b.fraction));
  return b?{remaining:b.fraction*100,resetAt:b.resetAt||null,at:value.asOf||null,stale:!!value.stale}:null;
}
function codexWindow(value,now){
  const group=value?.buckets?.find(b=>b.id==='codex'||b.limit_id==='codex');
  const b=[group?.primary,group?.secondary].find(w=>Number(w?.window_duration_mins)===WEEK);
  if(!Number.isFinite(b?.remaining_percent))return null;
  const d=new Date(Number(b.resets_at)*1000);
  return {remaining:Math.max(0,Math.min(100,b.remaining_percent)),resetAt:Number(b.resets_at)>0&&Number.isFinite(+d)?d.toISOString():null,at:new Date(now).toISOString(),stale:false};
}
function fresh(reading,now){
  return reading&&!reading.stale&&Number.isFinite(Date.parse(reading.at))&&now-Date.parse(reading.at)>=-15_000&&now-Date.parse(reading.at)<MAX_AGE&&(!reading.resetAt||Date.parse(reading.resetAt)>now);
}
export function terminalUsage({room,readAgy,readCodex,readWindows,now=Date.now,interval=PULL_MS}){
  let settings=defaults;
  try{const saved=room.meta('usageGuard');if(saved)settings=normalizeGuard(JSON.parse(saved));}catch{}
  let windows={},pending,lastAttempt=-Infinity;
  const held=new Set();
  if(settings.mode==='hold')for(const lane of ['work','agy'])if(room.meta('usageHold:'+lane)==='1')held.add(lane);
  async function read(force=false){
    if(pending)return pending;
    if(now()-lastAttempt<(force?8000:45000))return windows;
    lastAttempt=now();
    pending=(readWindows ? Promise.resolve().then(readWindows).catch(()=>({})) : Promise.allSettled([Promise.resolve().then(()=>readAgy(force)),Promise.resolve().then(readCodex)]).then(([a,c])=>({agy5h:agyWindow(a.value,'5h'),agyWeekly:agyWindow(a.value,'weekly'),codexWeekly:codexWindow(c.value,now())}))).then(results=>{
      for(const spec of specs){
        const value=results[spec.id],old=windows[spec.id];
        windows[spec.id]=value||(old?{...old,stale:true}:null);
      }
      return windows;
    }).finally(()=>{pending=null;});
    return pending;
  }
  function evaluate(lane){
    if(settings.mode==='off')return;
    const watch=specs.filter(x=>x.lane===lane),known=watch.filter(x=>fresh(windows[x.id],now()));
    const low=known.filter(x=>windows[x.id].remaining<=settings[x.id]);
    if(settings.mode==='hold'){
      if(low.length&&!held.has(lane)){held.add(lane);room.remember('usageHold:'+lane,'1');}
      else if(!low.length&&known.length===watch.length&&held.delete(lane))room.remember('usageHold:'+lane,'0');
    }
    const key='usageWarn:'+lane;
    if(low.length&&room.meta(key)!=='1'){
      const list=low.map(x=>x.label+' 剩 '+Number(windows[x.id].remaining.toFixed(1))+'%').join('、');
      room.transaction(()=>{room.remember(key,'1');room.event('system',[],list+'。'+(settings.mode==='hold'?'已保留待办，暂停启动新任务；进行中的任务不打断。':'建议收尾并写好交接。'),'status');});
    }else if(!low.length&&known.length===watch.length&&room.meta(key)==='1')room.remember(key,'0');
  }
  const snapshot=()=>({settings:{...settings},held:[...held],windows:Object.fromEntries(specs.map(({id})=>[id,windows[id]?{...windows[id],stale:!fresh(windows[id],now())}:null]))});
  const timer=interval>0?setInterval(async()=>{
    if(settings.mode==='off'||room.closed)return;
    try{
      const lanes=room.db.prepare("SELECT DISTINCT lane FROM jobs WHERE lane IN ('work','agy') AND state IN ('queued','running')").all().map(x=>x.lane);
      if(!lanes.length)return;
      await read();
      if(room.closed)return;
      const unblocked=lanes.filter(lane=>{const was=held.has(lane);evaluate(lane);return was&&!held.has(lane);});
      if(unblocked.length)room.kick();
    }catch{}
  },interval):null;
  timer?.unref();
  return {
    enabled:()=>settings.mode!=='off',
    blocked:lane=>held.has(lane),
    async allow(lane){if(settings.mode==='off')return true;await read();if(room.closed)return false;evaluate(lane);return !held.has(lane);},
    async status(force){await read(force);return snapshot();},
    configure(value){
      const next=normalizeGuard(value),same=keys.every(k=>next[k]===settings[k]);
      if(same)return snapshot();
      settings=next;
      room.transaction(()=>{
        room.remember('usageGuard',JSON.stringify(settings));
        if(settings.mode!=='hold'){held.clear();for(const lane of ['work','agy'])room.remember('usageHold:'+lane,'0');}
        for(const lane of ['work','agy'])room.remember('usageWarn:'+lane,'0');
      });
      room.kick();return snapshot();
    },
    close(){if(timer)clearInterval(timer);}
  };
}
