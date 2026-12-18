/* 不记路径。只有用户点击保存后才写文件，取消或失败不会切换目的地。 */
async function saveFile(content,name,type='text/plain'){
  const blob=new Blob([content],{type:type+';charset=utf-8'});
  if(typeof window.showSaveFilePicker==='function'){
    try{
      const file=await window.showSaveFilePicker({suggestedName:name});
      const out=await file.createWritable();
      try{
        await out.write(blob);
        await out.close();
      }catch(e){
        await out.abort().catch(()=>{});
        throw e;
      }
      return 'saved';
    }catch(e){
      if(e.name==='AbortError')return '';
      throw Error('未能写入所选位置。请检查权限、空间或外置盘连接。没有改用下载目录。');
    }
  }
  if(!confirm('浏览器不能直接选择保存位置。继续将交给浏览器下载，可能写入内置盘默认下载目录。请先设置每次询问保存位置。确认继续下载吗？'))return '';
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  return 'requested';
}
function outputName(extension){
  return (p.media.name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|]/g,'_').slice(0,90)||'录音')+extension;
}
on('save',async()=>{
  p.position=D.round(audio.currentTime);
  const raw=JSON.stringify(p);
  if(new Blob([raw]).size>80*1024*1024)throw Error('工程超过 80 MB，请先导出文字。');
  D.restore(JSON.parse(raw));
  const result=await saveFile(raw,outputName('.复核工程.json'),'application/json');
  if(result==='saved'){
    if(JSON.stringify(p)===raw)changed(false);
    toast('工程已保存。重新打开时要选原录音。');
  }else if(result==='requested'){
    toast('请核对下载结果。浏览器无法确认写入，仍保留未保存提醒。');
  }
});
on('export',()=>{
  const count=k=>p.rows.filter(r=>matches(r,k)).length;
  const pending=count('待核'),doubt=count('疑问'),done=count('已核'),omitted=count('略过');
  let html='<p>字幕和逐字稿按时间导出整个工程，不受列表筛选影响。排除已略过的 '+omitted+' 句和所有本句笔记。</p>'+
    '<div class="banner" id="exportCounts"></div><label class="row"><input type="checkbox" id="onlyDone">字幕和逐字稿仅导出已核实（'+done+' 句）</label>';
  const options=[['srt','字幕 SRT','每条保留起止时间和说话人。'],['md','逐字稿 Markdown','适合在笔记和文档中继续整理。'],['txt','纯文字 TXT','带起止时间和姓名。'],['marks','转前标记 JSON','含名单、术语、标记时间与标记备注。可从「打开工程」重新载入。'],['help','给文字模型的复核材料 TXT','含名单、标记、待核实及疑问内容。排除本句笔记，不自动发送。']];
  for(const [key,title,desc] of options){
    if(key==='marks')html+='<h3>其他材料</h3><p>以下两项独立导出，不受上方选项影响。</p>';
    html+='<button class="option" data-export="'+key+'">'+icon('save')+'<span>'+title+'<small>'+desc+'</small></span></button>';
  }
  modal('导出',html);
  function update(){
    const only=$('onlyDone').checked;
    $('exportCounts').textContent=(only?'仅导出已核实 '+done+' 句，排除':'共 '+(done+pending+doubt)+' 句，其中包含')+'待核实 '+pending+' 句、有疑问 '+doubt+' 句。';
    for(const k of ['srt','md','txt'])body.querySelector('[data-export="'+k+'"]').disabled=!(only?done:done+pending+doubt);
  }
  update();on('onlyDone',update,'change');
  for(const b of ui('[data-export]',body))b.onclick=wrap(async()=>{
    const k=b.dataset.export,only=$('onlyDone').checked;
    let result;
    if(k==='help')result=await saveFile(D.assist(p),outputName('.复核材料.txt'));
    else if(k==='marks')result=await saveFile(JSON.stringify({schema:'cn.local.speaker-marks/1',media:p.media,people:p.people,expected:p.expected,terms:p.terms,anchors:p.anchors},null,2),outputName('.发言标记.json'),'application/json');
    else result=await saveFile(D.transcript(p,k,only),outputName((only?'.仅已核实.':'.核实稿.')+k));
    if(result){dismiss();toast((result==='saved'?'已导出。':'请核对下载结果。')+'保留修改进度请另外保存工程。')}
  });
});
