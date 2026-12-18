/* Connections belong to this window only. Never add them to the review project. */
const Profiles=(()=>{
  const entries=[];
  const names={audio:'语音转写',text:'文字辅助'};
  const formats={verbose_json:'分段时间 · verbose_json',diarized_json:'区分说话人 · diarized_json',json:'普通 JSON · json',auto:'跟随服务默认值'};
  const local=url=>['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname);
  const list=kind=>entries.filter(x=>x.kind===kind);
  const describe=x=>h(x.model)+' · '+h(new URL(x.url).host);
  function parse(value){
    const {model,kind,format}=value;
    if(!Object.hasOwn(names,kind)||typeof model!=='string'||!model.trim()||model.length>256||/[\x00-\x1f]/.test(model))throw Error('请填写有效的模型名称。');
    if(kind==='audio'&&!Object.hasOwn(formats,format))throw Error('请检查返回格式。');
    let url;
    try{
      if(typeof value.url!=='string'||value.url.length>2048||/[\\@?#\s]/.test(value.url))throw Error();
      url=new URL(value.url);
      if(!['https:','http:'].includes(url.protocol)||url.port==='0'||url.username||url.password)throw Error();
    }catch{throw Error('请填写接口地址。不要在地址里包含账号、密钥、参数或片段。')}
    if(url.protocol==='http:'&&!local(url))throw Error('本机以外的服务请使用 HTTPS。');
    if(url.pathname==='/')url.pathname='/v1';
    if(/\/v1\/?$/.test(url.pathname))url.pathname=url.pathname.replace(/\/$/,'')+(kind==='audio'?'/audio/transcriptions':'/chat/completions');
    if(url.href.length>2048)throw Error('地址过长，请检查。');
    return {kind,model:model.trim(),url:url.href,...(kind==='audio'?{format}:{})};
  }
  function summary(){
    if($('health').dataset.local){
      $('health').textContent=$('health').dataset.local+(entries.length?' · 接口 '+entries.length:'');
      $('homeNotice').textContent=$('homeNotice').dataset.local;
      return;
    }
    $('health').textContent=entries.length?['audio','text'].filter(k=>list(k).length).map(k=>names[k]+' '+list(k).length).join(' · '):'尚未配置模型';
    $('homeNotice').textContent=entries.length?'已配置 '+entries.length+' 个接口。选好录音后，按需调用。每次发送前都可以检查目的地。':'编辑和保存都在本机。要自动转写或辅助校对，请先在「模型接入」中配置。';
  }
  const schema='cn.local.review-profiles/1';
  async function importProfiles(){
    const input=$('profileFile'),file=input.files[0];
    input.value='';
    if(!file)return;
    if(file.size>128*1024)throw Error('文件太大，请选择导出的接口配置。');
    const data=JSON.parse(await file.text());
    if(data?.schema!==schema||!Array.isArray(data.profiles)||!data.profiles.length||data.profiles.length>16)
      throw Error('请使用模型接入面板导出的配置。');
    const incoming=data.profiles.map(item=>{
      if(!item||Object.keys(item).some(k=>!['model','kind','url','format'].includes(k)))throw Error('请只导入不含密钥的配置。');
      return parse(item);
    });
    const ids=incoming.map(x=>JSON.stringify([x.kind,x.model,x.url]));
    if(new Set(ids).size!==ids.length)throw Error('接口重复，请检查配置。');
    modal('确认导入接口','<p>只导入你信任的地址。导入会替换本页的全部接口并清除原密钥。需要密钥的接口请点「修改」重新填写。</p>'+
      incoming.map(x=>'<div class="target '+(local(x.url)?'':'remote')+'">'+names[x.kind]+' · '+h(x.model)+' · '+(local(x.url)?'本机':'外部')+'<br>'+h(x.url)+'</div>').join('')+
      '<div class="row applyBar"><button class="filled" id="approveProfiles">确认替换配置</button></div>');
    on('approveProfiles',()=>{
      entries.splice(0,entries.length,...incoming);summary();panel();
    });
  }
  function panel(kind='audio',editing=-1){
    if(!connected)return offlineHelp();
    const previous=entries[editing];
    const rows=entries.map((x,i)=>'<div class="row profileRow"><span class="tag">'+names[x.kind]+'</span><span class="grow">'+describe(x)+'</span><button data-edit="'+i+'">修改</button><button class="quiet" data-remove="'+i+'">移除</button></div>').join('');
    modal('模型接入',
      '<p>使用你自己的服务。语音负责把录音转成文字，文字模型只给校对建议。两者可以单独配置。</p>'+
      (rows?'<div class="profiles">'+rows+'</div>':'')+
      '<div class="profileForm">'+
        '<label>'+(previous?'修改接口':'添加接口')+'<select id="kind"><option value="audio">语音转写</option><option value="text">文字辅助</option></select></label>'+
        '<label>接口地址<input id="endpoint" type="url" maxlength="2048" placeholder="例如 http://127.0.0.1:8000/v1"></label>'+
        '<small id="endpointHint"></small>'+
        '<label>模型名称<input id="modelName" maxlength="256" placeholder="填写服务提供的模型 ID"></label>'+
        '<label>API 密钥 <small>可选</small><input type="password" id="token" maxlength="4096" placeholder="不需要密钥时留空"></label>'+
        '<label id="formatRow">返回格式<select id="format">'+Object.entries(formats).map(([k,n])=>'<option value="'+k+'">'+n+'</option>').join('')+'</select></label>'+
        '<small id="formatInfo"></small></div>'+
      '<p>刷新会清空配置。另存的配置含地址、模型名和格式，不含密钥。请勿把密钥写在地址或模型名里。</p>'+
      '<div class="row"><button id="readProfiles">导入配置</button><input type="file" hidden accept=".json" id="profileFile">'+
      '<button id="writeProfiles" '+(!entries.length?'disabled':'')+'>导出已添加的配置</button></div>'+
      '<div class="row wide applyBar"><span class="sub">填写配置不会发送录音</span><button class="filled" id="storeModel">'+(previous?'保存修改':'添加到本页')+'</button></div>');
    $('kind').value=kind;
    if(previous){
      $('endpoint').value=previous.url;$('modelName').value=previous.model;
      $('format').value=previous.format||'verbose_json';
      if(previous.secret)$('token').placeholder='请重新填写，留空会清除原密钥';
    }
    function hint(){
      const speech=$('kind').value==='audio';
      $('formatRow').hidden=!speech;
      $('endpointHint').textContent='填写以 /v1 结尾的基础地址，或完整路径 '+(speech?'/v1/audio/transcriptions':'/v1/chat/completions')+'。';
      $('formatInfo').textContent=!speech?'需要支持聊天补全的服务。':({
        verbose_json:'优先选带分段时间的格式，便于逐句回听。',
        diarized_json:'需要服务支持说话人区分。此格式不附加提示词。',
        json:'若只有全文，将作为一整段载入，需手动拆句。',auto:'不指定返回格式。服务仍须返回 JSON。'
      })[$('format').value];
    }
    hint();on('kind',hint,'change');on('format',hint,'change');
    on('readProfiles',()=>$('profileFile').click());on('profileFile',importProfiles,'change');
    on('writeProfiles',async()=>{
      const raw=JSON.stringify({schema,profiles:entries.map(parse)},null,2);
      const done=await saveFile(raw,'模型接口.local.json','application/json');
      if(done){dismiss();toast('已请求保存配置。请核对文件，换机后重新填写密钥。')}
    });
    for(const b of ui('[data-edit]',body))b.onclick=()=>panel(entries[+b.dataset.edit].kind,+b.dataset.edit);
    for(const b of ui('[data-remove]',body))b.onclick=()=>{
      entries.splice(+b.dataset.remove,1);summary();panel(kind);
    };
    on('storeModel',()=>{
      const next=parse({kind:$('kind').value,url:$('endpoint').value.trim(),model:$('modelName').value,format:$('format').value});
      const secret=$('token').value.trim();
      if(secret&&!/^[!-~]{1,4096}$/.test(secret))throw Error('密钥格式无效，请检查是否含空格或换行。');
      if(entries.some((v,i)=>i!==editing&&v.kind===next.kind&&v.url===next.url&&v.model===next.model))throw Error('这个模型已经添加，可点「修改」更新。');
      if(!previous&&entries.length>=16)throw Error('本页已添加 16 个接口，请先移除不用的接口。');
      entries[previous?editing:entries.length]={...next,secret};
      $('token').value='';summary();dismiss();toast('已配置'+names[next.kind]+'。未发送数据。');
    });
    dialog.addEventListener('close',()=>{if($('token'))$('token').value=''},{once:true});
  }
  function picker(kind){
    return '<label class="field">选择'+names[kind]+'模型</label><select aria-label="选择模型" id="provider" class="modalField">'+list(kind).map((x,i)=>'<option value="'+i+'">'+describe(x)+'</option>').join('')+'</select><div id="destination" class="target" role="status"></div>';
  }
  function bind(kind,change=()=>{}){
    const current=()=>list(kind)[Number($('provider').value)];
    function show(){
      const x=current();
      $('destination').classList.toggle('remote',!local(x.url));
      $('destination').textContent=(local(x.url)?'本机地址':'外部地址 · 内容将离开本机')+'\n'+x.url;
      change(x);
    }
    on('provider',show,'change');show();
    return current;
  }
  return {list,panel,picker,bind,summary,clear:()=>{entries.length=0}};
})();
on('models',()=>Profiles.panel());

async function bridge(path,opts={}){
  const r=await fetch('/api/'+path,{...opts,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
    redirect:'error',headers:{'X-Review-Key':key,...opts.headers}});
  const output=await r.json();
  if(!r.ok)throw Error(output.error||'启动器暂不可用，请先保存工程。');
  return output;
}
let heartbeat,activeRequest='';
function offlineHelp(){
  modal('模型接入','<p>现在就能回听、标记和导入字幕。切换启动方式前，请先保存工程并保留原录音。</p>'+
    '<h3>想用本机下载的模型</h3><p>按 README 准备 Python 3.11 至 3.13 和对应模型。打开 local-quickstart 文件夹，Apple 芯片 Mac 双击 QuickStart.command，Windows x64 双击 QuickStart.cmd（仅原版 MOSS，试用中）。选模型文件夹，首次按回车安装。打开后选录音，点「本机转写」，无需填写地址。</p>'+
    '<h3>想接自己的语音或文字服务</h3><p>安装 Python 3.9 或更新版。双击根目录的 Start.command（Mac）或 Start.cmd（Windows），也可运行 python3 start.py。在新窗口点「模型接入」，填写服务地址、模型名和可选密钥。</p>'+
    '<p>只拿到这个网页？请下载完整项目。压缩包不含模型、Python 和运行环境。</p>');
}
function disconnect(){
  clearInterval(heartbeat);connected=false;Profiles.clear();serviceUI();
  toast('与启动器的连接已关闭。仍可保存和离线编辑。');
}
if(native){
  connected=true;serviceUI();Profiles.summary();
  heartbeat=setInterval(()=>{if(!busy)bridge('health').catch(disconnect)},60000);
}
on('quit',async()=>{
  if(!safeLeave())return;
  await bridge('close',{method:'POST'});pause();disconnect();
});

function chooseMode(mode='review'){
  if(!Profiles.list('audio').length)return Profiles.panel('audio');
  const draft=mode==='draft',words=p.terms.trim();
  modal(draft?'生成初稿':'语音转写',
    Profiles.picker('audio')+
    '<p>将发送完整的原始文件（'+h(p.media.name)+'，'+fmt(p.media.duration,'short')+'）。视频也会整份发送。文件名会替换，文件内的元数据仍会保留。</p>'+
    '<div id="hotConfig" hidden><label class="row"><input type="checkbox" id="useWords">附上「人名与专有词」作为转写提示</label><p id="termsHint"></p></div>'+
    '<label class="row" id="appendOption" hidden><input type="checkbox" id="asComparison" checked>仅追加为对照，保留当前核实稿、姓名和时间轴</label>'+
    '<div id="replaceWarning" class="banner" hidden></div>'+
    '<p>是否分人、时间精度和文件上限取决于所选服务。敏感录音请先确认服务的保存规则。</p>'+
    '<div class="row wide applyBar"><button id="editModels">管理接口</button><button class="filled" id="go">确认发送录音</button></div>');
  $('appendOption').hidden=draft||!p.rows.length;
  const append=()=>!$('appendOption').hidden&&$('asComparison').checked;
  const current=Profiles.bind('audio',x=>{
    $('hotConfig').hidden=!words||x.format==='diarized_json';$('useWords').checked=false;
    $('useWords').disabled=words.length>240;
    $('termsHint').textContent=words.length>240?'超过 240 字，请先精简。':words;
  });
  function warn(){
    const replace=draft?!!p.draft:!!p.rows.length&&!append();
    $('replaceWarning').hidden=!replace;
    $('replaceWarning').textContent=draft?'成功后会替换旧初稿，保留标记。':'成功后会替换当前核实稿、笔记和编号命名。请先保存工程。';
    $('go').textContent=replace?'确认发送并替换':append()?'发送并加入对照':'确认发送录音';
  }
  warn();on('asComparison',warn,'change');on('editModels',()=>Profiles.panel('audio'));
  on('go',()=>{
    if(append()&&p.tracks.length>=10)throw Error('已有 10 份原稿，请先保存工程。');
    const prompt=!$('hotConfig').hidden&&$('useWords').checked?words:'';
    return runModel(current(),{draft,append:append(),prompt});
  });
}
on('run',()=>chooseMode());on('meetingBtn',()=>chooseMode());on('draftBtn',()=>chooseMode('draft'));

function audioResult(value,draft,append){
  const alerts=[];
  let input=value;
  const segments=Array.isArray(input)?input:input?.rows??input?.segments;
  if((segments==null||Array.isArray(segments)&&!segments.length)&&typeof input?.text==='string'&&input.text.trim()){
    input={...input,rows:[{start:0,end:p.media.duration,text:input.text}]};
    alerts.push('服务只返回了全文，已作为一整段载入。需要逐句时间时，请选择支持分段时间的模型或手动拆句。');
  }
  const name=draft?'接口初稿':'接口稿 '+(append?p.tracks.length+1:1);
  const tracks=D.readTrack(name+'.json',JSON.stringify(input),p.media);
  if(!tracks.some(track=>track.rows.some(row=>row.text.trim())))throw Error('接口没有返回可用的文字，原稿保持不变。');
  if(draft&&tracks.length>1)throw Error('接口返回多份稿件，请通过「语音转写」载入。');
  acceptTracks(tracks,draft,alerts,!append);
}
function stopRequest(id){
  return bridge('stop',{method:'POST',headers:{'X-Request-Id':id},keepalive:true}).catch(()=>{});
}
window.addEventListener('pagehide',()=>{if(activeRequest)stopRequest(activeRequest)});
async function runModel(profile,options){
  if(busy||!connected)return;
  const {secret,...config}=profile;
  const speech=config.kind==='audio';
  if(speech){
    if(!mediaFile||!mediaFile.size||mediaFile.size>3*1024**3)throw Error('请选取小于等于 3 GB 的音频。');
    config.extension=mediaFile.name.split('.').pop().toLowerCase();
    if(!/^(wav|mp3|m4a|mp4|flac|ogg|webm|mpeg|mpga|aac|mov|opus)$/.test(config.extension))throw Error('此格式不能直接发送，请先另存为 WAV、MP3 或 M4A。');
    if(options.prompt)config.prompt=options.prompt;
  }
  const controller=new AbortController();
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
  const headers={'X-Request-Id':id,'X-Profile':btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(config))))};
  if(secret)headers['X-Model-Key']=secret;
  activeRequest=id;dismiss();lock(speech?'正在请求转写':'正在请求文字建议');
  const start=Date.now();
  const status=()=>$('jobState').textContent=new URL(config.url).host+' · 已等待 '+fmt((Date.now()-start)/1000,'short')+' · 停止接收后，对方仍可能继续处理';
  status();const ticker=setInterval(status,1000);
  $('cancel').hidden=false;$('cancel').disabled=false;$('cancel').textContent='停止接收';
  $('cancel').onclick=()=>{controller.abort();stopRequest(id)};
  try{
    const output=await bridge('run',{method:'POST',headers,body:speech?mediaFile:options.question,signal:controller.signal});
    if(controller.signal.aborted)return;
    if(speech)audioResult(output,options.draft,options.append);
    else{
      p.advice=options.heading+'\n'+output.answer;
      $('answer').textContent=p.advice;$('advice').hidden=false;$('advice').open=true;changed();
      toast('已收到文字建议，核实稿保持原样。');
    }
  }catch(e){
    if(controller.signal.aborted){toast('已停止接收，原稿保持不变。');return}
    if(e instanceof TypeError)throw Error('没有收到有效结果，请核对服务和启动窗口。原稿保持不变。');
    throw e;
  }finally{
    clearInterval(ticker);activeRequest='';$('cancel').onclick=null;lock();
  }
}
