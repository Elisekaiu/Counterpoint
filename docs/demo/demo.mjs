const stages=[
  {room:'你与熟悉的搭档',note:'一段给熟悉搭档的消息',chapter:0,ms:4400,messages:[
    ['你','you','把手机上那排卡片松一点，底下的视频和按钮位置先别动。深色也帮我看一眼。'],
    ['熟悉的搭档','relay','我知道你说的是哪一版。把原来的边距带上，请一位改，再找另一位看实图。']
  ]},
  {room:'复调 · 工作群',note:'主 Agent 将想法交成一份小工单',chapter:1,ms:5000,messages:[
    ['熟悉的搭档 · 主 Agent','relay','@Codex 小屏卡片间距从 8 调到 14，视频和按钮保持原样。\n@Antigravity 等样图出来后，检查浅色、深色两版有没有挤到。'],
    ['Codex','codex','收到，我只改卡片间距。'],
    ['Antigravity','agy','我先准备一下 390px 的复核。']
  ]},
  {room:'复调 · 工作群',note:'Codex 正在干活',chapter:2,ms:5900,messages:[
    ['Codex','codex','定位到窄屏卡片间距了。改动会限制在这个组件。']
  ],bench:{agent:'Codex',text:'• 读取卡片布局\n$ git diff -- cards.css\n  --card-gap: 8px → 14px\n$ npm run preview:sample\n  正在生成浅色和深色预览…'}},
  {room:'复调 · 工作群',note:'Antigravity 拿实际预览来复核',chapter:2,ms:5900,messages:[
    ['Codex','codex','改完了。我看过一遍截图，这两张给你复核。'],
    ['Antigravity','agy','收到实图。我对一下卡片有没有挡住原来的操作。']
  ],media:['light','dark'],bench:{agent:'Antigravity',text:'• 打开浅色和深色预览\n• 检查 390px 卡片间距\n• 对照视频和按钮位置\n• 录一小段滚动供回看…'}},
  {room:'复调 · 工作群',note:'交付 · 一份回报，两层说法',chapter:4,ms:10000,messages:[
    ['Antigravity · 正式回报','agy','小屏卡片现在松一点了。浅色、深色都看过，视频和按钮的位置没变。']
  ],handoff:'变更：卡片间距 8 → 14px。\n验证：390px 下核对浅色和深色；向下滚动时视频与按钮无位移。\n留给下一位：桌面版间距保持原值，是否一起调整可以再决定。',media:['light','dark','clip']},
  {room:'你与熟悉的搭档',note:'回到熟悉的会话',chapter:4,ms:0,messages:[
    ['熟悉的搭档','relay','好啦，手机上那排卡片已经松开了，底下的操作没动。两张日夜图和一小段滚动录屏都在回报里。桌面版我先给你留原样。'],
    ['你','you','就这样，舒服多了。']
  ]}
];
const items={
  light:{path:'assets/light.svg',label:'浅色截图',type:'image'},
  dark:{path:'assets/dark.svg',label:'深色截图',type:'image'},
  clip:{path:'assets/scroll.mp4',poster:'assets/clip.svg',label:'滚动录屏',type:'video'}
};
const q=id=>document.getElementById(id);
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const scene=q('scene'),scroller=q('scroller'),track=q('track'),modal=q('media'),mediaBody=q('media-body');
const chapterButtons=[...q('chapters').querySelectorAll('[data-jump]')];
let index=0,playing=!reduced,timer=0,benchOpen=true,mediaTrigger=null,remaining=stages[0].ms,scheduledAt=0;
for(const _ of stages)track.append(document.createElement('span'));
function element(tag,cls,value){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(value!==undefined)node.textContent=value;
  return node;
}
function stopClock(){
  if(timer){clearTimeout(timer);remaining=Math.max(100,remaining-(performance.now()-scheduledAt));timer=0;}
}
function schedule(){
  if(!playing||!stages[index].ms||document.hidden||modal.open)return;
  scheduledAt=performance.now();
  timer=setTimeout(()=>{timer=0;go(index+1);},remaining);
}
function labels(){
  q('play').textContent=index===stages.length-1?'再播一次':playing?'暂停演示':'继续播放';
  q('next').hidden=index===stages.length-1;
  q('restart').hidden=index===stages.length-1;
  q('count').textContent=String(index+1).padStart(2,'0')+' / '+String(stages.length).padStart(2,'0');
  [...track.children].forEach((node,n)=>node.classList.toggle('on',n<=index));
  chapterButtons.forEach(btn=>{if(Number(btn.dataset.jump)===stages[index].chapter)btn.setAttribute('aria-current','step');else btn.removeAttribute('aria-current');});
}
function pause(){stopClock();playing=false;labels();}
function openMedia(key,trigger){
  pause();mediaTrigger=trigger;
  const item=items[key];q('media-title').textContent=item.label;
  if(item.type==='video'){
    const video=element('video');
    video.controls=true;video.playsInline=true;video.preload='metadata';video.poster=item.poster;video.src=item.path;
    mediaBody.replaceChildren(video);modal.showModal();void video.play().catch(()=>{});
  }else{
    const img=element('img');img.alt='演示素材：'+item.label;img.src=item.path;
    mediaBody.replaceChildren(img);modal.showModal();
  }
}
function mediaStrip(keys){
  const group=element('div','media-strip');
  group.setAttribute('aria-label','交付附件');
  for(const key of keys){
    const item=items[key],btn=element('button',key==='clip'?'clip':'');
    btn.type='button';btn.setAttribute('aria-label',key==='clip'?'播放示例滚动录屏':'查看'+item.label);
    const img=element('img');img.alt='';img.src=item.poster||item.path;
    btn.append(img,element('span','',item.label));
    btn.addEventListener('click',()=>openMedia(key,btn));group.append(btn);
  }
  return group;
}
function render(){
  const stage=stages[index];
  q('room').textContent=stage.room;q('room-note').textContent=stage.note;
  const fragment=document.createDocumentFragment();
  for(const [sender,who,body] of stage.messages){
    const block=element('article','message '+who);
    block.append(element('div','author',sender),element('div','bubble',body));
    fragment.append(block);
  }
  if(stage.bench){
    const d=element('details','workbench');d.open=benchOpen;
    const title=element('summary','',stage.bench.agent+' · 工作台');
    title.append(element('span','','工作中'));
    title.addEventListener('click',()=>{benchOpen=!d.open;pause();});
    d.append(title,element('pre','',stage.bench.text));fragment.append(d);
  }
  if(stage.handoff){
    const details=element('details','handoff'),summary=element('summary','','交接详情 · 给下一位搭档');
    summary.addEventListener('click',pause);
    details.append(summary,element('p','',stage.handoff));fragment.append(details);
  }
  if(stage.media)fragment.append(mediaStrip(stage.media));
  if(index===2||index===3)fragment.append(element('p','kicker','点工作台可以收起或展开。'));
  scene.replaceChildren(fragment);scroller.scrollTop=0;labels();
}
function go(next){stopClock();index=Math.max(0,Math.min(next,stages.length-1));remaining=stages[index].ms;if(!remaining)playing=false;render();schedule();}
q('play').addEventListener('click',()=>{
  if(index===stages.length-1){playing=true;benchOpen=true;go(0);}
  else if(playing)pause();
  else {playing=true;labels();schedule();}
});
q('restart').addEventListener('click',()=>{playing=true;benchOpen=true;go(0);});
q('next').addEventListener('click',()=>{pause();go(index+1);});
for(const btn of chapterButtons)btn.addEventListener('click',()=>{pause();go(Number(btn.dataset.jump));});
q('close-media').addEventListener('click',()=>modal.close());
modal.addEventListener('click',e=>{if(e.target===modal)modal.close();});
modal.addEventListener('close',()=>{if(modal.open)return;mediaBody.replaceChildren();mediaTrigger?.focus({preventScroll:true});mediaTrigger=null;});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopClock();else schedule();});
render();schedule();
