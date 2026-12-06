import {spawn} from 'node:child_process';

const MiB=1024*1024;
const MAX_INPUT=8*MiB,MAX_TEXT=24000,MAX_OUTPUT=112*1024,MAX_JPEG=512*1024;
const MAX_PDF_PAGES=64,MAX_SCAN_PAGES=4,MAX_ACTIVE=2;
let active=0;
const fail=(code,message,status=422)=>Object.assign(Error(message),{code,status});

// 固定入口、无 shell，不把网页服务的令牌环境传给解析进程。
const limitProgram=String.raw`
import os, resource, sys
def lower(which, limit):
    current, ceiling = resource.getrlimit(which)
    if ceiling != resource.RLIM_INFINITY:
        limit = min(ceiling, limit)
    resource.setrlimit(which, (limit, limit))
lower(resource.RLIMIT_CPU, 8)
if sys.platform.startswith('linux'):
    lower(resource.RLIMIT_AS, 384*1024*1024)
try:
    os.execvp(sys.argv[1], sys.argv[1:])
except FileNotFoundError:
    sys.exit(127)
`;

const readWordProgram=String.raw`
import io, json, re, sys, zipfile
from xml.etree import ElementTree as ET

MAX_XML = 4 * 1024 * 1024
MAX_INPUT = 8 * 1024 * 1024
WORD = frozenset((
    'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'http://purl.oclc.org/ooxml/wordprocessingml/main'
))
try:
    blob = sys.stdin.buffer.read(MAX_INPUT + 1)
    if len(blob) > MAX_INPUT:
        raise ValueError()
    with zipfile.ZipFile(io.BytesIO(blob)) as doc:
        entries = doc.infolist()
        if len(entries) > 2048:
            raise ValueError()
        matches = [i for i in entries if i.filename == 'word/document.xml']
        if len(matches) != 1:
            raise ValueError()
        e = matches[0]
        if e.flag_bits & 1 or e.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) or not (0 < e.file_size <= MAX_XML):
            raise ValueError()
        # 只读 ZIP 中的一个条目，从不把压缩包解到文件系统。
        with doc.open(e) as stream:
            raw = stream.read(MAX_XML + 1)
        if len(raw) != e.file_size or len(raw) > MAX_XML:
            raise ValueError()
    encoding = 'utf-16' if raw[:2] in (b'\xff\xfe', b'\xfe\xff') else 'utf-8-sig'
    xml = raw.decode(encoding)
    # 明确拒绝 DTD 和实体声明；不加载外部关系、宏、样式、图片或模板。
    if '\x00' in xml or re.search(r'<!\s*(DOCTYPE|ENTITY)\b', xml, re.I):
        raise ValueError()
    root = ET.fromstring(xml)
    if root.tag not in {'{%s}document' % ns for ns in WORD}:
        raise ValueError()
    out, length, limit = [], 0, 24001
    def add(piece):
        global length
        if piece and length < limit:
            part = piece[:limit-length]
            length += len(part)
            out.append(part)
    tags = {('{%s}%s' % (ns,tag)):tag for ns in WORD for tag in ('t','p','tab','br','cr')}
    # 段落末尾放换行，保留行内换行和制表；不重复嵌套段落。
    frames = [(iter([root]), None)]
    while frames and length < limit:
        it, end = frames[-1]
        node = next(it, None)
        if node is None:
            if end == 'p':
                add('\n')
            frames.pop()
            continue
        tag = tags.get(node.tag)
        if tag == 't':
            add(node.text or '')
        elif tag == 'tab':
            add('\t')
        elif tag in ('br','cr'):
            add('\n')
        frames.append((iter(node), tag))
    text = ''.join(out)
    print(json.dumps({'text':text, 'truncated':length >= limit},ensure_ascii=False))
except (Exception, MemoryError):
    sys.exit(2)
`;

function collect(command,args,bytes,{max,deadline,allowPrefix=false}){
  return new Promise((resolve,reject)=>{
    const left=deadline-Date.now();
    if(left<=0){reject(fail('ERR_DOCUMENT_TIMEOUT','文档解析超时。'));return;}
    let child;
    try{
      child=spawn('python3',['-I','-B','-c',limitProgram,command,...args],{
        env:{PATH:process.env.PATH||'/usr/local/bin:/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8'},
        stdio:['pipe','pipe','ignore'],windowsHide:true
      });
    }catch(e){reject(e);return;}
    const chunks=[];let n=0,overflow=false,timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},left);
    child.on('error',e=>{clearTimeout(timer);reject(e);});
    child.stdin.on('error',()=>{});
    child.stdout.on('data',chunk=>{
      if(overflow||timedOut)return;
      const keep=Math.min(chunk.length,max-n);
      if(keep>0){chunks.push(chunk.subarray(0,keep));n+=keep;}
      if(keep<chunk.length){overflow=true;child.kill('SIGKILL');}
    });
    child.once('close',code=>{
      clearTimeout(timer);
      if(timedOut){reject(fail('ERR_DOCUMENT_TIMEOUT','文档解析超时。'));return;}
      if(code===127){reject(fail('ENOENT','未安装文档解析程序。',503));return;}
      if(overflow&&!allowPrefix){reject(fail('ERR_DOCUMENT_LIMIT','文档解析结果超过上限。'));return;}
      if(!overflow&&code!==0){reject(fail('ERR_DOCUMENT_FORMAT','无法读取这份文档。'));return;}
      resolve({bytes:Buffer.concat(chunks,n),overflow});
    });
    child.stdin.end(bytes);
  });
}
function excerpt(text,truncated=false){
  const value=text.replace(/[\x00-\x08\x0b\x0e-\x1f\x7f]/g,'').trim();
  const short=value.slice(0,MAX_TEXT).replace(/[\uD800-\uDBFF]$/u,'');
  return {text:short,truncated:truncated||value.length>MAX_TEXT};
}
async function pdf(bytes,deadline){
  const read=await collect('pdftotext',['-f','1','-l',String(MAX_PDF_PAGES+1),'-enc','UTF-8','-','-'],bytes,
    {max:MAX_OUTPUT,deadline,allowPrefix:true});
  const parts=read.bytes.toString('utf8').split('\f');
  const hasExtra=parts.length>MAX_PDF_PAGES+1;
  const out=excerpt(parts.slice(0,MAX_PDF_PAGES).join('\n\n'),read.overflow||hasExtra);
  if(out.text)return out;
  const count=Math.min(MAX_SCAN_PAGES,Math.max(1,parts.length-1));
  const pages=[];
  for(let n=1;n<=count;n++){
    try{
      const result=await collect('pdftoppm',['-f',String(n),'-l',String(n),'-scale-to','1280','-singlefile','-jpeg','-jpegopt','quality=78','-'],bytes,
        {max:MAX_JPEG,deadline});
      if(result.bytes.length>=32&&result.bytes[0]===0xff&&result.bytes[1]===0xd8)pages.push({page:n,bytes_base64:result.bytes.toString('base64')});
    }catch(e){if(!pages.length)throw e;break;}
  }
  return {text:'',pages,truncated:true};
}
async function docx(bytes,deadline){
  const output=await collect('python3',['-I','-B','-c',readWordProgram],bytes,
    {max:MAX_OUTPUT,deadline});
  const parsed=JSON.parse(output.bytes.toString('utf8'));
  return excerpt(parsed.text,!!parsed.truncated);
}

export async function decodeLocalDocument(kind,bytes){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_INPUT)throw fail('ERR_DOCUMENT_LIMIT','每份文档不得超过 8 MiB。',413);
  if(kind!=='pdf'&&kind!=='docx')throw fail('ERR_DOCUMENT_FORMAT','只支持 PDF 与 DOCX。',415);
  if(kind==='pdf'?!bytes.subarray(0,1024).includes('%PDF-'):(bytes.length<4||bytes.readUInt32LE(0)!==0x04034b50)){
    throw fail('ERR_DOCUMENT_FORMAT','文件扩展名与内容不符。');
  }
  if(active>=MAX_ACTIVE)throw fail('ERR_DOCUMENT_BUSY','文档读取正忙，请稍后再试。',503);
  active++;
  try{
    const deadline=Date.now()+15_000;
    return await (kind==='pdf'?pdf(bytes,deadline):docx(bytes,deadline));
  }finally{active--;}
}
