import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
const keys=['agy5h','agyWeekly','codexWeekly'];
const maxSize=8192;
export const quotaFile=path=>async()=>{
  const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const stat=await fd.stat();
    if(!stat.isFile()||stat.size>maxSize)throw Error('额度读数必须是本机的小型 JSON 文件。');
    const buf=Buffer.alloc(maxSize+1);
    const {bytesRead}=await fd.read(buf,0,buf.length,0);
    if(bytesRead>maxSize)throw Error('额度读数文件太大。');
    const value=JSON.parse(buf.subarray(0,bytesRead).toString('utf8')),result={};
    for(const k of keys){
      const x=value?.[k];
      if(!x||!Number.isFinite(x.remaining)||x.remaining<0||x.remaining>100||!Number.isFinite(Date.parse(x.at)))continue;
      if(x.resetAt!=null&&!Number.isFinite(Date.parse(x.resetAt)))continue;
      result[k]={remaining:x.remaining,at:x.at,resetAt:x.resetAt??null};
    }
    return result;
  }finally{await fd.close();}
};
