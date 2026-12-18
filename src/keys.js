/* 配置只允许已知动作与键码，不读取工程或浏览器持久存储。 */
const commands=[
  ['play','播放 / 暂停','Space'],['back3','后退 3 秒','J'],['next3','前进 3 秒','L'],
  ['in','设起点','I'],['out','设终点','O'],['replay','回听选段','R'],['locate','定位当前句','G'],
  ['beforeTab','转前标记','B'],['afterTab','转后核实','A'],
  ['prev','上一句','K'],['next','下一句','N'],['playRow','回听本句','P'],
  ['done','核实 / 取消核实','Mod+Enter'],['doubt','标疑 / 解除疑问','D'],['omit','略过 / 取消略过',''],
  ['undo','撤销上一步','Mod+Z'],['redo','重做','Mod+Shift+Z'],['restoreRow','恢复本句',''],
  ['split','拆分本句',''],['insert','补一句',''],['parallel','补充同时发言',''],
  ['who0','本句未确定','0'],...Array.from({length:9},(_,i)=>['who'+(i+1),'说话人 '+(i+1),String(i+1)])
];
const defaults=Object.fromEntries(commands.map(([id,,key])=>[id,key]));
let bindings={...defaults},recording='',composing=false;
const keySchema='cn.local.review-keys/1';
const showKey=k=>k.replace('Mod+',/Mac/.test(navigator.platform)?'⌘':'Ctrl + ').replace('Shift+','⇧').replace('Space','空格').replace('Enter','↵');
const binding=id=>showKey(bindings[id]||'');
function allowed(id,key){
  if(key==='')return true;
  if(typeof key!=='string')return false;
  if(key==='Mod+Z'||key==='Mod+Shift+Z')return key===defaults[id];
  return /^(?:Shift\+)?[A-Z0-9]$|^Space$|^Mod\+Enter$/.test(key);
}
function validateKeys(map){
  if(!map||typeof map!=='object'||Object.keys(map).length!==commands.length)throw Error('快捷键配置缺项或含多余内容。');
  const used=new Map();
  for(const [id,name] of commands){
    const k=map[id];
    if(!allowed(id,k))throw Error(name+' 的按键无效或属于保留组合。');
    if(k&&used.has(k))throw Error(showKey(k)+' 已用于「'+used.get(k)+'」，请先清除原绑定。');
    used.set(k,name);
  }
}
function eventKey(e){
  if(e.altKey||e.ctrlKey&&e.metaKey)return null;
  const code=e.code.replace(/^(Key|Digit|Numpad)/,'');
  if(!/^[A-Z0-9]$|^Space$|^Enter$/.test(code))return null;
  return (e.metaKey||e.ctrlKey?'Mod+':'')+(e.shiftKey?'Shift+':'')+code;
}
function displayKeys(){
  for(const [id,name] of commands){
    if(!$(id))continue;
    const k=binding(id);
    $(id).title=name+(k?' · '+k:'');
    const hint=$(id).querySelector('kbd');
    if(hint)hint.textContent=k;
  }
  $('keyInfo').textContent=commands.filter(([id])=>['play','back3','next3','done','doubt','undo','redo'].includes(id)&&binding(id)).map(([id,n])=>binding(id)+' '+n.split(' / ')[0]).join('　');
  if(p){
    if(p.rows.length)rowChips(p.rows[p.selected]);
    names();
  }
}
function keyPanel(){
  let draft={...bindings};
  modal('自定义快捷键','<p>点按键后按新组合。支持字母、数字、加 Shift 的字母或数字、空格、⌘ / Ctrl + 回车。撤销和重做的系统组合仅限原动作。输入或选字时暂停快捷键。正文和笔记按 Esc 退出编辑，批量确认时可对选中的组快选。</p>'+
    '<div class="row"><button id="readKeys">导入配置</button><input id="keyFile" type="file" hidden accept=".json"><button id="writeKeys">导出配置</button><button id="defaultKeys">恢复默认</button></div>'+
    '<p>应用到本页。要跨窗口或端口使用，可导出后再导入。配置只含按键，不含会议资料。</p><div id="keyRows"></div>'+
    '<div class="row wide applyBar"><span id="keyStatus" role="status"></span><button id="applyKeys" class="filled">应用快捷键</button></div>');
  function paint(msg='',focus=recording){
    $('keyStatus').textContent=msg;
    $('keyRows').innerHTML=commands.map(([id,name])=>'<div class="row"><span class="grow">'+name+'</span><button data-bind="'+id+'" aria-label="修改'+name+'">'+(id===recording?'请按键…':showKey(draft[id])||'未设置')+'</button><button class="quiet" data-clear="'+id+'" aria-label="清除'+name+'">清除</button></div>').join('');
    if(focus)body.querySelector('[data-bind="'+focus+'"]').focus({preventScroll:true});
  }
  function update(id,key){
    const candidate={...draft,[id]:key};
    try{validateKeys(candidate);draft=candidate;recording='';paint('已修改，点应用生效。',id)}
    catch(e){paint(e.message)}
  }
  recording='';paint();
  on('keyRows',e=>{
    const {bind,clear}=e.target.dataset;
    if(bind){recording=bind;paint('按新键，Esc 取消录入。')}
    if(clear)update(clear,'');
  });
  dialog.onkeydown=e=>{
    if(!recording||e.isComposing||composing||e.keyCode===229||['Process','Dead','Unidentified','Control','Shift','Meta','Alt'].includes(e.key))return;
    e.stopPropagation();
    if(e.key==='Escape'){e.preventDefault();recording='';paint();return}
    const k=eventKey(e);
    if(!allowed(recording,k)){
      if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key!=='Tab')e.preventDefault();
      paint('保留或不支持的组合，请换一个键。');return;
    }
    e.preventDefault();update(recording,k);
  };
  dialog.addEventListener('close',()=>{recording='';dialog.onkeydown=null},{once:true});
  on('defaultKeys',()=>{draft={...defaults};recording='';paint('已恢复默认，点应用生效。')});
  on('applyKeys',()=>{validateKeys(draft);bindings=draft;displayKeys();dismiss();toast('已应用到本页。跨窗口请导出快捷键配置。')});
  on('writeKeys',async()=>{
    validateKeys(draft);
    const result=await saveFile(JSON.stringify({schema:keySchema,bindings:draft},null,2),'复核快捷键.json','application/json');
    if(result)$('keyStatus').textContent=result==='saved'?'已保存配置。':'请核对下载结果。';
  });
  on('readKeys',()=>$('keyFile').click());
  on('keyFile',async()=>{
    const input=$('keyFile'),file=input.files[0];input.value='';
    if(!file)return;
    if(file.size>8192)throw Error('请选择导出的快捷键配置。');
    const obj=JSON.parse(await file.text());
    if(obj?.schema!==keySchema||Object.keys(obj).length!==2)throw Error('请选择快捷键配置文件。');
    validateKeys(obj.bindings);$('modalError')?.remove();draft=obj.bindings;recording='';paint('已导入，点应用生效。');
  },'change');
}
on('keys',keyPanel);displayKeys();
document.addEventListener('compositionstart',()=>composing=true);
document.addEventListener('compositionend',()=>composing=false);
let viaPointer=false;
document.addEventListener('pointerdown',()=>viaPointer=true);
document.addEventListener('keydown',wrap(e=>{
  if(e.key==='Tab')viaPointer=false;
  if(!p||e.defaultPrevented||busy||e.isComposing||composing||e.keyCode===229||['Process','Dead','Unidentified'].includes(e.key))return;
  if(!dialog.open&&e.key==='Escape'&&['text','note'].includes(e.target.id)){
    e.target.blur();return;
  }
  if(e.target.closest('textarea,input:not([type=range]),select,[contenteditable],[role="textbox"]'))return;
  const k=eventKey(e);
  // Preserve native activation for keyboard navigation and accessibility.
  if(!k||k==='Space'&&(e.target.closest('summary')||!viaPointer&&e.target.closest('button')))return;
  const id=commands.find(([id])=>bindings[id]===k)?.[0];
  if(!id)return;
  let target=$(id);
  if(dialog.open){
    if(!id.startsWith('who'))return;
    target=body.querySelector('.mapping.selected [data-choice="'+id.slice(3)+'"]');
  }else if(id.startsWith('who')){
    const n=+id.slice(3);
    target=p.tab==='after'?$('rowPeople').querySelector('[data-choice="'+n+'"]'):n?$('peopleChips').children[n-1]:null;
  }
  if(!target||target.disabled||!target.getClientRects().length)return;
  e.preventDefault();
  if(!e.repeat||['back3','next3'].includes(id))target.click();
}));
