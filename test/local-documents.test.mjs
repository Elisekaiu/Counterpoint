import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {decodeLocalDocument} from '../src/local-document-decoder.mjs';
import {decodeDocuments} from '../src/terminal-documents.mjs';

const command=(name,args)=>spawnSync(name,args,{stdio:'ignore'}).status===0;
const havePython=command('python3',['--version']);
const havePoppler=havePython&&command('pdftotext',['-v'])&&command('pdftoppm',['-v']);
const wordNS='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const document=body=>`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${wordNS}"><w:body>${body}</w:body></w:document>`;
function zip(xml){
 const code="import io,sys,zipfile; b=io.BytesIO(); z=zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED); z.writestr('word/document.xml',sys.stdin.buffer.read()); z.close();sys.stdout.buffer.write(b.getvalue())";
 const r=spawnSync('python3',['-I','-B','-c',code],{input:Buffer.from(xml),maxBuffer:16*1024*1024});
 assert.equal(r.status,0);return r.stdout;
}
function pdf(count=1,draw=true){
 const refs=Array.from({length:count},(_,i)=>5+i*2+' 0 R').join(' ');
 const objs=['','<< /Type /Catalog /Pages 2 0 R >>',`<< /Type /Pages /Count ${count} /Kids [${refs}] >>`,
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< >>'];
 for(let i=0;i<count;i++){
  const text=draw?`BT /F1 22 Tf 30 80 Td (Fudiao page ${i+1}) Tj ET\n`:'0.2 0.4 0.7 rg 1 1 100 100 re f\n';
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 240] /Resources << /Font << /F1 3 0 R >> >> /Contents ${6+i*2} 0 R >>`);
  objs.push(`<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}endstream`);
 }
 let body='%PDF-1.4\n';
 const offsets=[0];
 for(let i=1;i<objs.length;i++){offsets.push(Buffer.byteLength(body));body+=`${i} 0 obj\n${objs[i]}\nendobj\n`;}
 const start=Buffer.byteLength(body);
 body+=`xref\n0 ${objs.length}\n0000000000 65535 f \n`;
 for(const off of offsets.slice(1))body+=String(off).padStart(10,'0')+' 00000 n \n';
 body+=`trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
 return Buffer.from(body);
}

test('DOCX 可读中文、段落和行内换行，保留原件', {skip:!havePython},async()=>{
 const original=zip(document('<w:p><w:r><w:t>复调协作</w:t><w:tab/><w:t>清单</w:t><w:br/><w:t>第一条</w:t></w:r></w:p><w:p><w:r><w:t>第二段</w:t></w:r></w:p>'));
 const extracted=await decodeLocalDocument('docx',original);
 assert.deepEqual(extracted,{text:'复调协作\t清单\n第一条\n第二段',truncated:false});
 const [uploaded]=await decodeDocuments([{name:'试用.docx',data:original.toString('base64')}],[],decodeLocalDocument);
 assert.equal(uploaded.text,extracted.text);
 assert.deepEqual(uploaded.bytes,original);
});

test('拒绝超大解压正文和声明了 DTD 的 DOCX',{skip:!havePython},async()=>{
 const oversize=zip(document('<w:p><w:r><w:t>'+('x'.repeat(4*1024*1024))+'</w:t></w:r></w:p>'));
 const withDTD=zip(document('<w:p/>').replace('?><w:document','?><!DOCTYPE doc><w:document'));
 await assert.rejects(decodeLocalDocument('docx',oversize),{code:'ERR_DOCUMENT_FORMAT'});
 await assert.rejects(decodeLocalDocument('docx',withDTD),{code:'ERR_DOCUMENT_FORMAT'});
 const long=zip(document('<w:p><w:r><w:t>'+'你好'.repeat(16000)+'</w:t></w:r></w:p>'));
 const extracted=await decodeLocalDocument('docx',long);
 assert.equal(extracted.text.length,24000);assert.equal(extracted.truncated,true);
});

test('抽取文本型 PDF，最多保留 64 页的文字',{skip:!havePoppler},async()=>{
 const simple=await decodeLocalDocument('pdf',pdf(2));
 assert.match(simple.text,/Fudiao page 1/);assert.match(simple.text,/Fudiao page 2/);
 assert.equal(simple.truncated,false);
 const bounded=await decodeLocalDocument('pdf',pdf(65));
 assert.match(bounded.text,/Fudiao page 64/);assert.doesNotMatch(bounded.text,/Fudiao page 65/);
 assert.equal(bounded.truncated,true);
});

test('无文字层的页面回传至多四张受限 JPEG，不做 OCR',{skip:!havePoppler},async()=>{
 const file=pdf(5,false);
 const parsed=await decodeLocalDocument('pdf',file);
 assert.equal(parsed.text,'');assert.equal(parsed.truncated,true);
 assert.deepEqual(parsed.pages.map(x=>x.page),[1,2,3,4]);
 const [uploaded]=await decodeDocuments([{name:'图形页.pdf',data:file.toString('base64')}],[],decodeLocalDocument);
 assert.equal(uploaded.pages.length,4);
 for(const p of uploaded.pages)assert(Buffer.from(p.data,'base64').length<512*1024);
});
