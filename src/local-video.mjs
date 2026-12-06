import {once} from 'node:events';
import {clipLimit} from './terminal-videos.mjs';
export async function serveLocalVideo(req,res,read){
  const meta=read(null);
  if(!meta||!Number.isSafeInteger(meta.size)||meta.size<1||meta.size>clipLimit)return false;
  const size=meta.size;let start=0,end=size-1;
  const raw=req.headers.range;
  if(raw){
    const m=/^bytes=(\d{0,9})-(\d{0,9})$/.exec(raw);
    if(m&&(m[1]||m[2])){
      start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
      if(m[1]&&m[2])end=Math.min(end,Number(m[2]));
    }
    if(!m||(!m[1]&&!m[2])||start>end||start>=size){res.writeHead(416,{'content-range':'bytes */'+size});res.end();return true;}
  }
  res.writeHead(raw?206:200,{'content-type':'video/mp4','cache-control':'private, no-store','accept-ranges':'bytes','content-length':end-start+1,
    'x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin',...(raw?{'content-range':'bytes '+start+'-'+end+'/'+size}:{})});
  if(req.method==='HEAD'){res.end();return true;}
  const abort=new AbortController(),close=()=>abort.abort();
  res.once('close',close);
  try{
    while(start<=end&&!abort.signal.aborted){
      const p=read(String(start)),b=Buffer.from(p?.data||'','base64').subarray(0,end-start+1);
      if(!b.length)throw Error('视频数据未完整保存。');
      start+=b.length;
      if(!res.write(b))await once(res,'drain',{signal:abort.signal});
    }
    if(!res.destroyed)res.end();
  }catch{if(!res.destroyed)res.destroy();}
  finally{res.off('close',close);}
  return true;
}
