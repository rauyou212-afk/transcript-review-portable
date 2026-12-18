const $=id=>document.getElementById(id);
const ui=(selector,parent=document)=>Array.from(parent.querySelectorAll(selector));
const D=Desk, audio=$('player'),dialog=$('modal'),body=$('modalBody');
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>'<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>';
const key=location.hash.slice(1);
const native=location.protocol==='http:'&&location.hostname==='127.0.0.1'&&/^[\w-]{40,50}$/.test(key);

const span=r=>D.time(r.start)+' – '+D.time(r.end);
const tag=(s,kind='')=>'<span class="tag '+kind+'">'+h(s)+'</span>';
const fmt=D.time, delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let p=null,analysis=null,mediaFile=null,mediaUrl='',peaks=[],dirty=false,busy=false,editing=-1;
let draftView=false,filter='全部',shown=[],undo=[],lastTyped='',lastTime=0,toastTimer=null;
let limit=null,timer=null;
let startPoint=0,endPoint=0,caret=null,connected=false;
function toast(message,error=false){
  const t=$('toast');
  clearTimeout(toastTimer);t.className=error?'error':'';t.textContent=message;t.hidden=false;
  toastTimer=setTimeout(()=>t.hidden=true,error?7400:3500);
}
function error(e){
  const text=e instanceof SyntaxError?'读不出 JSON，请确认文件内容和格式。':e.message||String(e);
  if(dialog.open){
    let box=$('modalError');
    if(!box){box=document.createElement('div');box.className='banner';box.id='modalError';body.prepend(box)}
    box.textContent=text;box.scrollIntoView({block:'nearest'});
  }else toast(text,true);
}
function wrap(fn){return (...args)=>{try{Promise.resolve(fn(...args)).catch(error)}catch(e){error(e)}}}
const on=(id,fn,ev='click')=>$(id).addEventListener(ev,wrap(fn));
function privateFields(root){
  for(const el of ui('input:not([type=file]),textarea',root)){
    el.autocomplete='off';
    el.setAttribute('autocorrect','off');
    el.spellcheck=false;
  }
}
privateFields(document);
function modal(title,html){
  finishPreview();
  dialog.classList.toggle('large',title==='批量确认说话人'||title==='自定义快捷键');
  $('modalTitle').textContent=title;body.innerHTML=html;
  privateFields(body);
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
}
let sampleTime=null;
function previewClip(range){
  if(sampleTime===null)sampleTime=audio.currentTime;
  return playPart(range);
}
function finishPreview(){
  if(sampleTime!==null){pause();seek(sampleTime);sampleTime=null}
}
function dismiss(){finishPreview();dialog.close()}
dialog.addEventListener('cancel',finishPreview);
on('close',dismiss);
dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return;
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss();
});
function tell(s=''){
  $('notice').textContent=s;$('notice').hidden=!s;
}
function lock(message=''){
  busy=!!message;$('busy').hidden=!busy;$('jobInfo').textContent=message;$('jobState').textContent='';
  $('cancel').hidden=true;
  document.querySelector('main').inert=busy;document.querySelector('.top').inert=busy;
  if(busy)pause();
}
function changed(v=true){
  dirty=v;$('dirty').textContent=!p?'':dirty?'有未保存的更改':'';
}
let redo=[],returnMark=null;
function snapshot(){
  const {people,expected,terms,quick,anchors,rows,groups,selected}=p;
  return JSON.stringify({people,expected,terms,quick:quick||[],anchors,rows,groups,selected});
}
function historyButtons(){
  $('undo').disabled=!undo.length;$('redo').disabled=!redo.length;
}
function remember(group=''){
  const stamp=Date.now();
  if(!group||group!==lastTyped||stamp-lastTime>1500){
    undo.push(snapshot());
    while(undo.length>35||undo.length>1&&undo.reduce((n,x)=>n+x.length,0)>6000000)undo.shift();
  }
  lastTyped=group;lastTime=stamp;
  redo=[];historyButtons();changed();
}
function clearUndo(){undo=[];redo=[];lastTyped='';historyButtons()}
function travel(from,to,msg){
  if(!from.length)return;
  to.push(snapshot());
  const prev=JSON.parse(from.pop());
  if(JSON.stringify(prev.anchors)!==JSON.stringify(p.anchors))resetMark();
  Object.assign(p,prev);lastTyped='';changed();
  historyButtons();showAllRows();
  render(true);toast(msg);
}
on('undo',()=>travel(undo,redo,'已撤销上一步'));
on('redo',()=>travel(redo,undo,'已重做'));
function safeLeave(){
  return !dirty||confirm('当前工程有未保存的更改。继续会放弃这些更改。确定继续吗？');
}
window.addEventListener('beforeunload',e=>{
  if(dirty||busy){e.preventDefault();e.returnValue=''}
});
function serviceUI(){
  ui('[data-service]').forEach(el=>el.hidden=!connected);
  $('quit').hidden=!connected;
  $('localBadge').textContent=connected?'便携版':'离线编辑';
  $('homeNotice').textContent=connected?'编辑和保存都在本机。要自动转写或辅助校对，请先在右上角配置模型。':'无需联网，可直接回听和校对。要用本机模型或自选接口，请点右上角「模型接入」查看步骤。';
  $('health').textContent=connected?'按需连接模型':'离线编辑';
}
serviceUI();
let playVersion=0;
function pause(){playVersion++;audio.pause();limit=null;clearInterval(timer);timer=null}
function seek(t){if(p&&Number.isFinite(t))audio.currentTime=Math.max(0,Math.min(p.media.duration,t));tick()}
async function toggle(){
  if(!p)return;
  if(!audio.paused){pause();return}
  if(audio.ended||audio.currentTime>=p.media.duration-.01)seek(0);
  limit=null;await startAudio();
}
async function startAudio(){
  const version=++playVersion;
  try{await audio.play()}
  catch(e){
    if(version!==playVersion)return;
    pause();throw Error('暂时无法播放，请重新选取原录音或检查音频格式。');
  }
  if(version===playVersion&&limit){
    clearInterval(timer);timer=setInterval(tick,23);
  }
}
async function playPart(r){
  if(!p)return;
  const v=D.interval(r.start,r.end,p.media.duration);
  pause();seek(v.start);limit=v;
  await startAudio();
}
function tick(){
  if(!p)return;
  let t=audio.currentTime||0;
  if(limit && t>=limit.end-.008){
    if($('loop').checked){
      audio.currentTime=limit.start;t=limit.start;
      if(audio.paused)startAudio().catch(error);
    }else{const target=limit.end;pause();audio.currentTime=target;t=target}
  }
  $('now').textContent=fmt(t);
  $('seek').value=t;
  $('cursor').style.left=(100*t/p.media.duration)+'%';
}
audio.addEventListener('timeupdate',tick);
audio.addEventListener('play',()=>{$('play').innerHTML=icon('pause');$('play').setAttribute('aria-label','暂停')});
audio.addEventListener('pause',()=>{$('play').innerHTML=icon('play');$('play').setAttribute('aria-label','播放')});
audio.addEventListener('ended',()=>{if(limit&&$('loop').checked){seek(limit.start);startAudio().catch(error)}else pause()});
function draw(){
  if(!p)return;
  const cvs=$('wave'),w=cvs.clientWidth,hh=cvs.clientHeight;if(!w)return;
  const scale=Math.min(2,devicePixelRatio||1);cvs.width=w*scale;cvs.height=hh*scale;
  const c=cvs.getContext('2d');c.scale(scale,scale);c.fillStyle='#76aea1';
  if(peaks.length){
    for(let i=0;i<w;i+=3){
      const n=Math.max(1,Math.floor(peaks.length*3/w)),j=Math.floor(i*peaks.length/w);
      const a=Math.max(.045,...peaks.slice(j,j+n));
      c.fillRect(i,(1-a)*hh/2,1.8,Math.max(1,a*hh));
    }
  }else{
    c.fillRect(0,hh/2,w,1);
    for(let x=0;x<w;x+=9){const len=x%45===0?24:10;c.fillRect(x,(hh-len)/2,1.5,len)}
  }
  for(const a of p.anchors){
    const x=a.start/p.media.duration*w;
    c.fillStyle='#f8ce77';c.fillRect(x,0,Math.max(2,(a.end-a.start)/p.media.duration*w),4);
  }
}
new ResizeObserver(draw).observe($('wave'));
function selectRange(r,move=false) {
  const v=D.interval(r.start,r.end,p.media.duration);
  startPoint=v.start;endPoint=v.end;
  $('start').value=fmt(v.start);$('end').value=fmt(v.end);
  $('rangeInfo').textContent=(v.end-v.start).toFixed(2)+' 秒';
  $('view').style.left=(100*v.start/p.media.duration)+'%';
  $('view').style.width=(100*(v.end-v.start)/p.media.duration)+'%';
  if(move){pause();seek(v.start)}
}
function selection(){return D.interval($('start').value,$('end').value,p.media.duration)}
for(const id of ['start','end'])on(id,()=>{
  const start=D.seconds($('start').value),end=D.seconds($('end').value);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>=p.media.duration||end>p.media.duration+.05){
    $('rangeInfo').textContent='检查时间';
    return;
  }
  // The other field may still be waiting for an edit.
  if(end<=start){$('rangeInfo').textContent='调整起止点';return}
  selectRange({start,end});
},'change');
on('play',toggle);
on('seek',()=>{limit=null;clearInterval(timer);seek(Number($('seek').value))},'input');
on('back3',()=>{limit=null;clearInterval(timer);seek(audio.currentTime-3)});
on('next3',()=>{limit=null;clearInterval(timer);seek(audio.currentTime+3)});
on('rate',()=>audio.playbackRate=Number($('rate').value),'change');
on('replay',()=>playPart(selection()));
on('recent',()=>{
  const end=Math.min(p.media.duration,Math.max(.05,D.round(audio.currentTime)));
  selectRange({start:Math.max(0,end-6),end});
});
on('in',()=>{
  const t=D.round(audio.currentTime);
  selectRange({start:t,end:endPoint>t?endPoint:Math.min(t+6,p.media.duration)});
});
on('out',()=>{
  const t=D.round(audio.currentTime);
  selectRange({start:startPoint<t?startPoint:Math.max(0,t-6),end:t});
});
on('locate',()=>{
  const t=audio.currentTime;
  const rows=p.tab==='after'?p.rows:(draftView?p.draft?.rows:p.anchors)||[];
  if(!rows.length)throw Error('当前还没有可定位的发言或标记。');
  const near=rows.map((r,i)=>({r,i,d:Math.max(r.start-t,t-r.end,0)})).sort((a,b)=>a.d-b.d)[0];
  if(p.tab==='after'){filter='全部';$('search').value='';$('personFilter').value='';openRow(near.i,false,false);selectRange(near.r)}
  else{selectRange(near.r);$('pre-'+near.i)?.scrollIntoView({block:'nearest'})}
});
async function sha256(buffer){
  if(!crypto.subtle)return '';
  const digest=await crypto.subtle.digest('SHA-256',buffer);
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
async function fingerprint(file){
  if(file.size<=64*1024*1024)return {sha256:await sha256(await file.arrayBuffer()),fingerprint:''};
  const n=256*1024,mid=Math.floor(file.size/2);
  return {sha256:'',fingerprint:await sha256(await new Blob([file.slice(0,n),file.slice(mid,mid+n),file.slice(-n)]).arrayBuffer())};
}
async function buildPeaks(file,id) {
  if(!file||p.media.duration>600||file.size>22*1024*1024||!window.OfflineAudioContext)return;
  try{
    const context=new OfflineAudioContext(1,1,8000);
    const decoded=await context.decodeAudioData(await file.arrayBuffer());
    if(p!==id)return;
    const x=decoded.getChannelData(0),n=1500,step=Math.ceil(x.length/n),vals=[];
    for(let i=0;i<x.length;i+=step){
      let m=0;
      for(let j=i;j<Math.min(x.length,i+step);j+=2)m=Math.max(m,Math.abs(x[j]));
      vals.push(m);
    }
    const top=Math.max(.0001,...vals);
    peaks=vals.map(v=>Math.pow(v/top,.52));draw();
  }catch{/* Ruler remains available for unsupported decoders. */}
}
async function probe(url){
  return new Promise((resolve,reject)=>{
    const el=document.createElement('audio');
    const t=setTimeout(()=>finish(0),14000);
    function finish(n){
      clearTimeout(t);el.onerror=null;el.onloadedmetadata=null;
      el.removeAttribute('src');el.load();
      if(!Number.isFinite(n)||n<.05)reject(Error('无法读取这段录音。请选浏览器可播放的 WAV、MP3 或 M4A。'));
      else resolve(D.round(n));
    }
    el.preload='metadata';el.onloadedmetadata=()=>finish(el.duration);el.onerror=()=>finish(0);el.src=url;
  });
}
async function attach(file,saved=null,demo=false){
  if(!safeLeave())return;
  lock('正在核对录音');
  let url='';
  try{
    if(demo)file=Demo.audioFile();
    url=URL.createObjectURL(file);
    const duration=await probe(url);
    const hash=await fingerprint(file);
    if(saved){
      const m=saved.media;
      const match=m.sha256&&hash.sha256?m.sha256===hash.sha256:m.fingerprint&&hash.fingerprint?m.fingerprint===hash.fingerprint:m.name===file.name;
      if(!match||m.size!==file.size||Math.abs(m.duration-duration)>.1)throw Error('选中的原声和工程记录不一致。请选原文件。');
    }
    const media={name:file.name,size:file.size,duration,...hash};
    const next=saved||D.blank(media);
    if(demo&&!saved){
      next.expected='2';next.people='小岚\n小青';
      next.tracks=Demo.tracks();next.rows=D.makeRows(next.tracks);next.tab='after';next.selected=1;
    }
    pause();if(mediaUrl.startsWith('blob:'))URL.revokeObjectURL(mediaUrl);
    p=next;mediaFile=file;mediaUrl=url;peaks=[];
    audio.src=url;audio.preload='auto';audio.playbackRate=Number($('rate').value);
    $('loop').checked=false;$('seek').max=p.media.duration;$('filename').textContent=(demo?'练习 · ':'')+p.media.name;
    $('duration').textContent=fmt(p.media.duration,'short');
    $('ticks').innerHTML=Array.from({length:7},(_,i)=>'<span>'+fmt(p.media.duration*i/6,'short')+'</span>').join('');
    for(const id of ['workspace','another','save','export'])$(id).hidden=false;
    $('home').hidden=true;
    filter='全部';$('search').value='';$('personFilter').value='';draftView=!!p.draft&&!p.anchors.length;
    resetMark();clearUndo();changed(false);tell(demo?'练习用高低两种提示音模拟两位说话人，没有真人语音。字幕为虚构，试试对照第 2 句的会议室编号。':(p.warnings||[]).join('\n'));
    $('answer').textContent=p.advice||'';$('advice').hidden=!p.advice;$('advice').open=false;
    render(false);
    $('toast').hidden=true;
    const s=p.tab==='after'&&p.rows[p.selected]?p.rows[p.selected]:{start:0,end:Math.min(6,p.media.duration)};
    selectRange(s);seek(saved?p.position:s.start);draw();
    buildPeaks(file,p);
    window.scrollTo(0,0);
  }catch(e){
    if(url.startsWith('blob:')&&url!==mediaUrl)URL.revokeObjectURL(url);
    throw e;
  }finally{lock()}
}
async function readText(file){
  if(file.size>80*1024*1024)throw Error('稿件或工程超过 80 MB，请分段处理。');
  const bytes=await file.arrayBuffer(),head=new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));
  const codec=head[0]===255&&head[1]===254?'utf-16le':head[0]===254&&head[1]===255?'utf-16be':'utf-8';
  try{return new TextDecoder(codec,{fatal:true}).decode(bytes)}catch{return new TextDecoder('gb18030',{fatal:true}).decode(bytes)}
}
on('demo',()=>attach(null,null,true));
ui('[data-pick]').forEach(btn=>btn.onclick=()=>$(btn.dataset.pick+'File').click());
for(const type of ['audio','project','draft','tracks']){
  const input=$(type+'File');
  input.onchange=wrap(async()=>{
    const files=Array.from(input.files);input.value='';if(!files.length)return;
    if(type==='audio'){
      return attach(files[0]);
    }
    if(type==='project'){
      const obj=JSON.parse(await readText(files[0]));
      const saved=D.restore(obj);
      const marksOnly=obj.schema==='cn.local.speaker-marks/1';
      saved.warnings=Array.isArray(obj.warnings)?obj.warnings.filter(s=>typeof s==='string').slice(0,100):[];
      if(saved.rows.some(r=>r.base.kind==='旧稿'))saved.warnings=Array.from(new Set([...saved.warnings,'旧工程缺少初始选稿。恢复旧句会回到首次用新版打开时的内容。']));
      saved.advice=typeof obj.advice==='string'?obj.advice.slice(0,20000):'';
      modal(marksOnly?'选择这份标记对应的原录音':'选择这个工程的原录音','<p>工程保留了你的文字和标记。请重新选择原录音核对文件。</p><h3>'+h(saved.media.name)+'</h3><p>'+fmt(saved.media.duration,'short')+' · '+saved.anchors.length+' 个标记 · '+saved.rows.length+' 句</p><button class="filled" id="reconnect">选择原录音</button><input type="file" hidden accept="audio/*,video/*,.wav,.m4a,.mp3,.flac" id="reopenAudio">');
      if(saved.media.name===Demo.name){
        $('reconnect').insertAdjacentHTML('beforebegin','<button id="useDemoAudio" class="green">使用内置练习音频</button> ');
        on('useDemoAudio',async()=>{await attach(null,saved,true);if(p===saved)dismiss()});
      }
      on('reconnect',()=>$('reopenAudio').click());
      on('reopenAudio',async()=>{
        const input=$('reopenAudio'),file=input.files[0];
        input.value='';if(!file)return;
        $('reconnect').disabled=true;
        try{await attach(file,saved);if(p===saved)dismiss()}
        finally{if($('reconnect'))$('reconnect').disabled=false}
      },'change');
      return;
    }
    if(!p)return;
    const items=[];
    for(const f of files)items.push(...D.readTrack(f.name,await readText(f),p.media));
    acceptTracks(items,type==='draft');
  });
}

for(const event of ['dragover','dragleave','drop'])$('drop').addEventListener(event,wrap(e=>{
  e.preventDefault();$('drop').classList.toggle('drag',event==='dragover');
  if(event==='drop'&&e.dataTransfer.files[0])return attach(e.dataTransfer.files[0]);
}));
window.addEventListener('dragover',e=>e.preventDefault());window.addEventListener('drop',e=>e.preventDefault());
const docking=new ResizeObserver(entries=>{
  for(const {target} of entries){
    const height=target.offsetHeight+(target.id==='dock'?6:0);
    document.documentElement.style.setProperty(target.id==='dock'?'--dock':'--tools',height+'px');
  }
});
docking.observe($('dock'));docking.observe(document.querySelector('.tools'));
