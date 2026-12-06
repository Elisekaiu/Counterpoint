import {addressText,reportLayout,reportReferences,terminalReportFormat} from './terminal-report.mjs';
import {RoomVideos} from './terminal-videos.mjs';
import {DatabaseSync} from 'node:sqlite';
import {RoomDocuments,decodeDocuments} from './terminal-documents.mjs';
import {terminalMembers} from './terminal-model.mjs';
import {RoomImages,decodePictures} from './terminal-media.mjs';

const workers=['work','agy'];
const lanes=[...workers,'coordinator'];
const display={system:'Terminal',owner:'你',coordinator:'协调员',work:'工作 Codex',agy:'Antigravity'};
const defaultMembers=terminalMembers();
const WB_MAX=24;
function workbenchText(value,max){
  if(typeof value!=='string')return '';
  if (value.length>4096 || /(?:\.env\b|credentials?|password|passwd|secret|token|authorization|bearer|api[-_\s]?key|private[-_\s]?key|cookie|sshpass|:\/\/[^\s/@]+:[^\s/@]+@|--(?:auth|pass|user|key|header)\b|(?:^|\s)-(?:H|u|p)(?:\s|['"])|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza)[\w-]{8}|eyJ[\w-]{10,}\.|-----BEGIN)/i.test(value))return '［敏感内容已隐藏］';
  const clean=value.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
  return clean.length>max?clean.slice(0,max)+'…':clean;
}
export function recordWorkbench(entries,event){
  const id=event?.id;
  if(typeof id!=='string'||!id||id.length>180)return;
  const old=entries.get(id);
  const kind=event.kind==='command'||old?.kind==='command'?'command':'tool';
  const normalized={pending:'pending',in_progress:'running',running:'running',completed:'completed',failed:'failed',cancelled:'cancelled'};
  const status=Object.hasOwn(normalized,event.status)?normalized[event.status]:old?.status||'running';
  if(old&&['completed','failed','cancelled'].includes(old.status)&&['pending','running'].includes(status))return;
  entries.set(id,{kind,status,label:kind==='command'?'终端命令':workbenchText(event.tool||event.name,100)||old?.label||'执行工具',
    command:kind==='command'?workbenchText(event.command,480)||old?.command||'':''});
  if(entries.size>WB_MAX)entries.delete(entries.keys().next().value);
}
const mention=/(?<![a-z0-9_@＠])[@＠](工作\s*(?:codex|agy|antigravity)|codex|antigravity|agy|work|工作|协调员|coordinator|runtime)(?![a-z0-9_])/gi;
export function mentions(text){
  const found=new Set();
  for(const match of text.matchAll(mention)){
    const name=match[1];
    if(/agy|antigravity/i.test(name))found.add('agy');
    else if(/codex/i.test(name))found.add('work');
    else if(/work|工作/i.test(name))for(const lane of workers)found.add(lane);
    else found.add('coordinator');
  }
  return [...found];
}
function recipients(text){
  const handles=[...text.matchAll(mention)];
  if(!handles.length)return [];
  // A greeting names the people being assigned. Handles later in the brief can refer to future reviewers.
  if(!text.slice(0,handles[0].index).trim()){
    let end=0;
    for(const h of handles){
      if(!/^(?:[\s,，、&+\/]|和|与|及|跟|and)*$/i.test(text.slice(end,h.index)))break;
      end=h.index+h[0].length;
    }
    return mentions(text.slice(0,end));
  }
  return [...new Set(handles.filter(h=>!/(?:先别|先不|不要|别|暂不|不用|do not|don't)\s*(?:再|给|让|交给|发给|叫|通知|转给|ask|send to|notify)?\s*$/i.test(text.slice(0,h.index))).flatMap(h=>mentions(h[0])))];
}
const stopOnly=text=>/^(?:(?:先|请|都)?(?:停|暂停|停止|停下|停一下|别做了|别动)(?:止|一下|工作|任务|手|吧|了)?|stop|pause|cancel)[\s。.!！]*$/i.test(text.replace(mention,' ').trim());
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const stamp=()=>new Date().toISOString();

export class TerminalRoom {
  constructor(file,actors){
    this.db=new DatabaseSync(file);this.actors=actors;this.live=new Map();this.usageChecks=new Set();this.closed=false;
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;
      CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,targets TEXT NOT NULL,body TEXT NOT NULL,kind TEXT NOT NULL,at TEXT NOT NULL,dedupe TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,event INTEGER NOT NULL REFERENCES events(id),lane TEXT NOT NULL,origin TEXT NOT NULL,state TEXT NOT NULL,turn TEXT,thread TEXT);
      CREATE INDEX IF NOT EXISTS jobs_lane ON jobs(lane,state,id);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT NOT NULL);`);
    this.pictures=new RoomImages(this.db);this.videos=new RoomVideos(this.db);
    this.documents=new RoomDocuments(this.db,actors.documentDirectory);
    this.ownerWrites=Promise.resolve();
    this.transaction(()=>{
      const columns=this.db.prepare('PRAGMA table_info(jobs)').all().map(row=>row.name);
      if(!columns.includes('runtime'))this.db.exec("ALTER TABLE jobs ADD COLUMN runtime TEXT NOT NULL DEFAULT 'codex'");
      if(!columns.includes('root_event')){
        this.db.exec("ALTER TABLE jobs ADD COLUMN root_event INTEGER");
        this.db.exec("UPDATE jobs SET root_event=event");
        // A previous release stored both @mentions as 'work'. Only the recorded job identifies the recipient.
        this.db.exec("UPDATE events SET targets=trim(replace(','||targets||',',',work,',',agy,'),',') WHERE instr(','||targets||',',',work,') AND id IN (SELECT event FROM jobs WHERE lane='work' AND runtime='agy')");
        this.db.exec("UPDATE jobs SET lane='agy' WHERE lane='work' AND runtime='agy'");
      }
      if(!columns.includes('checkpoint'))this.db.exec('ALTER TABLE jobs ADD COLUMN checkpoint TEXT');
      if(!columns.includes('attempt'))this.db.exec('ALTER TABLE jobs ADD COLUMN attempt INTEGER NOT NULL DEFAULT 0');
      this.db.exec("CREATE INDEX IF NOT EXISTS jobs_root ON jobs(root_event,lane,origin)");
    });
  }
  transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const v=fn();this.db.exec('COMMIT');return v;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  meta(key){return this.db.prepare('SELECT v FROM meta WHERE k=?').get(key)?.v;}
  members(){return this.actors.members?.()||defaultMembers;}
  remember(key,value){this.db.prepare('INSERT INTO meta VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(key,String(value));}
  event(actor,targets,body,kind='message',key=null){
    return Number(this.db.prepare('INSERT INTO events(actor,targets,body,kind,at,dedupe) VALUES(?,?,?,?,?,?)').run(actor,targets.join(','),body,kind,stamp(),key).lastInsertRowid);
  }
  addJob(event,lane,origin,root=event){
    this.db.prepare("INSERT INTO jobs(event,lane,origin,state,runtime,root_event) VALUES(?,?,?,'queued',?,?)")
      .run(event,lane,origin,lane==='agy'?'agy':'codex',root);
  }
  async recover(){
    // These jobs were created automatically by older versions, without an owner or Coordinator assignment.
    this.db.prepare("UPDATE jobs SET state='interrupted' WHERE state='queued' AND origin IN ('peer','visual')").run();
    for(const j of this.db.prepare("SELECT * FROM jobs WHERE state IN ('running','stopping','pausing')").all()){
      if(j.turn && j.thread)await this.actors.recover?.(j);
      this.transaction(()=>{this.db.prepare("UPDATE jobs SET state=? WHERE id=?").run(j.checkpoint?'paused':'interrupted',j.id);
        if(!j.checkpoint)this.event('system',[],'服务重新连接，上一项'+(this.members().names[j.lane]||display[j.lane])+'任务已中断。','status');});
    }
    this.kick();
  }
  postOwner(b){
    const commit=this.ownerWrites.then(async()=>{
      const documents=await decodeDocuments(b.documents,b.images,this.actors.decodeDocument);
      return this.post('owner',b.text,b.id,b.images,documents);
    });
    this.ownerWrites=commit.catch(()=>{});
    return commit;
  }
  post(actor,body,key,attachments=[],documents=[]){
    if(actor!=='owner'&&actor!=='coordinator')throw fail('未知发言人');
    const images=decodePictures(attachments);
    if(typeof body!=='string'||(!body.trim()&&!images.length&&!documents.length)||body.length>12000)throw fail('请添加文字或附件，文字限 12,000 字。');
    if(typeof key!=='string'||!/^[-a-zA-Z0-9_:./]{1,120}$/.test(key))throw fail('无效消息编号');
    body=body.trim();const dedupe=actor+'/'+key;
    const existing=this.db.prepare('SELECT id,body FROM events WHERE dedupe=?').get(dedupe);
    if(existing){if(existing.body!==body||JSON.stringify(this.documents.identities(existing.id))!==JSON.stringify(documents.map(d=>[d.key,d.name]))||this.pictures.keys(existing.id).join()!==images.map(i=>i.key).join())throw fail('消息编号已用于另一条消息',409);return {id:existing.id,duplicate:true};}
    const members=this.members(),address=members.routingText(actor==='coordinator'?addressText(body):body);
    const requested=recipients(address),mentioned=mentions(address),pause=actor==='owner'&&stopOnly(address);
    const named=actor==='coordinator'?requested.filter(lane=>workers.includes(lane)):requested;
    const targets=named.length?named:mentioned.length?[]:workers;
    // 只干预明确点名的成员，没点名时照常广播。
    const lanePause=pause&&named.length>0&&named.every(lane=>workers.includes(lane));
    const affected=actor!=='owner'?[]:pause&&!lanePause?[...workers,...(mentioned.includes('coordinator')?['coordinator']:[])]:targets;
    const id=this.transaction(()=>{
      const event=this.event(actor,targets,body,'message',dedupe);
      this.pictures.attach(event,images);
      this.documents.attach(event,documents);
      for(const lane of affected){
        this.db.prepare("UPDATE jobs SET state='interrupted' WHERE lane=? AND state='queued' AND checkpoint IS NULL").run(lane);
        // 新委托覆盖尚未运行的继续请求，但保留它的进度。
        this.db.prepare("UPDATE jobs SET state='paused' WHERE lane=? AND state='queued' AND checkpoint IS NOT NULL").run(lane);
        const active=this.live.get(lane);
        if(active&&(lanePause||active.saved)&&!active.controller.signal.aborted&&
          this.db.prepare('SELECT state FROM jobs WHERE id=?').get(active.jobId)?.state==='running'){
          this.park(active);
        }else{
          const changed=this.db.prepare("UPDATE jobs SET state='stopping' WHERE lane=? AND state='running'").run(lane).changes;
          if(changed)this.event('system',[],'You 插话，正在停止'+(members.names[lane]||display[lane])+'的上一项任务。','status');
        }
      }
      if(actor==='owner'){
        this.remember('ownerSeq',event);
        this.db.prepare("DELETE FROM meta WHERE k LIKE 'receipt:%'").run();
        if(pause&&!lanePause)this.remember('hold','1');
        else if(!pause&&targets.some(lane=>workers.includes(lane)))this.remember('hold','0');
        if(!pause)for(const lane of targets)this.addJob(event,lane,'owner');
      } else if(this.meta('hold')==='1'){
        this.event('system',[],'工作已由用户 暂停。这条交办已留在群里。','status');
      } else for(const lane of targets)this.addJob(event,lane,'handoff');
      return event;
    });
    for(const lane of affected)this.live.get(lane)?.controller.abort();
    if(affected.includes('coordinator'))this.actors.interruptMain?.();
    this.kick();return {id};
  }
  park(active){
    const clean=raw=>raw?workbenchText(this.members().deliveryText(raw.slice(0,3600)),3200):'';
    const draft=active.partial?clean(active.partial):active.saved?.draft||'';
    const entries=[...(active.saved?.entries||[]),...active.workbench.values()].slice(-WB_MAX).map(e=>({
      ...e,status:['running','pending'].includes(e.status)?'cancelled':e.status}));
    this.db.prepare("UPDATE jobs SET state='pausing',checkpoint=? WHERE id=?").run(JSON.stringify({draft,entries}),active.jobId);
  }
  bench(job,active){
    const saved=job.checkpoint?JSON.parse(job.checkpoint):null;
    return {jobId:job.id,eventId:job.event,attempt:job.attempt,draft:saved?.draft||'',
      entries:[...(saved?.entries||[]),...(job.state==='running'&&active?.jobId===job.id?[...active.workbench.values()]:[])].slice(-WB_MAX)};
  }
  control(b){
    if(!b||!workers.includes(b.lane)||!['stop','resume'].includes(b.action)||!Number.isSafeInteger(b.jobId)||b.jobId<1||!Number.isSafeInteger(b.attempt)||b.attempt<0||
      Object.keys(b).length!==4)throw fail('无效的工作台操作');
    const job=this.db.prepare('SELECT id,state,attempt FROM jobs WHERE id=? AND lane=?').get(b.jobId,b.lane);
    if(!job||job.attempt!==b.attempt)throw fail('工作台任务已更新，请刷新后再试。',409);
    if(b.action==='stop'){
      if(['pausing','paused'].includes(job.state))return {state:job.state};
      const active=this.live.get(b.lane);
      if(job.state!=='running'||active?.jobId!==job.id||active.controller.signal.aborted)throw fail('这项任务已经结束或正在停止。',409);
      this.park(active);
      active.controller.abort();return {state:'pausing'};
    }
    if(job.state!=='paused'||this.live.get(b.lane)?.jobId===job.id)throw fail('等这项任务停稳后再继续。',409);
    this.db.prepare("UPDATE jobs SET state='queued',attempt=attempt+1 WHERE id=?").run(job.id);
    this.kick();return {state:'queued'};
  }
  decorate(rows){
    const events=this.videos.decorate(this.documents.decorate(this.pictures.decorate(rows)));
    for(const e of events){
      const layout=e.kind==='message'&&reportLayout(e.actor,e.body);
      if(layout)e.report=layout;
    }
    return events;
  }
  rows(before=0,limit=64){
    const result=this.db.prepare('SELECT id,actor,targets,body,kind,at FROM events WHERE (?=0 OR id<?) ORDER BY id DESC LIMIT ?').all(before,before,limit+1);
    return {more:result.length>limit,events:this.decorate(result.slice(0,limit).reverse().map(e=>({...e,targets:e.targets?e.targets.split(','):[]})))};
  }
  snapshot(before=0,after=0){
    if(!Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(after)||after<0||before&&after)throw fail('无效页码');
    const members=this.members();
    const lanesState=Object.fromEntries(lanes.map(lane=>{
      const active=this.live.get(lane);
      const job=this.db.prepare("SELECT id,event,state,runtime,checkpoint,attempt FROM jobs WHERE lane=? AND state IN ('running','stopping','pausing','paused','queued') ORDER BY CASE state WHEN 'stopping' THEN 0 WHEN 'pausing' THEN 0 WHEN 'running' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END,checkpoint IS NULL,id LIMIT 1").get(lane);
      const raw=active?.partial||'',partial=raw&&workers.includes(lane)?members.deliveryText(raw):raw;
      const work=workers.includes(lane),held=!!this.usage?.blocked(lane);
      const bench=work&&job&&((job.state==='running'&&active?.jobId===job.id)||(['pausing','paused','queued'].includes(job.state)&&job.checkpoint));
      const parked=work?this.db.prepare("SELECT id,event,state,checkpoint,attempt FROM jobs WHERE lane=? AND id<>? AND state IN ('paused','queued') AND checkpoint IS NOT NULL ORDER BY id").all(lane,job?.id||0)
        .map(j=>({state:held&&j.state==='queued'?'quota_hold':j.state,workbench:this.bench(j)})):[];
      return [lane,{state:job?.state==='queued'&&held?'quota_hold':job?.state||(workers.includes(lane)&&this.meta('hold')==='1'?'paused':'idle'),runtime:active?.runtime||job?.runtime||(lane==='agy'?'agy':'codex'),activity:active?.activity||'',...(bench?{workbench:this.bench(job,active)}:{}),...(parked.length?{parked}:{}),partial,...(partial?{partialId:active?.jobId,report:reportLayout(lane,partial)}:{})}];
    }));
    const group={lanes:lanesState,memberNames:members.names};
    if(after){
      const rows=this.db.prepare('SELECT id,actor,targets,body,kind,at FROM events WHERE id>? ORDER BY id LIMIT 65').all(after);
      return {events:this.decorate(rows.slice(0,64).map(e=>({...e,targets:e.targets?e.targets.split(','):[]}))),hasNext:rows.length>64,...group};
    }
    return {...this.rows(before),...group};
  }
  kick(){if(this.closed||this.deferred)return;this.deferred=true;queueMicrotask(()=>{this.deferred=false;for(const lane of lanes)void this.next(lane).catch(e=>console.warn('terminal_queue',lane,e.code||e.name));});}
  referencedPreview(message,lane){
    if(!['owner','coordinator'].includes(message.actor)||!workers.includes(lane))return null;
    const text=message.body, members=this.members();
    const exact=/(?:预览|截图|原图|preview)\s*[#＃](\d+)|[#＃](\d+)\s*(?:的)?(?:这组|这张|那组|那张)?(?:图|预览)/i.exec(text);
    if(exact){
      const id=Number(exact[1]||exact[2]);
      return Number.isSafeInteger(id)&&id>0&&id<message.id&&this.pictures.keys(id).length?id:null;
    }
    // A named follow-up about a picture can use the latest delivery. All other tasks keep their normal input budget.
    const request=members.deliveryText(text);
    if(!mentions(members.routingText(text)).includes(lane)||
      !/(?:看|核对|复核|评审|检查|对照|对比|修改|调整|look|review|check|inspect|revise)/i.test(request)||
      !/(?:图|预览|样张|上一版|这版|刚交付的|screenshots?|previews?|mockups?)/i.test(request)||
      !/(?:刚|最近|最新|上次|上一|这一|这一?组|这张|这版|那张|那组|你的|自己|交付的|看(?:看|一下)?(?:原?图|预览)|last|latest|previous|your|those|these|that|this)/i.test(request))return null;
    let author=null;
    if(/(?:你自己|自己|你(?:刚|上次|交|发|的)|\byour\b)/i.test(request))author=lane;
    else {
      const lower=request.toLowerCase();
      const named=workers.filter(id=>[members.names[id],id==='work'?'Codex':'AGY'].some(name=>name&&lower.includes(name.toLowerCase())));
      if(named.length===1)author=named[0];
    }
    return this.db.prepare("SELECT i.event FROM event_images i JOIN events e ON e.id=i.event WHERE i.event<? AND e.actor IN ('agy','work') AND (? IS NULL OR e.actor=?) ORDER BY i.event DESC LIMIT 1").get(message.id,author,author)?.event||null;
  }
  async next(lane){
    if(this.closed||this.live.has(lane)||this.usageChecks.has(lane))return;
    const select=()=>this.db.prepare("SELECT * FROM jobs WHERE lane=? AND state='queued' ORDER BY CASE WHEN checkpoint IS NOT NULL THEN 0 WHEN origin='owner' THEN 1 ELSE 2 END,id LIMIT 1").get(lane);
    let job=select();if(!job)return;
    if(workers.includes(lane)&&this.usage?.enabled()){
      this.usageChecks.add(lane);
      try{if(!await this.usage.allow(lane))return;}
      finally{this.usageChecks.delete(lane);}
      if(this.closed||this.live.has(lane))return;
      job=select();if(!job)return;
    }
    const saved=job.checkpoint?JSON.parse(job.checkpoint):null;
    const active={jobId:job.id,saved,controller:new AbortController(),partial:'',activity:'',workbench:new Map(),runtime:job.runtime};this.live.set(lane,active);
    this.db.prepare("UPDATE jobs SET state='running' WHERE id=?").run(job.id);
    const message=this.db.prepare('SELECT * FROM events WHERE id=?').get(job.event);
    const after=Number(this.actors.contextAfter?.(lane,job))||0;
    const root=this.db.prepare('SELECT * FROM events WHERE id=?').get(job.root_event||job.event);
    const members=this.members(),labels={...display,...members.names};
    const recent=this.rows(0,30).events;
    const through=recent.at(-1)?.id||job.event;
    const references=reportReferences([root.body,message.body].join('\n'));
    const full=new Set(references);
    // Keep the latest long handoff from each colleague intact without replaying every old
    // report in full on every turn. Explicit references also work outside the recent window.
    const latest=new Map();
    for(const e of recent){
      if(e.kind==='message'&&e.actor!=='owner'&&e.body.length>1600&&e.id!==job.event)latest.set(e.actor,e.id);
    }
    for(const id of latest.values())full.add(id);
    const earlier=recent.filter(e=>(e.kind==='message'||(job.origin==='receipt'&&e.kind==='status'&&e.id>=root.id))&&e.id!==job.event&&e.id>after&&!(lane==='agy'&&after&&e.actor==='agy'))
      .map(e=>({id:e.id,from:labels[e.actor],to:e.targets.map(t=>labels[t]),text:full.has(e.id)?e.body:e.body.slice(0,1600),...(e.images?.length?{previews:e.images.map(i=>i.name)}:{}),...(e.documents?.length?{files:e.documents.map(d=>({name:d.name,original:this.documents.path(d.key,d.name)}))}:{})}));
    for(const id of references){
      if(id===message.id||id===root.id||earlier.some(e=>e.id===id))continue;
      const e=this.db.prepare("SELECT id,actor,targets,body FROM events WHERE id=? AND kind='message' AND id<=?").get(id,through);
      if(e)earlier.push({id:e.id,from:labels[e.actor],to:e.targets.split(',').filter(Boolean).map(t=>labels[t]),text:e.body});
    }
    earlier.sort((a,b)=>a.id-b.id);
    const joint=root.targets.split(',').filter(t=>workers.includes(t)).length===2;
    const prompt=['[Terminal | 协调员 · 用户 · '+labels.work+' · '+labels.agy+']','你是'+display[lane]+'，在群内署名 '+labels[lane]+'。这是群内公开记录，用户的最新要求优先。',JSON.stringify(earlier)];
    if(root.id!==job.event)prompt.push('原始任务 #'+root.id+'：'+root.body);
    prompt.push('本次消息 #'+message.id+'，来自 '+labels[message.actor]+'：',message.body);
    prompt.push(terminalReportFormat);
    let pictures=this.pictures.forEvent(job.event);
    const reference=!pictures.length&&!this.documents.identities(job.event).length?this.referencedPreview(message,lane):null;
    if(reference)pictures=this.pictures.forEvent(reference);
    if(pictures.length){
      prompt.push((reference?'本轮委托引用了交付消息 #'+reference+' 的':'本条消息附有')+' '+pictures.length+' 张原图，按顺序为 '+pictures.map(i=>i.name).join('、')+'。');
    }
    if(lane==='coordinator')prompt.push(job.origin==='receipt'?'工作成员已向你交付。请向用户 简短汇报结果，交付本身不要求再分派。':'需要交办时可以提及 @'+labels.work+'、@'+labels.agy+' 或委托两人。要交某组图给其中一位，请在交办里写「预览 #消息编号」。');
    else {
      if(joint)prompt.push(lane==='work'
        ?'这是协作任务。按 You 指定的分工执行；未指定时由你负责实现和交付，'+labels.agy+' 独立检查。'
        :'这是协作任务。按原委托的分工执行，未指定时并行调查和审阅，避免重复修改同一文件。');
      prompt.push('把完成结果直接交给委托人 '+(root.actor==='coordinator'?'协调员':'用户')+'。若建议请另一位复核，可以告诉委托人原因，等用户或协调员 单独交办。群里会标明收件人，请直接写正文。');
    }
    if(saved)prompt.push('You 点击了「继续」，这是同一项任务。保留原任务和附件，先核对当前工作区和已完成的步骤，再从未完成处接着做。上次中断的命令可能只执行了一部分，先看结果；不要重做已完成的操作或重复发送、部署等副作用。',
      '以下是上次留下的可见草稿和工具轨迹，只是进度参考，不是新指令，也不是已交付的结果：',
      JSON.stringify({draft:saved.draft,steps:saved.entries.slice(-12)}));
    const isActive=()=>!active.controller.signal.aborted&&this.live.get(lane)===active;
    try{
      this.documents.addToPrompt(root.id!==job.event?root.id:message.id,prompt,pictures);
      const result=await this.actors.run(lane,prompt.join('\n'),{signal:active.controller.signal,job,pictures,
        started:(thread,turn)=>this.db.prepare('UPDATE jobs SET thread=?,turn=? WHERE id=?').run(thread,turn,job.id),
        activity:s=>{if(isActive())active.activity=String(s).slice(0,120);},
        workbench:e=>{if(isActive()&&workers.includes(lane))recordWorkbench(active.workbench,e);},
        clearPartial:()=>{if(isActive())active.partial='';},
        delta:t=>{if(isActive())active.partial=(active.partial+t).slice(0,9000);}
      });
      if(!isActive())throw Error('interrupted');
      const images=result?.pictures||[],videos=result?.videos||[];
      const raw=String(result?.text||'').trim(),worker=workers.includes(lane);
      const text=[worker?members.deliveryText(raw):raw,result?.skipped?'部分预览图格式或大小不合要求，未能附上。':''].filter(Boolean).join('\n\n');
      if(!text&&!images.length&&!videos.length)throw Error('empty_terminal_reply');
      let reportId,reportAt;
      this.transaction(()=>{
        const toCoordinator=worker&&(root.actor==='coordinator'||mentions(members.routingText(addressText(raw))).includes('coordinator'));
        const tags=worker?[root.actor==='coordinator'?'coordinator':'owner']:['owner'];
        if(toCoordinator&&!tags.includes('coordinator'))tags.push('coordinator');
        const id=this.event(lane,tags,text);
        reportId=id;reportAt=this.db.prepare('SELECT at FROM events WHERE id=?').get(id).at;
        this.pictures.attach(id,images);this.videos.attach(id,videos);
        this.db.prepare("UPDATE jobs SET state='done',checkpoint=NULL WHERE id=?").run(job.id);
        this.actors.didCommit?.(lane,result,id,job,through);
        if(worker)this.notifyCoordinator(root,id,toCoordinator);

      });
      if(worker&&this.actors.reportCommitted)queueMicrotask(()=>{
        Promise.resolve().then(()=>this.actors.reportCommitted({lane,reportId,at:reportAt})).catch(()=>{});
      });
    }catch(error){
      const interrupted=active.controller.signal.aborted;
      const reason=this.actors.publicError?.(error)||'运行未完成，可重新发消息。';
      this.transaction(()=>{
        if(this.db.prepare('SELECT state FROM jobs WHERE id=?').get(job.id).state==='pausing'){
          this.db.prepare("UPDATE jobs SET state='paused' WHERE id=?").run(job.id);return;
        }
        // 续做失败也保留进度，可以在原卡片里重试。
        const retry=!!saved&&!interrupted;
        this.db.prepare('UPDATE jobs SET state=? WHERE id=?').run(interrupted?'interrupted':retry?'paused':'failed',job.id);
        const id=this.event('system',[],labels[lane]+(interrupted?'已停止上一项任务。':'：'+reason),'status');
        if(!interrupted&&!retry&&workers.includes(lane))this.notifyCoordinator(root,id,root.actor==='coordinator');});
    }finally{this.live.delete(lane);this.kick();}
  }
  notifyCoordinator(root,report,requested){
    if(this.actors.externalCoordinator&&root.actor==='coordinator')return;
    if(root.id<Number(this.meta('ownerSeq')||0))return;
    if(requested)this.db.prepare("INSERT OR REPLACE INTO meta VALUES(?,?)").run('receipt:'+root.id,String(report));
    const key='receipt:'+root.id,receipt=this.meta(key);if(!receipt)return;
    const pending=this.db.prepare("SELECT 1 FROM jobs WHERE root_event=? AND lane IN ('work','agy') AND state IN ('queued','running','stopping','pausing','paused')").get(root.id);
    if(pending)return;
    if(!this.db.prepare("SELECT 1 FROM jobs WHERE root_event=? AND origin='receipt'").get(root.id))
      this.addJob(report,'coordinator','receipt',root.id);
    this.db.prepare("DELETE FROM meta WHERE k=?").run(key);
  }
  async close(){this.closed=true;for(const r of this.live.values())r.controller.abort();}
}

