import {createHash} from 'node:crypto';
import {basename} from 'node:path';
export const clipLimit=16*1024*1024,chunkSize=256*1024;
function boxes(b,start,end){
  const found=[];let pos=start;
  while(pos+8<=end){
    let size=b.readUInt32BE(pos),head=8;const type=b.toString('latin1',pos+4,pos+8);
    if(size===1){if(pos+16>end)break;const n=b.readBigUInt64BE(pos+8);if(n>BigInt(end))break;size=Number(n);head=16;}
    if(size===0)size=end-pos;
    if(size<head||pos+size>end)break;
    found.push({type,start:pos+head,end:pos+size});if(found.length>4096)throw Error('MP4 文件无效');pos+=size;
  }
  if(pos!==end)throw Error('MP4 文件截断');return found;
}
export function clip(bytes,name='Preview.mp4'){
  if(!Buffer.isBuffer(bytes)||bytes.length<32||bytes.length>clipLimit)throw Error('视频须为 16 MiB 内的 MP4');
  const top=boxes(bytes,0,bytes.length),children=o=>boxes(bytes,o.start,o.end);
  const movie=top.find(o=>o.type==='moov');if(!movie||!top.some(o=>o.type==='ftyp')||!top.some(o=>o.type==='mdat'&&o.end>o.start))throw Error('MP4 缺少视频数据');
  const video=children(movie).filter(o=>o.type==='trak').some(t=>children(t).filter(o=>o.type==='mdia').some(m=>children(m).some(h=>h.type==='hdlr'&&h.end>=h.start+12&&bytes.toString('latin1',h.start+8,h.start+12)==='vide')));
  if(!video)throw Error('MP4 缺少视频轨道');
  const clean=basename(String(name).replaceAll('\\','/')).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,96)||'Preview.mp4';
  return {key:createHash('sha256').update(bytes).digest('hex'),name:clean,mime:'video/mp4',bytes};
}
export function wireClip(v){return {name:v.name,data:v.bytes.toString('base64')};}
export function decodeClips(input=[]){
  if(!Array.isArray(input)||input.length>1)throw Error('每条交付限一个视频');
  return input.map(v=>{if(typeof v?.data!=='string'||v.data.length>Math.ceil(clipLimit/3)*4)throw Error('视频太大');const b=Buffer.from(v.data,'base64');if(b.toString('base64')!==v.data)throw Error('视频编码无效');return clip(b,v.name);});
}
export class RoomVideos{
  constructor(db){this.db=db;db.exec('CREATE TABLE IF NOT EXISTS terminal_videos(hash TEXT PRIMARY KEY,bytes BLOB NOT NULL); CREATE TABLE IF NOT EXISTS event_videos(event INTEGER PRIMARY KEY REFERENCES events(id),hash TEXT NOT NULL REFERENCES terminal_videos(hash),name TEXT NOT NULL)');}
  attach(event,items=[]){if(items.length>1)throw Error('每条交付限一个视频');for(const v of items){
    this.db.prepare('INSERT OR IGNORE INTO terminal_videos VALUES(?,?)').run(v.key,v.bytes);
    this.db.prepare('INSERT INTO event_videos VALUES(?,?,?)').run(event,v.key,v.name);
  }}
  decorate(rows){if(!rows.length)return rows;const byId=new Map(rows.map(e=>[e.id,e]));
    for(const {event,...meta} of this.db.prepare('SELECT e.event,e.hash AS key,e.name,length(v.bytes) AS size FROM event_videos e JOIN terminal_videos v ON e.hash=v.hash WHERE e.event BETWEEN ? AND ?').all(rows[0].id,rows.at(-1).id)){const e=byId.get(event);if(e)e.videos=[{...meta,mime:'video/mp4'}];}return rows;}
  read(key,start){const meta=this.db.prepare('SELECT length(bytes) AS size FROM terminal_videos WHERE hash=?').get(key);if(!meta)return null;
    if(start===null)return meta;
    if(!/^(0|[1-9]\d{0,7})$/.test(start)||Number(start)>=meta.size)throw Object.assign(Error('无效的视频范围'),{status:416});
    const {chunk}=this.db.prepare('SELECT substr(bytes,?,?) AS chunk FROM terminal_videos WHERE hash=?').get(Number(start)+1,chunkSize,key);return {size:meta.size,data:Buffer.from(chunk).toString('base64')};
  }
}
