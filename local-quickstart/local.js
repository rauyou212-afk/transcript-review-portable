/* This script is supplied only by the optional loopback launcher. */
(()=>{
  if(!native)return;
  const modes=__LOCAL_MODES__, device=__LOCAL_DEVICE__;
  const labels={moss:'MOSS · 转写并区分说话人',meeting:'MOSS + FireRed · 双稿比对',fire:'FireRed · 中文转写',qwen:'Qwen3-ASR · 普通转写'};
  const keys=Object.keys(labels).filter(k=>modes.includes(k));
  const names=keys.filter(k=>k!=='meeting').map(k=>labels[k].split(' · ')[0]).join('、');
  $('homeNotice').textContent='本机已识别 '+names+'。选择录音后，点「本机转写」即可开始。';
  $('health').textContent='本机推理 · '+device.toUpperCase();
  $('health').dataset.local=$('health').textContent;
  $('homeNotice').dataset.local=$('homeNotice').textContent;
  $('run').classList.remove('filled');
  $('run').textContent='其他接口';
  $('run').insertAdjacentHTML('beforebegin','<button class="filled" id="localSpeech" data-service>本机转写</button>');
  function choose(draft=false){
    if(busy||!connected)throw Error('请重新打开本机启动器。');
    const selected=keys.filter(k=>!draft||k!=='meeting');
    const terms=p.terms.trim();
    modal(draft?'生成本机初稿':'本机转写',
      '<label class="field" for="localMode">选择模型</label><select class="modalField" id="localMode">'+
      selected.map(k=>'<option value="'+k+'">'+labels[k]+'</option>').join('')+'</select>'+
      '<p id="localHint"></p><label class="row" id="localWords"><input type="checkbox" id="localTerms">附上专有词作为 MOSS 热词</label>'+
      '<label class="row" id="localAppendRow"><input type="checkbox" id="localAppend" checked>只追加为对照，保留现有核实稿</label>'+
      '<div id="localWarn" class="banner" hidden></div>'+
      '<p>本机处理 · '+device.toUpperCase()+'。系统临时目录会暂存录音和中间稿，正常结束时清理。模型依次加载，长录音请保持页面开启。</p>'+
      '<button id="localGo" class="filled">开始本机转写</button>');
    $('localAppendRow').hidden=draft||!p.rows.length;
    const append=()=>!$('localAppendRow').hidden&&$('localAppend').checked;
    function update(){
      const mode=$('localMode').value;
      $('localHint').textContent=mode==='moss'?'单独运行 MOSS，直接生成带时间和说话人编号的核实稿。':mode==='meeting'?'先用 MOSS 分人，再用 FireRed 逐段复听，保留两份原文。':'按讲话时间分段，生成一份不分人的转写稿。';
      $('localWords').hidden=!['moss','meeting'].includes(mode)||!terms||terms.length>240;
      const replace=draft?!!p.draft:!!p.rows.length&&!append();
      $('localWarn').hidden=!replace;
      $('localWarn').textContent=draft?'成功后替换当前初稿。':'成功后替换当前核实稿和笔记，请先保存工程。';
      $('localGo').textContent=replace?'确认替换并转写':'开始本机转写';
    }
    on('localMode',update,'change');on('localAppend',update,'change');update();
    on('localGo',()=>{
      const mode=$('localMode').value;
      if(append()&&p.tracks.length+(mode==='meeting'?2:1)>10)throw Error('最多对照 10 份稿件。');
      const words=!$('localWords').hidden&&$('localTerms').checked?terms:'';
      return execute(mode,draft,append(),words);
    });
  }
  async function execute(mode,draft,append,words){
    if(!mediaFile||busy)return;
    dismiss();lock('正在读取录音');
    let finished=false,stopping=false;
    try{
      const headers={'X-Mode':mode,'X-Duration':String(p.media.duration),
        'X-Words':btoa(String.fromCharCode(...new TextEncoder().encode(words)))};
      const task=await bridge('local-start',{method:'POST',headers,body:mediaFile});
      activeRequest=task.id;
      $('cancel').hidden=false;$('cancel').disabled=false;$('cancel').textContent='停止转写';
      $('cancel').onclick=()=>{stopping=true;stopRequest(task.id);$('cancel').disabled=true};
      while(true){
        const state=await bridge('local-status',{headers:{'X-Request-Id':task.id}});
        if(state.id!==task.id)throw Error('任务已变化，请勿在多个窗口同时转写。');
        $('jobInfo').textContent=state.message;
        $('jobState').textContent='已用 '+fmt(state.elapsed,'short')+' · 热压力'+state.thermal;
        if(state.status==='running'){await delay(650);continue}
        finished=true;
        if(stopping){toast('已停止，原稿保持不变。');break}
        if(state.status!=='done')throw Error(state.message);
        const result=state.result;
        const tracks=D.readTrack('本机.'+result.mode+'.json',JSON.stringify(result),p.media);
        for(const track of tracks)track.checked=true;
        const alerts=result.warnings||[];
        if(state.cleanupFailed)alerts.push('本次临时目录可能有残留，请核查。');
        acceptTracks(tracks,draft,alerts,!append);
        break;
      }
    }finally{
      if(!finished&&activeRequest)stopRequest(activeRequest);
      activeRequest='';$('cancel').onclick=null;lock();
    }
  }
  on('localSpeech',()=>choose());
  document.addEventListener('click',wrap(e=>{
    if(e.target.closest?.('#fastDraft')){e.stopImmediatePropagation();choose(true)}
  }),true);
  for(const id of ['draftBtn','meetingBtn']){
    const button=$(id);
    button.textContent=id==='draftBtn'?'本机初稿':'本机转写';
    button.addEventListener('click',wrap(e=>{e.stopImmediatePropagation();choose(id==='draftBtn')}),true);
  }
})();
