import {createHash,timingSafeEqual} from 'node:crypto';
import {splitReport} from './terminal-report.mjs';
const digest=s=>createHash('sha256').update(s).digest();
const error=(status,message)=>Object.assign(Error(message),{status});
const handles={work:'@Codex',agy:'@Antigravity'};

export function createCoordinator(room,token){
  if(!token)return null;
  if(typeof token!=='string'||!/^[A-Za-z0-9._~-]{24,160}$/.test(token))throw Error('FUDIAO_COORDINATOR_TOKEN 需要 24–160 个 URL 安全字符。');
  const expected=digest(token);
  const db=room.db;
  db.exec('CREATE TABLE IF NOT EXISTS coordinator_reports(job INTEGER PRIMARY KEY REFERENCES jobs(id), event INTEGER NOT NULL REFERENCES events(id));');
  const assignment=db.prepare("SELECT id FROM events WHERE id=? AND actor='coordinator' AND dedupe LIKE 'coordinator/bridge/%'");
  const jobs=db.prepare("SELECT j.id,j.lane,j.state,r.event AS report_id,e.body,e.at FROM jobs j LEFT JOIN coordinator_reports r ON r.job=j.id LEFT JOIN events e ON e.id=r.event WHERE j.root_event=? AND j.lane IN ('work','agy') ORDER BY j.id");
  return {
    authorized(header){
      const value=/^Bearer ([A-Za-z0-9._~-]{24,160})$/.exec(String(header||''))?.[1];
      return !!value&&timingSafeEqual(digest(value),expected);
    },
    assign({id,lanes,text,...rest}){
      if(Object.keys(rest).length||typeof id!=='string'||!/^[a-zA-Z0-9_:-]{1,96}$/.test(id)||typeof text!=='string'||!text.trim()||text.length>10000||
        !Array.isArray(lanes)||!lanes.length||lanes.length>2||new Set(lanes).size!==lanes.length||lanes.some(l=>!Object.hasOwn(handles,l)))
        throw error(400,'请提供任务编号、明确的成员列表和一段工作简报。');
      if(room.meta('hold')==='1')throw error(409,'工作群已暂停。请让用户决定何时继续。');
      const event=room.post('coordinator',lanes.map(l=>handles[l]).join(' ')+'\n\n任务：'+text.trim(),'bridge/'+id);
      return {taskId:event.id,duplicate:!!event.duplicate};
    },
    result(taskId){
      if(!Number.isSafeInteger(taskId)||!assignment.get(taskId))return null;
      return {taskId,jobs:jobs.all(taskId).map(j=>({jobId:j.id,lane:j.lane,state:j.state,
        ...(j.report_id?{report:{id:j.report_id,...splitReport(j.lane,j.body),at:j.at}}:{})}))};
    },
    commit(lane,_result,event,job){
      if(Object.hasOwn(handles,lane)&&assignment.get(job.root_event||job.event))
        db.prepare('INSERT INTO coordinator_reports(job,event) VALUES (?,?) ON CONFLICT(job) DO UPDATE SET event=excluded.event').run(job.id,event);
    }
  };
}
