// 群记录只存一份正文。UTF-16 切分位置留给客户端使用。
export const terminalReportFormat='写工单或交付时，先用一两句日常中文告诉用户要做什么或做到了哪一步、是否有阻碍或需要决定。另起一行写「## 交接详情」，下一段给接手的人留必要的改动、依据、验证和待办。两段放在同一条消息里。简短对话、没有额外交接内容时直接说话即可。';
const heading=/^ {0,3}#{1,4}[ \t]+(?:交接详情|技术交接|handoff(?: details)?)[ \t]*[:：]?[ \t]*(?:#+[ \t]*)?$/i;
const fence=/^ {0,3}(`{3,}|~{3,})(.*)$/;

function divider(text) {
  let open='', offset=0;
  for(const line of text.split('\n')){
    const clean=line.replace(/\r$/,''), mark=fence.exec(clean);
    if(mark){
      if(!open)open=mark[1];
      else if(mark[1][0]===open[0]&&mark[1].length>=open.length&&!mark[2].trim())open='';
    }else if(!open&&heading.test(clean)){
      return {end:offset,detail:Math.min(text.length,offset+line.length+1)};
    }
    offset+=line.length+1;
  }
  return null;
}

export function addressText(text){
  return text.slice(0,divider(text)?.end??text.length);
}

function excerpt(text,start=0){
  const body=text.slice(start);
  // Prefer a complete paragraph or sentence. Lists and code stay intact in the full record.
  if(fence.test(body.trimStart().split('\n',1)[0].trimEnd()))return {start,end:start,detail:start};
  const head=body.slice(0,235);
  const boundary=/\r?\n[ \t]*\r?\n|\r?\n(?= *(?:[-*] |\d+[.)、] |#{1,6} |\x60{3}|~{3}))/g;
  for(const m of head.matchAll(boundary)){
    if(m.index>=12)return {start,end:start+m.index,detail:start+m.index};
  }
  const sentence=/[。！？!?](?:[”’」』）)]*)|\.(?=\s)/g;
  for(const m of head.matchAll(sentence)){
    if(m.index>=12){
      const end=start+m.index+m[0].length;return {start,end,detail:end};
    }
  }
  // An unstructured legacy log has no authored summary. Preview its first readable line
  // and keep the entire original in the disclosure, including markdown fences and lists.
  const line=head.split(/\r?\n/,1)[0].trimEnd();
  let length=Math.min(line.length,118);
  if(length&&/[\uD800-\uDBFF]/.test(body[length-1]))length--;
  return {start,end:start+length,detail:start,excerpt:length>0};
}

export function reportLayout(author,text) {
  if(!['coordinator','work','agy'].includes(author)||!text)return null;
  const cut=divider(text);
  if(cut){
    if(text.slice(0,cut.end).trim())return {start:0,...cut};
    const leading=cut.detail+(text.slice(cut.detail).match(/^\s*/)?.[0].length||0);
    if(text.length-leading<=235)return {start:leading,end:text.length,detail:text.length};
    return excerpt(text,leading);
  }
  if(text.length<420)return null;
  return excerpt(text);
}

export function reportReferences(text){
  return [...new Set([...text.matchAll(/(?:交接(?:详情|资料)?|工单|报告|消息|handoff|report|ticket|message)\s*[#＃]\s*([1-9]\d{0,14})(?!\d)/gi)].map(m=>Number(m[1])))].slice(0,6);
}

// 主回报默认露出；技术交接可由调用方默认折叠。不返回任何界面代码。
export function splitReport(author,text) {
  if(typeof text!=='string')return {summary:'',handoff:'',excerpt:false};
  const layout=reportLayout(author,text);
  if(!layout)return {summary:text.trim(),handoff:'',excerpt:false};
  return {summary:text.slice(layout.start,layout.end).trim(),
    handoff:text.slice(layout.detail).trim(),excerpt:!!layout.excerpt};
}
