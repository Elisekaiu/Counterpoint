import {createHash,timingSafeEqual} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest();
export function localAccess(token=''){
  if(token!==''&&(typeof token!=='string'||token.length<24||token.length>160||!/^[A-Za-z0-9._~-]+$/.test(token)))
    throw Error('FUDIAO_ACCESS_TOKEN 需为 24–160 个 URL 安全字符。默认留空。');
  const expected=token?hash('fudiao:'+token):null;
  return header=>{
    if(!expected)return true;
    const supplied=/^Basic ([A-Za-z0-9+/=]{1,260})$/i.exec(String(header||''))?.[1];
    return !!supplied&&timingSafeEqual(expected,hash(Buffer.from(supplied,'base64')));
  };
}
