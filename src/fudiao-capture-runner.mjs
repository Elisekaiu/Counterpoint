import {open, realpath, mkdir, mkdtemp, rm, lstat, opendir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {basename, isAbsolute, join} from 'node:path';
import process from 'node:process';
import {captureTurn} from './fudiao-capture.mjs';
import {picture,decodePictures,byteLimit,totalLimit,imageLimit} from './terminal-media.mjs';
import {clip,clipLimit} from './terminal-videos.mjs';

const check=message=>Object.assign(Error(message),{code:'fudiao_media'});
const isImage=name=>/\.(?:png|jpe?g|webp)$/i.test(name);
const isVideo=name=>/\.mp4$/i.test(name);
const same=(a,b)=>a?.dev===b?.dev&&a?.ino===b?.ino;
const inside=(root,path)=>path.startsWith(root+'/');

async function boundedFile(path,limit) {
  const f=await open(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
  try {
    const s=await f.stat();
    if(!s.isFile()||s.nlink!==1||!s.size||s.size>limit)throw check('文件不是允许的普通文件或已超出上限');
    const b=Buffer.alloc(s.size);
    let n=0;
    while(n<b.length){
      const {bytesRead}=await f.read(b,n,b.length-n,n);
      if(!bytesRead)throw check('文件在交付时发生变化');
      n+=bytesRead;
    }
    if((await f.stat()).size!==s.size)throw check('文件在交付时发生变化');
    return b;
  } finally {await f.close();}
}

function outboxNote(box){
  return [
    '这一轮的交付目录：'+box+'（只向这个目录写需要交付的文件，勿放令牌、凭据或用户资料）。',
    '已有 PNG、JPEG 或 WebP 可直接放进去；最多 4 张，每张 4 MiB，总计 10 MiB。也可交付一段不超过 16 MiB 的 MP4。',
    '若启用了渲染器，在本轮交付目录放 capture.json 即可附上真实页面截图或交互录屏，无需等 PNG 出现在工作区。',
    '截图示例：{"root":"my-site","pages":["index.html",{"path":"index.html","theme":"dark","ready":"main"}],"width":390,"height":844,"scale":2}。',
    '录屏示例：{"root":"my-site","record":{"path":"index.html","steps":[{"wait":600},{"click":"button"},{"wait":900}]}}。录屏可选 wait、click、tap、drag、key，操作时间预算至多 75 秒。只处理工作区内的静态页面及本地资产，不加载外网资源。',
    '交接时在正文说明图片或录屏要核对什么。请使用虚构数据演示，先排除敏感界面。'
  ].join('\n');
}

export async function mediaSocketDir(value=process.env.FUDIAO_RENDER_SOCKET_DIR){
  if(!value)return null;
  if(!isAbsolute(value))throw check('渲染器套接字目录必须为绝对路径');
  const dir=await realpath(value);
  const meta=await lstat(dir);
  if(!meta.isDirectory()||meta.uid!==process.getuid?.()||(meta.mode&0o077)!==0)throw check('渲染器套接字目录应由当前用户持有且权限为 0700');
  if(Buffer.byteLength(dir+'/src-'+'0'.repeat(32)+'.sock')>=104)throw check('渲染器套接字目录过长，请选更短的本地路径');
  return dir;
}

// 在选用真实 Agent 时，包在该成员的 run(prompt,hooks) 之外。
// 不开启渲染器也可回传已有文件；不读取私人目录。
export function withFudiaoMedia(run,{workspace,socketDir,review=false}={}){
  if(typeof run!=='function'||typeof workspace!=='string')throw TypeError('需要成员工作目录和任务执行器');
  return async (prompt,hooks)=>{
    hooks.signal?.throwIfAborted();
    await mkdir(workspace,{recursive:true,mode:0o700});
    const root=await realpath(workspace);
    const box=await mkdtemp(join(root,'fudiao-outbox-'));
    const stat=await lstat(box);
    const intact=async()=>{
      const now=await lstat(box).catch(()=>null);
      return now?.isDirectory()&&same(stat,now)&&(await realpath(box).catch(()=>null))===box&&inside(root,box);
    };
    try {
      const result=await run(prompt+'\n\n'+outboxNote(box),hooks);
      hooks.signal?.throwIfAborted();
      if(!await intact())return result;
      const output=await captureTurn(box,root,{signal:hooks.signal,onActivity:hooks.activity,socketDir});
      hooks.signal?.throwIfAborted();
      const pictures=[],videos=[],notes=[],reviewPictures=[];
      const keys=new Set();
      let used=0,dropped=0;
      const takeImage=i=>{
        if(!i?.key||keys.has(i.key))return;
        if(pictures.length>=imageLimit||used+i.bytes.length>totalLimit){dropped++;return;}
        pictures.push(i);keys.add(i.key);used+=i.bytes.length;return true;
      };
      if(!await intact())return result;
      for(const i of (result?.pictures||[]).slice(0,imageLimit))takeImage(i);
      for(const raw of (output.pictures||[]).slice(0,imageLimit)){
        try{const image=decodePictures([raw])[0];if(takeImage(image))reviewPictures.push(image);}catch{dropped++;}
      }
      if(result?.videos?.[0])videos.push(result.videos[0]);
      else if(output.videos?.[0])videos.push(output.videos[0]);
      // 有限枚举，避免将海量无关目录条目装进内存。
      const entries=[];
      const entriesDir=await opendir(box);
      let scans=0;
      for await(const entry of entriesDir){
        if(++scans>128||entries.length>=16){notes.push('交付文件过多，仅读取有限数量。');break;}
        if(entry.isFile()&&(isImage(entry.name)||isVideo(entry.name)))entries.push(entry.name);
      }
      for(const name of entries.sort()){
        if(!await intact())break;
        const file=join(box,basename(name));
        if(isImage(name)&&pictures.length<imageLimit){
          try{takeImage(picture(await boundedFile(file,byteLimit),name));}catch{dropped++;}
        }else if(isVideo(name)&&!videos.length){
          try{videos.push(clip(await boundedFile(file,clipLimit),name));}catch{notes.push('跳过了无法读取的 MP4。');}
        }
      }
      hooks.signal?.throwIfAborted();
      if(review&&reviewPictures.length){
        hooks.activity?.('正在自查截图');
        try{
          const timer=AbortSignal.timeout(45_000);
          const signal=hooks.signal?AbortSignal.any([hooks.signal,timer]):timer;
          const check=await run('只用下面随本轮提交的真实截图，复核刚才的回报。不要修改文件、不要执行命令、不要调用工具、不要生成新附件。最多三句，说明看到了什么和哪一点还需核对。', {
            ...hooks,signal,pictures:reviewPictures,delta:()=>{},workbench:()=>{}
          });
          signal.throwIfAborted();
          const feedback=typeof check?.text==='string'?check.text.trim().slice(0,600):'';
          if(feedback)notes.push('截图自查：'+feedback);
        }catch {
          hooks.signal?.throwIfAborted();
          notes.push('截图自查未完成，已保留原回报与画面。');
        }
      }
      if(dropped)notes.push('部分图片未附上：请检查格式和附件上限。');
      const text=[result?.text||'',output.note,...notes].filter(Boolean).join('\n\n');
      return {...result,text,pictures,videos};
    } finally {
      if(await intact())await rm(box,{recursive:true,force:true});
    }
  };
}
