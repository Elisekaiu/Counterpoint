import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import {resolve,join,isAbsolute} from 'node:path';
import {AcpClient} from './acp-client.mjs';
import {decodePictures,imageBlock} from './terminal-media.mjs';

const error=(code,message)=>Object.assign(Error(message),{code});
const DEFAULT='这是独立工程工作区。只处理 Terminal 中的任务；先读工程文件，不尝试访问私人会话或账号资料。未获授权不要部署、发送外部消息或修改工作区外的文件。给出简洁的结果与验证。';
const parseRecord=x=>x&&typeof x==='object'&&!Array.isArray(x);
export async function loadAgyProfile({data,env=process.env}){
  if(process.platform==='win32')throw Error('此 ACP 参考接入仅面向 macOS/Linux；Windows 可继续使用纯 Demo。');
  const path=env.TERMINAL_AGY_PROFILE?resolve(env.TERMINAL_AGY_PROFILE):null;
  const p=path?JSON.parse(await readFile(path,'utf8')):{};
  if(!parseRecord(p)||Object.keys(p).some(k=>!['model','effort','instructions','mcpServers'].includes(k)))throw Error('AGY profile 字段不支持。');
  for(const key of ['model','effort','instructions'])if(p[key]!==undefined&&(typeof p[key]!=='string'||p[key].length>(key==='instructions'?10000:140)))throw Error('AGY profile 字段格式错误：'+key);
  const mcpServers=p.mcpServers??[];
  // Keep the example local and explicit. The trusted operator chooses each executable.
  if(!Array.isArray(mcpServers)||mcpServers.length>8||mcpServers.some(x=>!parseRecord(x)||Object.keys(x).length!==3||
    typeof x.name!=='string'||!/^[a-zA-Z0-9_-]{1,48}$/.test(x.name)||typeof x.command!=='string'||!isAbsolute(x.command)||
    !Array.isArray(x.args)||x.args.length>12||x.args.some(a=>typeof a!=='string'||a.length>1024))||
    new Set(mcpServers.map(x=>x.name)).size!==mcpServers.length)throw Error('MCP 仅支持显式本地 stdio：name、可执行文件绝对路径 command、args。');
  const workspace=resolve(data,'agy-workspace'),home=resolve(env.TERMINAL_AGY_HOME||join(data,'agy-home'));
  if(home===homedir())throw Error('请给 Terminal 的 AGY 使用专用 HOME，不要直接复用私人 HOME。');
  await mkdir(home,{recursive:true,mode:0o700});await mkdir(workspace,{recursive:true,mode:0o700});
  const cleanHome=await realpath(home),cwd=await realpath(workspace);
  if(cleanHome===await realpath(homedir())||cleanHome===cwd)throw Error('AGY HOME 必须与个人 HOME 和工作区分开。');
  const childEnv={HOME:cleanHome,PATH:env.PATH||'/usr/bin:/bin',LANG:env.LANG||'C.UTF-8'};
  if(env.USER)childEnv.USER=env.USER;
  const args={model:p.model||'',effort:p.effort||'auto',instructions:p.instructions||DEFAULT,
    mcpServers:mcpServers.map(x=>({...x,env:[]})),cwd,home:cleanHome};
  return {...args,binary:env.TERMINAL_AGY_BIN||'agy',env:childEnv,fingerprint:createHash('sha256').update(JSON.stringify(args)).digest('hex').slice(0,24)};
}
export function createAgyReference({profile,getSession,rememberSession,makeClient=options=>new AcpClient(options)}){
  let client,opening;
  async function ready(){
    if(client?.running)return client;
    if(opening)return opening;
    const next=makeClient({binary:profile.binary,env:profile.env});
    client=next;
    // An interactive approvals UI is not part of this reference connector.
    next.on('permission',request=>request.respond(null));
    opening=(async()=>{
      try{
        await next.start({cwd:profile.cwd,sessionId:getSession(),mcpServers:profile.mcpServers,sandbox:true,includeDefaultCustomizations:false});
        rememberSession(next.sessionId);return next;
      }catch(e){await next.close();if(client===next)client=null;throw e;}
      finally{opening=null;}
    })();
    return opening;
  }
  return {
    async run(prompt,hooks){
      const {signal}=hooks;
      signal.throwIfAborted();
      const active=await ready();
      signal.throwIfAborted();
      const saw=update=>{
        if(!['tool_call','tool_call_update'].includes(update.sessionUpdate))return;
        // Expose a scrubbed workbench label, not arbitrary raw tool input or output.
        hooks.workbench?.({id:update.toolCallId,kind:'tool',name:update.title,status:update.status});
      };
      const result=await active.prompt(profile.instructions+'\n\n'+prompt,{signal,model:profile.model,effort:profile.effort,
        images:hooks.pictures.map(imageBlock),onDelta:hooks.delta,onActivity:saw,onStarted:({sessionId})=>hooks.started(sessionId,randomUUID())});
      signal.throwIfAborted();
      if(result.stopReason!=='end_turn')throw error('agy_incomplete_turn','AGY 这轮未正常结束。');
      return {text:result.text,pictures:decodePictures((result.images||[]).map((image,i)=>({mime:image.mimeType,data:image.data,name:'AGY-'+(i+1)})))};
    },
    close(){return client?.close();}
  };
}
