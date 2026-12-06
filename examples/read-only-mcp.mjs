import {createInterface} from 'node:readline';
const rl=createInterface({input:process.stdin,terminal:false});
const send=data=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n');
const tool={name:'demo_status',description:'返回一句固定的只读状态，不读文件，也不访问网络。',
  inputSchema:{type:'object',properties:{},additionalProperties:false}};
for await(const line of rl){
  let message;try{message=JSON.parse(line)}catch{continue;}
  if(!Object.hasOwn(message,'id'))continue;
  const {id,method,params}=message;
  const result=(value)=>send({id,result:value});
  const error=(code,msg)=>send({id,error:{code,message:msg}});
  if(method==='initialize')result({protocolVersion:params?.protocolVersion||'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'terminal-read-only-example',version:'1.0.0'}});
  else if(method==='ping')result({});
  else if(method==='tools/list')result({tools:[tool]});
  else if(method==='tools/call'&&params?.name==='demo_status')result({content:[{type:'text',text:'Terminal 的只读示例已就绪。'}]});
  else error(-32601,'没有这个方法或工具');
}
