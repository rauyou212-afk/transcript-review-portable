function render(select=true){
  for(const id of ['people','expected','terms'])$(id).value=p[id];
  analysis=D.analyze(p);
  names();
  switchTab(p.tab,select);
  draw();
}
function names(){
  const opts=D.people(p);
  $('names').innerHTML=opts.map(s=>'<option value="'+h(s)+'"></option>').join('');
  $('peopleChips').innerHTML=opts.slice(0,40).map((s,i)=>{
    const key=i<9?binding('who'+(i+1)):'';
    return '<button class="'+(s===$('who').value?'active':'')+'">'+(key?'<kbd>'+h(key)+'</kbd>':'')+h(s)+'</button>';
  }).join('');
  ui('button',$('peopleChips')).forEach((btn,i)=>btn.onclick=()=>{$('who').value=opts[i];names()});
}
function switchTab(tab,select=true){
  const after=tab==='after';p.tab=tab;
  $('restoreRow').hidden=!after||!p.rows.length;
  $('statusLine').hidden=!p.rows.length;
  $('beforeTab').classList.toggle('active',!after);$('afterTab').classList.toggle('active',after);
  $('beforeTab').setAttribute('aria-pressed',String(!after));$('afterTab').setAttribute('aria-pressed',String(after));
  $('before').hidden=after;$('after').hidden=!after;
  $('markCount').textContent=p.anchors.length;
  $('emptyAfter').hidden=!!p.rows.length;$('review').hidden=!p.rows.length;
  $('useDraft').hidden=!p.draft;$('locate').disabled=!p.rows.length&&!p.draft&&!p.anchors.length;
  if(after&&p.rows.length){
    refreshQueue();pickVisible();detail(select);centerSelection();
  }else{progress();preList()}
}
on('beforeTab',()=>switchTab('before',false));on('afterTab',()=>switchTab('after',false));
function acceptTracks(tracks,draft=false,alerts=[],replace=false){
  if(!tracks.length)return;
  const warnings=[...new Set([...(draft||!replace?p.warnings||[]:[]),...alerts])];
  if(tracks.some(t=>!t.checked))warnings.push('有稿件缺少可比对的录音校验值，请确认时间和原声一致。');
  if(draft){
    if(p.draft&&!replace&&!confirm('替换现有初稿吗？已做的标记会保留。'))return;
    p.draft=tracks[0];draftView=true;p.tab='before';
  }else{
    const newTracks=replace?tracks:D.addTracks(p,tracks);
    const already=p.rows.length&&!replace;
    if(already&&p.tracks.length===newTracks.length){toast('相同的稿件已在对照区。');return}
    if(!already){
      const rows=D.makeRows(newTracks);D.analyze({...p,rows,groups:[]});
      p.rows=rows;p.groups=[];resetMark();p.selected=0;
      filter='全部';$('personFilter').value='';$('search').value='';
      clearUndo();
    }else warnings.push('新增稿件仅用于对照，保留当前核实稿及时间轴。');
    p.tracks=newTracks;p.tab='after';
  }
  if(!draft&&p.draft&&!p.tracks.some(t=>t===p.draft))warnings.push('转前初稿保留在“转前标记”中。复核区可展开查看同时段初稿。');
  p.warnings=Array.from(new Set(warnings));tell(p.warnings.join('\n'));
  render(!draft);changed();
  toast(draft?'初稿就绪，回听并选择可以确定的发言。':'已载入 '+p.rows.length+' 句。模型原文已保留。');
}
on('useDraft',()=>acceptTracks([p.draft]));
for(const id of ['people','terms','expected'])on(id,()=>{
  const el=$(id);
  if(id==='expected'&&el.value&&!/^[1-9]\d{0,2}$/.test(el.value)){el.value=p.expected;throw Error('请输入 1 到 999 的整数，或留空。')}
  remember(id);p[id]=el.value;
  if(id==='people')names();
},'input');
on('who',names,'input');
function resetMark(){
  returnMark=null;editing=-1;$('who').value='';$('markNote').value='';$('mark').textContent='保存这段标记';$('resetMark').hidden=true;
  if(p)names();
}
function markFrom(r,index=-1,back=null){
  if((editing!==-1&&index!==editing||returnMark||editing===-1&&($('who').value||$('markNote').value))&&!confirm('放弃当前未保存的标记编辑吗？'))return;
  editing=index;returnMark=back;
  $('who').value=r.name||r.person||'';$('markNote').value=(back?r.text:r.note||r.text||'').slice(0,500);
  $('resetMark').hidden=editing<0&&!back;
  $('mark').textContent=editing>=0?'更新这段标记':back?'保存标记并返回原句':'保存这段标记';
  if(p.tab!=='before')switchTab('before',false);
  names();selectRange(r,true);
  $('who').focus({preventScroll:true});
  if($('mark').getBoundingClientRect().bottom>innerHeight)$('mark').scrollIntoView({block:'end',behavior:'smooth'});
}
on('mark',()=>{
  const name=D.label($('who').value),note=$('markNote').value.trim();
  if(!name)throw Error('请先填写或选择姓名。');
  const a={...selection(),name,note};
  if(p.anchors.some((x,i)=>i!==editing&&x.name===a.name&&x.start===a.start&&x.end===a.end))throw Error('已经标过这一段了。');
  if(p.anchors.length>=5000&&editing<0)throw Error('标记数量太多，请先分段。');
  remember();
  if(editing>=0)p.anchors[editing]=a;else p.anchors.push(a);
  p.anchors.sort(D.sortRows);
  const back=returnMark;
  resetMark();draftView=false;
  if(back)backToRow(back);else render(false);
  $('pre-'+p.anchors.indexOf(a))?.scrollIntoView({block:'nearest'});
  const m=analysis.marks.find(x=>x.a===a);
  toast('已标记 '+name+(p.rows.length&&m?.reason?' · '+m.reason:''));
});
function backToRow(back){
  p.tab='after';p.selected=back.index;
  pause();seek(back.time);selectRange(back.range);
  analysis=D.analyze(p);refreshQueue();
  if(!shown.includes(back.index))showAllRows();
  render(false);
  $('text').setSelectionRange(back.caret,back.caret);
  $('detail').scrollIntoView({block:'nearest'});
}
on('resetMark',()=>{const back=returnMark;resetMark();if(back)backToRow(back)});
on('marksView',()=>{draftView=false;preList()});
on('roughView',()=>{draftView=true;preList()});
function preList(){
  $('marksView').querySelector('span').textContent=p.anchors.length;
  $('roughView').querySelector('span').textContent=p.draft?.rows.length||0;
  $('marksView').classList.toggle('active',!draftView);$('roughView').classList.toggle('active',draftView);
  const rows=draftView?p.draft?.rows||[]:p.anchors;
  const box=$('preList');
  if(!rows.length){
    box.innerHTML='<div class="empty">'+icon(draftView?'wave':'pin')+'<h2>'+(draftView?'从初稿里选一句':'先标一段你听得出的声音')+'</h2><p>'+
      (draftView?'可导入有起止时间的 SRT、VTT 或 JSON。初稿只作定位参考，一段里可能有几个人。':'播放录音，点起点和终点，再填姓名。每个人先标一两段清晰的独白即可。')+
      '</p><div class="row center">'+(connected?'<button class="green" id="fastDraft">用语音模型出初稿</button>':'')+'<button id="chooseDraft">导入带时间的初稿</button></div></div>';
    on('chooseDraft',()=>$('draftFile').click());if(connected)on('fastDraft',()=>chooseMode('draft'));
    return;
  }
  const msg=draftView?'<p class="sub" style="padding:14px 0 2px">'+h(p.draft.name)+' · 选“标这句”后，可用起止点缩小范围。多人同段时只选一人的声音。</p>':'';
  box.innerHTML=msg+rows.map((a,i)=>{
    const m=analysis.marks[i];
    const detail=draftView?'':p.rows.length&&m?tag(m.reason||m.ids.join('、'),m.reason?'warn':''):'';
    return '<div class="line" id="pre-'+i+'"><div class="wording"><div class="row"><button class="green" data-play="'+i+'">'+icon('play')+'<time>'+span(a)+'</time></button><b>'+h(a.name||a.sp||'')+'</b>'+detail+'</div><p>'+h(a.text||a.note||'')+'</p></div><div class="row"><button data-put="'+i+'">'+(draftView?'标这句':'调整')+'</button>'+
       (draftView?'':'<button class="quiet" data-remove="'+i+'">删除</button>')+'</div></div>';
  }).join('');
  for(const b of ui('[data-play]',box))b.onclick=wrap(()=>{const r=rows[+b.dataset.play];selectRange(r);return playPart(r)});
  for(const b of ui('[data-put]',box))b.onclick=wrap(()=>markFrom(rows[+b.dataset.put],draftView?-1:+b.dataset.put));
  for(const b of ui('[data-remove]',box))b.onclick=wrap(()=>{remember();p.anchors.splice(+b.dataset.remove,1);resetMark();render(false);toast('标记已删除，可以撤销。')});
}
function progress(){
  const active=p.rows.filter(r=>!r.omit);
  const done=active.filter(r=>r.done).length;
  $('doneCount').textContent=done+'/'+active.length;
  $('progress').textContent='已核实 '+done+' / '+active.length+' 句';
  $('bar').max=active.length||1;$('bar').value=done;
  const n=analysis.stats.size,actual=analysis.names.length,chunked=[...analysis.stats.keys()].some(s=>/^\d+\/S\d+/.test(s));
  const mismatch=p.expected&&actual!==Number(p.expected);
  $('groupsInfo').textContent=(p.expected?'预计 '+p.expected+' 人 · ':'')+(n?n+' 个编号':'未分人')+(actual?' · 当前 '+actual+' 个发言标签':'')+
    (chunked?' · 分段编号请分别核对':mismatch&&n?' · 人数待核':'');
  $('groupsInfo').className=chunked||mismatch&&n?'warn':'';
  const suggestions=[...analysis.stats.values()].filter(g=>g.suggestion&&!p.groups.some(x=>x.sp===g.sp));
  $('suggestCount').textContent=suggestions.length?'· '+suggestions.length+' 个建议':'';
  $('manage').disabled=n===0;
}
const hasFlag=(r,s)=>analysis.flags.get(r)?.includes(s);
function matches(r,k){
  if(k==='全部')return true;
  if(k==='略过')return r.omit;
  if(r.omit)return false;
  if(k==='已核')return r.done;
  if(k==='疑问')return r.doubt;
  if(k==='待核')return !r.done&&!r.doubt;
  if(k==='分歧')return hasFlag(r,'文字分歧');
  if(k==='抢话')return hasFlag(r,'重叠');
  return ['短回应','姓名冲突','标记待核','未命名'].some(f=>hasFlag(r,f));
}
function pills(r,short=false){
  if(r.omit)return tag('已略过','grey');
  const list=analysis.flags.get(r)||[];
  const flags=short?list.filter(x=>x!=='未命名').slice(0,2):list;
  return (r.done?tag('已核实'):r.doubt?tag('有疑问','warn'):tag('待核实','grey'))+(r.note?tag('笔记','grey'):'')+flags.map(s=>tag(s,s==='未命名'?'grey':'warn')).join('');
}
function refreshQueue(){
  progress();
  const chooser=$('personFilter'),prev=chooser.value;
  const labels=Array.from(new Set(p.rows.map(r=>D.speaker(p,r))));
  chooser.innerHTML='<option value="">所有人</option>'+labels.map(s=>'<option>'+h(s)+'</option>').join('');
  chooser.value=labels.includes(prev)?prev:'';
  const search=$('search').value.trim().toLowerCase();
  const eligible=p.rows.map((r,i)=>({r,i})).filter(({r})=>{
    if(chooser.value&&D.speaker(p,r)!==chooser.value)return false;
    if(!search)return true;
    return [D.speaker(p,r),r.sp,r.text,r.note].join(' ').toLowerCase().includes(search)
      ||analysis.indexers.some(q=>D.match(r,q).rows.some(v=>v.text.toLowerCase().includes(search)));
  });
  $('filters').innerHTML=['全部','待核','疑问','已核','略过','分歧','抢话','分人'].map(k=>{
    const n=eligible.filter(({r})=>matches(r,k)).length;
    return '<button data-filter="'+k+'" aria-pressed="'+(k===filter)+'" class="'+(k===filter?'active':'')+'">'+({待核:'待核实',已核:'已核实',疑问:'有疑问',略过:'已略过'}[k]||k)+' <span>'+n+'</span></button>';
  }).join('');
  for(const b of ui('#filters button'))b.onclick=()=>{filter=b.dataset.filter;refreshQueue();pickVisible()};
  shown=eligible.filter(({r})=>matches(r,filter)).map(x=>x.i);
  const list=$('list');
  const top=list.scrollTop;
  list.innerHTML=shown.map(i=>{
    const r=p.rows[i];
    return '<button id="r'+i+'" data-index="'+i+'" class="entry '+(i===p.selected?'active ':'')+(r.done?'done ':'')+(r.omit?'omitted':'')+'"><span class="row"><span class="stamp">'+fmt(r.start)+'</span><strong>'+h(D.speaker(p,r))+'</strong>'+pills(r,true)+'</span><span class="excerpt">'+h(r.text||'（待补文字）')+'</span></button>';
  }).join('')||'<div class="empty"><p>没有符合条件的发言</p><button id="showAll">显示全部</button></div>';
  list.scrollTop=top;
  if($('showAll'))on('showAll',()=>{filter='全部';$('personFilter').value='';$('search').value='';refreshQueue();pickVisible()});
}
function pickVisible(){
  if(!shown.includes(p.selected)&&shown.length)openRow(shown[0],false);
  else if(shown.length&&$('detail').hidden)detail(false);
  $('detail').hidden=!shown.length;$('restoreRow').disabled=!shown.length;
  $('prev').disabled=shown.indexOf(p.selected)<=0;
  $('next').disabled=shown.indexOf(p.selected)>=shown.length-1;
  centerSelection();
}
function centerSelection(){
  const el=$('r'+p.selected);if(!el)return;
  const list=$('list'),top=list.getBoundingClientRect().top,y=el.getBoundingClientRect().top-top;
  if(y<0||y+el.clientHeight>list.clientHeight)list.scrollTop+=y-list.clientHeight/2+el.clientHeight/2;
}
on('list',e=>{
  const target=e.target.closest('button[data-index]');if(!target)return;
  openRow(+target.dataset.index,true);
  if(innerWidth<=850)$('detail').scrollIntoView({block:'start',behavior:'smooth'});
});
for(const id of ['search','personFilter'])on(id,()=>{refreshQueue();pickVisible()},id==='search'?'input':'change');
function openRow(i,play=false,move=true){
  if(!p.rows[i])return;
  p.selected=i;lastTyped='';refreshQueue();detail(move);centerSelection();
  if(play)playPart(p.rows[i]).catch(error);
}
function highlight(str,indices){
  if(!indices?.size)return h(str);
  return Array.from(str,(ch,i)=>indices.has(i)?'<mark>'+h(ch)+'</mark>':h(ch)).join('');
}
function compare(r){
  const box=$('comparison');
  const tracks=p.tracks.map((t,i)=>({t,...D.match(r,analysis.indexers[i])})).filter(x=>x.rows.length);
  if(p.draft&&!p.tracks.some(t=>t.source===p.draft.source)){
    const near=p.draft.rows.filter(s=>D.shared(r,s)>0);
    if(near.length)tracks.push({t:{name:'转前初稿'},rows:near,exact:false});
  }
  const exact=tracks.filter(t=>t.exact);
  const dif=exact.length>=2?D.difference(exact[0].rows[0].text,exact[1].rows[0].text):[];
  const items=[];
  box.innerHTML=tracks.map((x,i)=>{
    const name=h(x.t.name);
    if(x.exact){
      const v=x.rows[0].text;
      return '<div class="candidate"><div class="row wide"><b>'+name+'</b><button data-take="'+i+'" '+(!v||r.omit?'disabled':'')+'>采用这版</button></div><p>'+highlight(v,dif[exact.indexOf(x)])+(v?'':'<small>此版无文本</small>')+'</p></div>';
    }
    return '<details class="candidate near"><summary>'+name+' <small>同一时段 · '+x.rows.length+' 句，分段不同</small></summary>'+
      x.rows.map(v=>{items.push(v);return '<p><button data-ref="'+(items.length-1)+'">'+icon('play')+fmt(v.start)+'</button> '+h(v.sp)+' '+h(v.text)+'</p>'}).join('')+'</details>';
  }).join('');
  for(const b of ui('[data-ref]',box))b.onclick=wrap(()=>playPart(items[+b.dataset.ref]));
  for(const b of ui('[data-take]',box))b.onclick=wrap(()=>{
    remember();r.text=tracks[+b.dataset.take].rows[0].text;r.done=false;
    changedRow(r);toast('已放入核实稿，原文仍可对照。');
  });
}
function detail(move=true){
  $('detail').hidden=!shown.length;$('restoreRow').disabled=!shown.length;
  const r=p.rows[p.selected];if(!r||!shown.length)return;
  if(move)selectRange(r,true);
  $('playRow').querySelector('span').textContent=span(r);
  $('position').textContent='第 '+(p.selected+1)+' 句';
  $('flags').innerHTML=pills(r);
  $('prev').disabled=shown.indexOf(p.selected)<=0;
  $('next').disabled=shown.indexOf(p.selected)>=shown.length-1;
  updateSpeakerLabel(r);
  $('person').value=r.person;$('person').placeholder='本句 · '+D.speaker(p,r);
  $('text').value=r.text;$('note').value=r.note;sizeNote();caret=null;
  $('omit').textContent=r.omit?'取消略过':'略过此句';
  $('doubt').textContent=r.doubt?'解除疑问':'标疑并下一句';
  $('followGroup').hidden=!r.sp||(!r.person&&!r.unknown);
  rowChips(r);
  $('splitHint').textContent='先暂停原声，再点正文断开处';
  $('done').innerHTML=icon('check')+(r.done?'取消核实':'核实并下一句');
  for(const id of ['person','text','note','split','fixTime','markFromRow','done','doubt','followGroup','parallel'])$(id).disabled=r.omit;
  compare(r);
}
on('playRow',()=>{const r=p.rows[p.selected];selectRange(r);return playPart(r)});
on('prev',()=>openRow(shown[shown.indexOf(p.selected)-1],true));
on('next',()=>openRow(shown[shown.indexOf(p.selected)+1],true));
on('markFromRow',()=>{
  const r=p.rows[p.selected];
  markFrom({...r,name:r.unknown?'':r.person||p.groups.find(g=>g.sp===r.sp)?.name},-1,
    {row:r,index:p.selected,time:audio.currentTime,range:{start:startPoint,end:endPoint},caret:$('text').selectionStart});
});
function showAllRows(){
  filter='全部';$('search').value='';$('personFilter').value='';
}
function changedRow(r){
  analysis=D.analyze(p);names();refreshQueue();
  if(!shown.includes(p.selected)){
    showAllRows();refreshQueue();toast('本句已不符合原筛选，已显示全部。');
  }
  detail(false);centerSelection();
}
function chipSet(box,chosen,pick,{keys=false,disabled=false,extra=[]}={}){
  const opts=[...new Set([...D.people(p),...extra].filter(Boolean))];
  const items=['',...opts];
  box.innerHTML=items.map((name,i)=>{
    const key=keys&&i<=9?binding('who'+i):'';
    return '<button data-choice="'+i+'" aria-pressed="'+(chosen===name)+'" class="'+(chosen===name?'active':'')+'" '+(disabled?'disabled':'')+'>'+
      (key?'<kbd>'+h(key)+'</kbd>':'')+h(name||'未确定')+'</button>';
  }).join('')+'<button data-add class="add" '+(disabled?'disabled':'')+'>＋ 新增</button>';
  for(const btn of ui('[data-choice]',box))btn.onclick=wrap(()=>pick(items[+btn.dataset.choice]));
  box.querySelector('[data-add]').onclick=wrap(()=>{
    const v=prompt('新增说话人姓名（最多 100 字）');
    if(v===null)return;
    const name=D.label(v);
    if(!name||name.length>100||name==='未确定')throw Error('请输入有效姓名，最多 100 字。');
    pick(name);
  });
}
function updateSpeakerLabel(r){
  const group=p.groups.find(g=>g.sp===r.sp)?.name;
  const source=r.sp?'原编号 '+r.sp+(group?' · 整组 '+group:''):({同时:'同时发言',补录:'人工补录'})[r.base.kind]||'未分人';
  $('original').textContent=source+(r.unknown?' · 本句未确定':r.person?' · 单独指定':'');
}
function rowChips(r){
  const name=r.unknown?'':r.person||p.groups.find(g=>g.sp===r.sp)?.name||(!D.isCode(r.sp)?r.sp:null);
  chipSet($('rowPeople'),name,v=>{
    if(r.omit||r.person===v&&r.unknown===!v)return;
    remember();keepRoster(v);
    r.person=v;r.unknown=!v;r.done=false;changedRow(r);
  },{keys:true,disabled:r.omit});
}
function keepRoster(name){
  // Preserve number slots when a choice originally came from marks or an old project.
  const previous=p.quick||[];
  const roster=D.people({...p,people:''});
  p.quick=[...new Set([...previous,...roster])];
  keepName(name);
}
function keepName(name){
  if(!name)return;
  p.quick??=[];
  if(!p.quick.includes(name))p.quick.push(name);
}
on('followGroup',()=>{
  const r=p.rows[p.selected];remember();r.unknown=false;r.person='';r.done=false;changedRow(r);
});
// Update while typing. Rebuilding the clicked button during blur swallows the next click.
function editView(id,r){
  if(id==='person'){
    analysis=D.analyze(p);rowChips(r);updateSpeakerLabel(r);
    $('person').placeholder='本句 · '+D.speaker(p,r);
    $('followGroup').hidden=!r.sp||!r.person;
  }else if(id==='text'){
    const flags=analysis.flags.get(r),idx=flags.indexOf('缺字');
    if(!r.text.trim()&&idx<0)flags.push('缺字');
    if(r.text.trim()&&idx>=0)flags.splice(idx,1);
  }
  $('flags').innerHTML=pills(r);
  if(id!=='note')$('done').innerHTML=icon('check')+'核实并下一句';
  if(id==='person'||$('search').value||!matches(r,filter)){
    refreshQueue();
    if(!shown.includes(p.selected)){
      showAllRows();refreshQueue();toast('本句已不符合原筛选，已显示全部。');
    }
    $('prev').disabled=shown.indexOf(p.selected)<=0;
    $('next').disabled=shown.indexOf(p.selected)>=shown.length-1;
    centerSelection();
  }else{
    progress();
    const row=$('r'+p.selected);
    if(row){
      row.querySelector('.excerpt').textContent=r.text||'（待补文字）';
      row.classList.toggle('done',r.done);
      const title=row.querySelector('.row');
      title.querySelectorAll('.tag').forEach(el=>el.remove());
      title.insertAdjacentHTML('beforeend',pills(r,true));
    }
  }
}
function sizeNote(){
  const el=$('note');
  el.style.height='auto';
  el.style.height=Math.min(108,Math.max(38,el.scrollHeight+2))+'px';
}
on('note',sizeNote,'input');
for(const id of ['text','person','note']){
  on(id,e=>{
    const r=p.rows[p.selected],wasDone=r.done;
    remember(id+p.selected);
    r[id]=$(id).value;
    if(id==='person')r.unknown=false;
    if(id!=='note')r.done=false;
    if(wasDone&&!r.done)refreshQueue();
    if(!e.isComposing)editView(id,r);
  },'input');
  on(id,()=>editView(id,p.rows[p.selected]),'compositionend');
  on(id,()=>{
    const r=p.rows[p.selected];
    if(id==='person'){r.person=D.label(r.person);keepRoster(r.person);names()}
    else r[id]=r[id].trim();
    $(id).value=r[id];lastTyped='';
  },'change');
}
function rebuild(r){
  p.rows.sort(D.sortRows);p.selected=p.rows.indexOf(r);
  if(returnMark){
    const index=p.rows.indexOf(returnMark.row);
    if(index>=0)returnMark.index=index;else resetMark();
  }
  showAllRows();render(true);
}
on('fixTime',()=>{
  const range=selection(),r=p.rows[p.selected];
  D.analyze({...p,rows:p.rows.map(s=>s===r?{...s,...range}:s)});
  remember();Object.assign(r,range,{done:false});rebuild(r);
  toast('已更新本句时间。原始分段仍在对照区。');
});
for(const evt of ['select','keyup','click','blur','input'])on('text',()=>{
  caret=$('text').selectionStart;
  $('splitHint').textContent=caret&&caret<$('text').value.length?'断开处 · '+$('text').value.slice(Math.max(0,caret-5),caret)+' │ '+$('text').value.slice(caret,caret+5):'先暂停原声，再点正文断开处';
},evt);
function splitRow(r,t,at){
  if(t<=r.start+.03||t>=r.end-.03||!Number.isFinite(t))throw Error('分界时间须在本句中间，两边至少保留 0.03 秒。');
  const first=r.text.slice(0,at).trim(),second=r.text.slice(at).trim();
  if(!first||!second)throw Error('请在正文中间点一下，断开后两句都要有文字。');
  if(p.rows.length>=30000)throw Error('发言条数已达上限。');
  remember();
  const next={...r,start:t,text:second,note:'',done:false};
  r.end=t;r.text=first;r.done=false;p.rows.push(next);dismiss();rebuild(next);
  toast('已拆成两句，当前是后半句。笔记保留在前半句。');
}
on('split',()=>{
  const r=p.rows[p.selected],t=D.round(audio.currentTime);pause();
  const valid=t>r.start+.03&&t<r.end-.03;
  if(valid&&caret&&caret<r.text.length)return splitRow(r,t,caret);
  modal('拆分本句','<p>在下方正文点一下选断开处。填写换人时间，或关窗回听，把播放头停在换人处后再拆分。</p>'+
    '<textarea readonly class="modalField" id="cutText" rows="4"></textarea><p id="cutPreview"></p>'+
    '<label class="row">分界时间 <input id="cutTime" placeholder="秒数或分:秒"> <small>'+span(r)+'</small></label><button class="filled" id="cutNow">确认拆分</button>');
  const field=$('cutText');field.value=r.text;
  field.setSelectionRange(caret||0,caret||0);
  const preview=()=>{$('cutPreview').textContent=r.text.slice(0,field.selectionStart)+' │ '+r.text.slice(field.selectionStart)};
  preview();on('cutText',preview);on('cutText',preview,'keyup');
  if(valid)$('cutTime').value=fmt(t);
  on('cutNow',()=>splitRow(r,D.seconds($('cutTime').value),field.selectionStart));
});
function addLine(overlap){
  const range=overlap?p.rows[p.selected]:selection();
  pause();
  modal(overlap?'补充同时发言':'补一句','<p>'+(overlap?'沿用本句起止时间。':'沿用播放器选区。')+'可独立修改，允许重叠，原句不变。</p>'+
    '<div class="row intervals"><label>起点 <input id="addedStart" value="'+fmt(range.start)+'"></label><label>终点 <input id="addedEnd" value="'+fmt(range.end)+'"></label><button id="audition">回听</button></div>'+
    '<div class="chips" id="addedChips"></div><input id="addedWho" list="names" maxlength="100" class="modalField" placeholder="选择或填写姓名">'+
    '<textarea id="addedText" class="modalField" maxlength="18000" rows="3" placeholder="听到的发言"></textarea><button id="addNow" class="filled">补入核实稿</button>');
  const getRange=()=>D.interval($('addedStart').value,$('addedEnd').value,p.media.duration);
  const redraw=()=>chipSet($('addedChips'),$('addedWho').value,name=>{$('addedWho').value=name;redraw()},{extra:[$('addedWho').value]});
  redraw();on('addedWho',redraw,'input');on('audition',()=>previewClip(getRange()));
  on('addNow',()=>{
    const text=$('addedText').value.trim(),person=D.label($('addedWho').value);
    if(!text)throw Error('请先输入正文。');
    const row=D.manualRow(p.rows,getRange(),person,text,overlap);
    if(p.rows.length>=30000)throw Error('发言条数已达上限。');
    D.analyze({...p,rows:[...p.rows,row]});
    remember();keepRoster(person);p.rows.push(row);dismiss();rebuild(row);
  });
}
on('insert',()=>addLine(false));on('parallel',()=>addLine(true));
on('restoreRow',()=>{
  const r=p.rows[p.selected],{parts,target}=D.restorePlan(p.rows,r);
  const source=({生成:'首次生成的核实稿',旧稿:'旧工程首次打开时的内容',同时:'首次补充的同时发言',补录:'首次补录的内容'})[r.base.kind];
  modal('恢复本句','<p>恢复到'+source+'，状态回到待核实。保留笔记和整组姓名。其他补录及同时发言不受影响。</p>'+
    (parts.length>1?'<div class="banner">将下列 '+parts.length+' 个拆分片段合回一句，各段笔记合并保留。各段的改字、单句改人和时间调整会撤回。</div>':'')+
    parts.map(x=>'<p>'+span(x)+' · '+h(D.speaker(p,x))+'　'+h(x.text)+'</p>').join('')+
    '<h3>恢复后</h3><p>'+span(target)+' · '+h(target.sp||'无编号')+' · '+h(D.speaker(p,target))+'　'+h(target.text)+'</p><button id="restoreNow" class="filled">确认恢复</button>');
  on('restoreNow',()=>{
    const rows=p.rows.flatMap(x=>x===parts[0]?[target]:x.base.id===r.base.id?[]:[x]);
    D.analyze({...p,rows});remember();p.rows=rows;dismiss();rebuild(target);toast('已恢复，可撤销。');
  });
});
function setState(key){
  const old=p.selected,r=p.rows[old];
  if(key==='done'&&!r.text.trim())throw Error('请补正文，或将重复发言设为略过。');
  remember();
  const enabled=!r[key];
  Object.assign(r,{done:false,doubt:false,omit:false,[key]:enabled});
  analysis=D.analyze(p);refreshQueue();
  if(enabled&&key!=='omit'){
    const todo=shown.filter(i=>i!==old&&!p.rows[i].done&&!p.rows[i].omit);
    const queue=filter==='疑问'?todo:todo.filter(i=>!p.rows[i].doubt);
    const next=queue.find(i=>i>old)??queue[0];
    if(next!=null)return openRow(next,false);
    toast('当前范围没有更多待处理句子，可切到「有疑问」复听。');
  }
  if(shown.length&&!shown.includes(old))openRow(shown.find(i=>i>old)??shown[0],false);
  else detail(false);
}
for(const id of ['omit','doubt','done'])on(id,()=>setState(id));
