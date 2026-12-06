import {createHash} from 'node:crypto';
import {basename} from 'node:path';

export const imageLimit=4,byteLimit=4*1024*1024,totalLimit=10*1024*1024;
export const uploadImageLimit=12,uploadDocumentLimit=4,uploadTotalLimit=16*1024*1024,uploadBodyLimit=24*1024*1024;
const invalid=(message='图片格式无效，请使用 PNG、JPEG 或 WebP。',status=400)=>Object.assign(Error(message),{status});
const png=Buffer.from('89504e470d0a1a0a','hex');
function dimensions(b){
  if(b.length>=33&&b.subarray(0,8).equals(png)&&b.toString('ascii',12,16)==='IHDR')
    return ['image/png',b.readUInt32BE(16),b.readUInt32BE(20)];
  if(b.length>=30&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'){
    switch(b.toString('ascii',12,16)){
      case 'VP8X':return ['image/webp',1+b.readUIntLE(24,3),1+b.readUIntLE(27,3)];
      case 'VP8L':{const bits=b.readUInt32LE(21);if(b[20]===47)return ['image/webp',1+(bits&16383),1+((bits>>>14)&16383)];break;}
      case 'VP8 ':if(b[23]===157&&b[24]===1&&b[25]===42)return ['image/webp',b.readUInt16LE(26)&16383,b.readUInt16LE(28)&16383];
    }
  }
  if(b[0]===255&&b[1]===216){
    for(let i=2;i+8<b.length;){
      if(b[i++]!==255)break;while(b[i]===255)i++;
      const tag=b[i++];if(tag===217||tag===218)break;
      if(tag===1||tag>=208&&tag<=215)continue;
      if(i+7>b.length)break;const len=b.readUInt16BE(i);if(len<2||i+len>b.length)break;
      if(len>=8&&[192,193,194,195,197,198,199,201,202,203,205,206,207].includes(tag))return ['image/jpeg',b.readUInt16BE(i+5),b.readUInt16BE(i+3)];
      i+=len;
    }
  }
  throw invalid();
}
export function picture(bytes,name,mime){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>byteLimit)throw invalid('每张图片最大 4 MB。',413);
  const [type,width,height]=dimensions(bytes);
  if(mime&&type!==mime||!width||!height||width>16384||height>16384||width*height>40000000)throw invalid();
  const clean=basename(String(name||'预览图').replaceAll('\\','/')).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,96)||'预览图';
  return {key:createHash('sha256').update(bytes).digest('hex'),name:clean,mime:type,width,height,bytes};
}
export function decodePictures(input=[]){
  if(!Array.isArray(input)||input.length>uploadImageLimit)throw invalid('每条消息最多 12 张图片。');
  const keys=new Set(),images=[];let total=0;
  for(const entry of input){
    if(!entry||typeof entry.data!=='string'||!entry.data.length||entry.data.length>Math.ceil(byteLimit/3)*4)throw invalid('图片数据无效或超过 4 MB。',413);
    const bytes=Buffer.from(entry.data,'base64');if(bytes.toString('base64')!==entry.data)throw invalid();
    const item=picture(bytes,entry.name,entry.mime||entry.mimeType);
    if(keys.has(item.key))continue;keys.add(item.key);total+=item.bytes.length;
    if(total>uploadTotalLimit)throw invalid('这组图片超过 16 MB。',413);
    images.push(item);
  }
  return images;
}
export function imageBlock(image){return {type:'image',mimeType:image.mime,data:image.bytes.toString('base64')};}
export class RoomImages {
  constructor(db){
    this.db=db;
    db.exec(`CREATE TABLE IF NOT EXISTS terminal_images(hash TEXT PRIMARY KEY,mime TEXT NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,bytes BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS event_images(event INTEGER NOT NULL REFERENCES events(id),slot INTEGER NOT NULL,hash TEXT NOT NULL REFERENCES terminal_images(hash),name TEXT NOT NULL,PRIMARY KEY(event,slot));`);
  }
  attach(event,images){
    for(const [slot,i] of images.entries()){
      this.db.prepare('INSERT OR IGNORE INTO terminal_images VALUES(?,?,?,?,?)').run(i.key,i.mime,i.width,i.height,i.bytes);
      this.db.prepare('INSERT INTO event_images VALUES(?,?,?,?)').run(event,slot,i.key,i.name);
    }
  }
  keys(event){return this.db.prepare('SELECT hash FROM event_images WHERE event=? ORDER BY slot').all(event).map(i=>i.hash);}
  decorate(rows){
    if(!rows.length)return rows;
    const groups=new Map(rows.map(e=>[e.id,e]));
    const items=this.db.prepare('SELECT e.event,e.hash AS key,e.name,i.mime,i.width,i.height FROM event_images e JOIN terminal_images i ON i.hash=e.hash WHERE e.event BETWEEN ? AND ? ORDER BY e.event,e.slot').all(rows[0].id,rows.at(-1).id);
    for(const {event,...meta} of items){const row=groups.get(event);if(row)(row.images??=[]).push(meta);}
    return rows;
  }
  forEvent(event){return this.db.prepare('SELECT e.hash AS key,e.name,i.mime,i.bytes FROM event_images e JOIN terminal_images i ON i.hash=e.hash WHERE e.event=? ORDER BY e.slot').all(event).map(i=>({...i,bytes:Buffer.from(i.bytes)}));}
  get(key){
    if(!/^[a-f0-9]{64}$/.test(key))return null;
    const i=this.db.prepare('SELECT mime,bytes FROM terminal_images WHERE hash=?').get(key);
    return i?{mime:i.mime,data:Buffer.from(i.bytes).toString('base64')}:null;
  }
}
