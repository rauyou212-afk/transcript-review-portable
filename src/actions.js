function groupPanel(){
  const groups=[...analysis.stats.values()].sort((a,b)=>Number(b.conflict)-Number(a.conflict)||Number(!!b.suggestion)-Number(!!a.suggestion)||a.seconds-b.seconds);
  const examples=[];
  let html='<p>点击编号或试听，选中一组后按键快选。姓名框留空会取消整组命名。点「确认整组命名」才应用，保留单句姓名和「未确定」。</p>';
  if(p.expected&&groups.length!==Number(p.expected))html+='<div class="banner">预计 '+p.expected+' 人，找到 '+groups.length+' 个编号。先听短回应和重叠处，同一人可对应多个编号。</div>';
  const pending=analysis.marks.filter(m=>m.reason);
  if(pending.length){
    html+='<details><summary>有 '+pending.length+' 个标记需单独听</summary>';
    for(const m of pending){
      examples.push(m.a);
      html+='<div class="line"><button data-sample="'+(examples.length-1)+'">'+icon('play')+fmt(m.a.start)+'</button><span>'+h(m.a.name)+' · '+h(m.reason)+' '+h(m.ids.join('、'))+'</span></div>';
    }
    html+='</details>';
  }
  html+=groups.map((g,i)=>{
    const name=p.groups.find(x=>x.sp===g.sp)?.name||'';
    const ranked=[...g.rows].sort((a,b)=>Number(hasFlag(a,'重叠'))-Number(hasFlag(b,'重叠'))||Math.min(12,b.end-b.start)-Math.min(12,a.end-a.start));
    let clips=ranked.slice(0,2);
    if(g.evidence.length)clips=[...g.evidence.slice(0,3),...clips.slice(0,1)];
    const text=g.conflict?'标记与姓名冲突 · '+[...g.votes].join('、'):g.suggestion?'标记指向 '+g.suggestion:g.seconds<2?'短回应，请回听':'暂无明确标记';
    return '<div class="mapping" data-group="'+i+'"><div class="row wide"><button class="groupPick" aria-pressed="false">'+h(g.sp)+'</button><small>'+g.rows.length+' 句 · '+g.seconds.toFixed(1)+' 秒</small>'+tag(text,g.conflict||g.seconds<2?'warn':'')+'</div><div class="row">'+
      clips.map(r=>{examples.push(r);return '<button class="green" data-sample="'+(examples.length-1)+'">'+icon('play')+fmt(r.start)+(r.name?' '+h(r.name):'')+'</button>'}).join('')+
      '</div><div class="chips" id="groupChoices'+i+'"></div><div class="row"><input maxlength="100" id="g'+i+'" value="'+h(name)+'" list="names" aria-label="'+h(g.sp)+' 姓名" placeholder="输入或选择姓名">'+(g.suggestion&&name!==g.suggestion?'<button data-vote="'+i+'">填入建议</button>':'')+'</div></div>';
  }).join('');
  html+='<p>这里只关联同段时间，不跨录音认声。改名会让已核实的相关句子回到待核实，保留疑问和略过。</p><div class="row applyBar"><button id="apply" class="filled">确认整组命名</button></div>';
  modal('批量确认说话人',html);
  const panels=ui('.mapping',body);
  function activate(panel){
    for(const row of panels){
      row.classList.toggle('selected',row===panel);
      row.querySelector('.groupPick').setAttribute('aria-pressed',String(row===panel));
    }
  }
  for(const panel of panels){
    panel.onfocusin=()=>activate(panel);
    panel.onclick=()=>activate(panel);
  }
  function paintGroups(){
    const extra=groups.map((g,i)=>$('g'+i).value);
    groups.forEach((g,i)=>chipSet($('groupChoices'+i),$('g'+i).value,v=>{
      activate(panels[i]);$('g'+i).value=v;paintGroups();
    },{keys:true,extra}));
  }
  paintGroups();
  groups.forEach((g,i)=>on('g'+i,paintGroups,'input'));
  for(const b of ui('[data-sample]',body))b.onclick=wrap(()=>previewClip(examples[+b.dataset.sample]));
  for(const b of ui('[data-vote]',body))b.onclick=()=>{$('g'+b.dataset.vote).value=groups[+b.dataset.vote].suggestion;paintGroups()};
  on('apply',()=>{
    const next=p.groups.filter(x=>!analysis.stats.has(x.sp)).concat(groups.map((g,i)=>({sp:g.sp,name:D.label($('g'+i).value)})).filter(g=>g.name));
    const changedRows=p.rows.filter(r=>!r.unknown&&!r.person&&D.speaker(p,r)!==D.speaker({...p,groups:next},r));
    if(!changedRows.length&&JSON.stringify(next)===JSON.stringify(p.groups)){dismiss();return}
    const conflicts=groups.filter(g=>g.votes.size&&next.some(x=>x.sp===g.sp&&(g.votes.size>1||!g.votes.has(x.name))));
    if(conflicts.length&&!confirm('有姓名冲突。仍按你填写的姓名应用到整组吗？'))return;
    remember();keepRoster('');p.groups=next;next.forEach(g=>keepName(g.name));changedRows.forEach(r=>r.done=false);
    pause();dismiss();filter='全部';$('personFilter').value='';$('search').value='';
    render(false);toast('已更新 '+changedRows.length+' 句。单独指定的人名已保留。');
  });
}
on('manage',groupPanel);
on('help',()=>modal('便携版使用帮助',[
  '<h3>先试一段</h3>',
  '<p>首页点「试用双音练习」即可改稿。自己导入时，先选原录音，再导入带时间的 JSON、SRT 或 VTT。要用下载好的模型，按 README 打开 local-quickstart 里的启动器，选录音后点「本机转写」。已有语音或文字服务可用「模型接入」。</p>',
  '<h3>选人和回听</h3>',
  '<p>点左边的句子回听。核实稿上方的姓名按钮只改本句，点「未确定」也会保留单句选择。「跟随整组」可解除单句指定。批量确认时先试听，再选姓名并确认。分段编号分别核对。</p>',
  '<p>点「用这句标人」后可调整起止时间。保存标记后返回原句。这条标记只供核对编号，不会自动命名。</p>',
  '<h3>处理分歧</h3>',
  '<p>原稿在正文下方。拆分时将播放头停在换人处，再点正文断开处，也可用拆分窗口输入分界时间。补一句沿用选区，补充同时发言沿用本句时间。两者都可单独调整。</p>',
  '<p>标疑后可继续校对，稍后在「有疑问」里回听。笔记可搜索，随工程保存。要让文字模型看到本句笔记，需在本次预览中勾选并确认。</p>',
  '<h3>按键和恢复</h3>',
  '<p>点顶部「快捷键」查看或改键。退出编辑后按快选按钮上的键即可选人。改键只在本页生效，导出配置后可在新窗口导入。撤销历史不随工程保存。</p>',
  '<p>「恢复本句」会先预览初始选稿，拆分的片段合回一句，笔记合并保留。没有初始选稿的旧工程以首次在新版打开时的内容为准。</p>',
  '<h3>保存和导出</h3>',
  '<p>主动保存工程 JSON 并保留原录音。普通导出含待核实和疑问，可选仅导出已核实。字幕和逐字稿都不含略过的句子或笔记。</p>',
  '<p>只把材料交给可信的服务。发送前请核对目的地和范围，浏览器或服务方可能保留痕迹。工程会包含原文、姓名和笔记，请单独妥善保存。</p>'
].join('')));

function promptFor(kind){
  const base='预计发言人数 '+(p.expected||'未知')+'\n姓名与角色\n'+(p.people||'未填')+'\n专有词\n'+(p.terms||'未填')+'\n';
  if(kind==='terms')return '整理一行适合语音识别的中文热词，用逗号分隔，最多 180 字。只选下面已有的人名和专名，不能添加新的人名或普通职务。若无材料，提醒补充。\n'+base;
  if(kind==='draft'){
    if(!p.draft)throw Error('请先生成或导入初稿。');
    let msg='列出最多 5 段候选原声供人手工标记。优先自我介绍、连贯较长发言。只引用起止时间和短句，解释选中依据。被点名者不一定是说话人。这里是从当前播放位置起的部分初稿。\n'+base;
    const end=audio.currentTime;
    for(const r of p.draft.rows.filter(r=>r.end>end)){
      const line=span(r)+' '+r.text+'\n';
      if(msg.length+line.length>9500)break;msg+=line;
    }
    return msg;
  }
  const r=p.rows[p.selected];if(!r)throw Error('请先选择需要核实的句子。');
  const context=p.rows.slice(Math.max(0,p.selected-2),p.selected+3).filter(s=>!s.omit).map(s=>span(s)+' '+D.speaker(p,s)+' '+s.text).join('\n');
  const candidates=p.tracks.flatMap((t,i)=>{
    const m=D.match(r,analysis.indexers[i]);
    return m.rows.slice(0,4).map(s=>t.name+' '+span(s)+' '+s.text);
  });
  return '请核查这一句的姓名、数字、否定词和承诺归属。针对不同稿件的具体分歧给出简短复听建议，不确定之处保留原话。请不要把上下句误当成同一句。\n'+base+'目标句 '+span(r)+' '+D.speaker(p,r)+' '+r.text+'\n上下文\n'+context+'\n原始候选\n'+candidates.join('\n');
}
on('assist',()=>{
  if(!Profiles.list('text').length)return Profiles.panel('text');
  const canReview=p.rows[p.selected]&&!p.rows[p.selected].omit&&(p.tab!=='after'||!$('detail').hidden);
  const current=p.tab==='after'&&canReview?'line':p.draft?'draft':'terms';
  const options=[['terms','整理姓名和术语',true],['draft','从播放位置挑选初稿标记',!!p.draft],['line','核对当前句与上下文',!!canReview]];
  modal('文字辅助',Profiles.picker('text')+'<p>只发送下方预览文字和固定的复核指令。不会发送音频或直接改稿。确认前请删掉不需要的内容。</p><select class="modalField" id="askType">'+options.map(([k,s,ok])=>'<option value="'+k+'" '+(current===k?'selected':'')+' '+(!ok?'disabled':'')+'>'+s+'</option>').join('')+'</select><textarea class="modalField" rows="10" id="question"></textarea><label id="noteOption" class="row"><input type="checkbox" id="attachNote">本次附上当前句笔记</label><textarea id="notePreview" class="modalField" aria-label="本次附加的笔记预览" rows="3" hidden></textarea><p id="length"></p><div class="row wide applyBar"><button id="editModels">管理接口</button><button class="filled" id="ask">确认发送文字</button></div>');
  const currentProfile=Profiles.bind('text');
  on('editModels',()=>Profiles.panel('text'));
  const preview=()=>$('question').value+($('attachNote').checked?'\n'+$('notePreview').value:'');
  function length(){
    const n=preview().length;
    $('length').textContent=n+' / 10000 字 · 建议随工程保存，会替换上次建议。';$('ask').disabled=!preview().trim()||n>10000;
  }
  function change(){
    const kind=$('askType').value;
    $('question').value=promptFor(kind);
    $('noteOption').hidden=kind!=='line'||!p.rows[p.selected]?.note;
    $('attachNote').checked=false;$('notePreview').hidden=true;$('notePreview').value='';
    length();
  }
  on('attachNote',()=>{
    $('notePreview').hidden=!$('attachNote').checked;
    $('notePreview').value=$('attachNote').checked?'本句笔记（仅供核对）\n'+p.rows[p.selected].note:'';
    length();
  },'change');
  on('notePreview',length,'input');
  change();on('askType',change,'change');on('question',length,'input');
  on('ask',()=>{
    const prompt=preview();
    const kind=$('askType').value;
    const heading=kind==='line'?'核对第 '+(p.selected+1)+' 句 · '+span(p.rows[p.selected]):kind==='draft'?'初稿定位 · '+fmt(audio.currentTime):'专名与热词';
    return runModel(currentProfile(),{question:prompt,heading});
  });
});
