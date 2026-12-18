/* Regression checks use generated silence and fictional captions only. */
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
import {strict as assert} from 'node:assert';
import {mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';

const dir=process.argv[2]||tmpdir()+'/review-synthetic-check';
mkdirSync(dir,{recursive:true});
const path=resolve('index.html'),url=pathToFileURL(path).href;
const buffer=Buffer.alloc(44+16*8000*2);
buffer.write('RIFF');buffer.writeUInt32LE(buffer.length-8,4);buffer.write('WAVEfmt ',8);
[16,1,1,8000,16000,2,16].forEach((v,i)=>buffer[[0,3,4].includes(i)?'writeUInt32LE':'writeUInt16LE'](v,[16,20,22,24,28,32,34][i]));
buffer.write('data',36);buffer.writeUInt32LE(buffer.length-44,40);
const wav={name:'虚构会议.wav',mimeType:'audio/wav',buffer};
const rows=[
  {start:1,end:5,sp:'S01',moss_text:'原始甲稿',text:'春天夏天秋天冬天'},
  {start:5.2,end:7,sp:'S01',moss_text:'第二句',text:'第二句'},
  {start:7.4,end:9.6,sp:'S02',moss_text:'第三句',text:'第三句'},
  {start:10,end:12,sp:'S01',moss_text:'第四句',text:'第四句'}
];
const file=(name,obj)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL,headless:true,args:['--disable-background-networking','--disable-gpu','--disable-component-update','--disable-sync','--mute-audio','--no-first-run','--no-proxy-server']});
const ctx=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce',acceptDownloads:true,serviceWorkers:'block'});
const errors=[],requests=[];
await ctx.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(['file:','blob:'].includes(u.protocol))return route.continue();
  requests.push(u.origin);return route.abort();
});
await ctx.addInitScript(()=>{
  window.saved=[];
  window.showSaveFilePicker=async options=>{
    if(window.saveMode==='cancel')throw new DOMException('cancel','AbortError');
    if(window.saveMode==='error')throw new Error('synthetic outage');
    return {createWritable:async()=>({
      write:async blob=>{window.saved.push([options.suggestedName,await blob.text()])},
      close:async()=>{},abort:async()=>{}
    })};
  };
});
const page=await ctx.newPage();
page.setDefaultTimeout(4100);
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',async d=>{
  if(d.type()==='prompt')return d.accept('小橙');
  await d.accept();
});
page.on('download',()=>errors.push('Unexpected browser download'));
const l=s=>page.locator(s),click=s=>l(s).first().click(),fill=(s,v)=>l(s).fill(v),key=s=>page.keyboard.press(s.replace('Meta+',process.platform==='darwin'?'Meta+':'Control+'));
const val=s=>l(s).inputValue(),text=s=>l(s).textContent(),visible=s=>l(s).isVisible(),count=s=>l(s).count();
const actual=()=>page.evaluate(()=>JSON.parse(JSON.stringify(p)));
const selected=async()=>{const p=await actual();return p.rows[p.selected]};
const release=()=>page.evaluate(()=>document.activeElement.blur());
const time=()=>page.evaluate(()=>document.querySelector('audio').currentTime);
const setTime=t=>page.evaluate(t=>{pause();seek(t)},t);
const assertCount=async (name,n)=>assert.equal(await text('[data-filter="'+name+'"] span'),String(n));
const shot=async(name,fullPage=false)=>{
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+name);
  await page.screenshot({path:dir+'/'+name+'.png',fullPage});
};
async function load(){
  await l('#audioFile').setInputFiles(wav);
  await l('#workspace').waitFor();
  await fill('#people','小青 / 主持人\n小蓝\n小紫');
  await l('#tracksFile').setInputFiles(file('fiction.dual.json',{rows}));
  await l('#r0').waitFor();
}
async function save(s='#save'){
  const before=await page.evaluate(()=>window.saved.length);
  await click(s);
  await page.waitForFunction(n=>window.saved.length>n,before);
  return page.evaluate(()=>window.saved.at(-1));
}
async function openProject(obj){
  await l('#projectFile').setInputFiles(file('project.json',obj));
  await l('#reopenAudio').setInputFiles(wav);
  await l('#modal').waitFor({state:'hidden'});
  await l('#r0').waitFor();
}
async function exportText(k,only=false){
  await click('#export');
  if(only)await click('#onlyDone');
  return (await save('[data-export="'+k+'"]'))[1];
}
async function typeKey(selector,k){
  await click(selector);await key(k);
}
try{
  await page.goto(url);await load();
  await shot('trial-desktop');assert.equal(await val('#text'),rows[0].text);
  for(const [width,height] of [[1024,768],[1366,768],[1512,900],[390,844],[1280,800]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const bounds=await page.evaluate(()=>{
      const box=id=>document.getElementById(id).getBoundingClientRect();
      return {overflow:document.documentElement.scrollWidth-innerWidth,above:box('beforeTab').bottom<=box('text').top,
        right:box('afterTab').left>box('list').right,buttons:box('done').bottom<=innerHeight,
        sameLine:Math.abs(box('beforeTab').top-box('afterTab').top)<2};
    });
    assert.ok(bounds.overflow<=1&&bounds.above&&bounds.sameLine,JSON.stringify({width,bounds}));
    if(width>=1024)assert.ok(bounds.right);
    if(width>=1024)assert.ok(bounds.buttons,JSON.stringify({width,bounds}));
    if(width===1024)await shot('trial-compact',true);
  }
  await click('#help');assert.match(await text('#modalBody'),/恢复本句/);await click('#close');
  assert.equal((await actual()).tracks[0].rows[0].text,'原始甲稿');
  assert.equal((await selected()).base.text,rows[0].text);
  await fill('#text','已改文字');
  await click('#rowPeople [data-choice="2"]');assert.equal(await val('#person'),'小蓝');
  await click('#undo');assert.equal(await val('#person'),'');assert.equal(await val('#text'),'已改文字');
  await click('#redo');assert.equal(await val('#person'),'小蓝');
  await click('#undo');await click('#undo');assert.equal(await val('#text'),rows[0].text);
  await fill('#note','私密测试一');
  assert.equal(await l('#redo').isDisabled(),true);
  await setTime(2.4);
  await click('#beforeTab');await click('#afterTab');
  assert.ok(Math.abs(await time()-2.4)<.04);assert.equal(await val('#note'),'私密测试一');
  await click('#markFromRow');assert.ok(await visible('#before'));
  assert.equal(await val('#markNote'),rows[0].text);
  await click('#peopleChips button');assert.equal(await val('#who'),'小青');
  await click('#mark');
  assert.ok(await visible('#after'));assert.equal((await actual()).selected,0);
  assert.ok(Math.abs(await time()-2.4)<.05);assert.equal(await val('#note'),'私密测试一');
  assert.equal((await actual()).anchors[0].name,'小青');
  await release();await key('2');assert.equal(await val('#person'),'小蓝');
  await click('#r1');await release();await key('0');assert.equal((await selected()).unknown,true);
  await click('#manage');
  assert.equal(await text('#modalTitle'),'批量确认说话人');
  const g=l('.mapping').filter({hasText:'S01'});
  await g.locator('[data-sample]').first().click();
  await page.waitForFunction(()=>!document.querySelector('audio').paused);
  await key('2');assert.equal(await g.locator('input').inputValue(),'小蓝');
  await g.locator('[data-choice="1"]').click();
  assert.equal((await actual()).groups.length,0);
  await click('#close');assert.equal((await actual()).groups.length,0);
  assert.equal(await page.evaluate(()=>document.querySelector('audio').paused),true);
  await click('#manage');await g.locator('[data-choice="1"]').click();
  await shot('trial-batch');await click('#apply');
  assert.match(await text('#r0'),/小蓝/);
  assert.match(await text('#r1'),/未确定/);assert.match(await text('#r3'),/小青/);
  await click('#undo');assert.match(await text('#r3'),/S01/);
  await click('#redo');assert.match(await text('#r3'),/小青/);
  await click('#followGroup');assert.match(await text('#r1'),/小青/);
  await click('#rowPeople [data-add]');assert.equal(await val('#person'),'小橙');
  await release();await key('Meta+z');assert.equal(await val('#person'),'');
  await key('Meta+Shift+z');assert.equal(await val('#person'),'小橙');
  console.log('OK · typed edits, tabs, mark return, quick choices, protected group edits, undo/redo');
  await click('#r0');await setTime(2.6);
  await key('n');await key('k');assert.equal((await actual()).selected,0);
  await setTime(2.6);
  await key('d');await assertCount('疑问',1);await assertCount('待核',3);
  assert.equal((await actual()).selected,1);
  await key('Meta+Enter');await assertCount('已核',1);
  assert.equal((await actual()).selected,2);
  await click('#omit');await assertCount('略过',1);await assertCount('待核',1);
  await click('#export');assert.match(await text('#exportCounts'),/待核实 1 句、有疑问 1 句/);await click('#close');
  for(const k of ['srt','md','txt']){
    const normal=await exportText(k),verified=await exportText(k,true);
    assert.ok(normal.includes(rows[0].text)&&normal.includes('第四句')&&normal.includes('第二句'));
    assert.ok(!normal.includes('第三句')&&!normal.includes('私密测试一'));
    assert.ok(verified.includes('第二句')&&!verified.includes(rows[0].text)&&!verified.includes('第四句'));
  }
  assert.ok(!(await exportText('help')).includes('私密测试一'));
  await click('[data-filter="疑问"]');assert.equal(await count('.entry'),1);
  await click('#playRow');await page.waitForFunction(()=>!document.querySelector('audio').paused);
  await fill('#text','疑问仍保留');await assertCount('疑问',1);
  await click('#done');await assertCount('疑问',0);await assertCount('已核',2);
  await click('[data-filter="已核"]');await click('#r0');
  await fill('#note','私密测试一\n第二行');await assertCount('已核',2);
  await fill('#text','春天夏天');await assertCount('已核',1);await assertCount('待核',2);
  await fill('#search','私密测试一');assert.equal(await count('.entry'),1);await fill('#search','');
  await click('#r1');await click('#rowPeople [data-choice="1"]');await assertCount('已核',0);
  await click('#undo');await assertCount('已核',1);
  console.log('OK · four states, filter counts, doubts, searchable notes and export policy');
  await click('#r0');await setTime(1.2);
  await fill('#start','0.6');await fill('#end','5.1');await click('#fixTime');
  assert.equal((await selected()).start,.6);
  await click('#undo');assert.equal((await selected()).start,1);
  await click('#redo');assert.equal((await selected()).end,5.1);
  const prior=await selected();
  await click('#parallel');assert.equal(await val('#addedStart'),'00:00.600');assert.equal(await val('#addedEnd'),'00:05.100');
  await fill('#addedStart','9');await fill('#addedText','同时发言测试');await click('#addNow');
  assert.ok(await visible('#modalError'));assert.equal(await count('.entry'),4);
  await fill('#addedStart','1.5');await fill('#addedEnd','4.2');
  await click('#addedChips [data-choice="3"]');await click('#audition');await click('#addNow');
  assert.equal(await count('.entry'),5);assert.deepEqual((await actual()).rows[0],prior);
  assert.equal((await selected()).person,'小紫');assert.match(await text('#flags'),/重叠/);
  await click('#undo');assert.equal(await count('.entry'),4);await click('#redo');
  await click('#insert');await fill('#addedText','独立补句');await fill('#addedWho','小绿');await click('#addNow');
  assert.equal(await count('.entry'),6);
  await click('#r0');await setTime(.6);await click('#split');
  assert.ok(await visible('#cutText'));await fill('#cutTime','3.0');
  await l('#cutText').evaluate(e=>e.setSelectionRange(2,2));await click('#cutNow');
  assert.equal(await count('.entry'),7);assert.equal(await val('#text'),'夏天');
  await fill('#note','拆后笔记');await click('#doubt');
  const proj=JSON.parse((await save())[1]);
  assert.equal(proj.rows.length,7);assert.equal(await text('#dirty'),'');
  await page.reload();await openProject(proj);
  assert.equal(await count('.entry'),7);await assertCount('疑问',1);
  const q=await actual();
  assert.equal(q.rows.find(r=>r.text==='同时发言测试').start,1.5);
  assert.equal(q.rows.find(r=>r.text==='同时发言测试').person,'小紫');
  await click('#r0');await click('#restoreRow');await shot('trial-restore');
  assert.match(await text('#modalBody'),/2 个拆分片段/);await click('#close');
  assert.equal(await count('.entry'),7);
  await click('#restoreRow');await click('#restoreNow');
  assert.equal(await count('.entry'),6);
  const restored=await selected();
  assert.equal(restored.text,rows[0].text);assert.equal(restored.start,1);assert.equal(restored.end,5);
  assert.equal(restored.sp,'S01');assert.equal(restored.person,'');assert.match(await text('#r0'),/小青/);
  assert.equal(restored.note,'私密测试一\n第二行\n拆后笔记');
  const out=await exportText('srt');
  assert.ok(out.includes('[小紫] 同时发言测试')&&out.includes('[小绿] 独立补句')&&!out.includes('拆后笔记'));
  await click('#undo');assert.equal(await count('.entry'),7);await click('#redo');assert.equal(await count('.entry'),6);
  assert.equal((await actual()).tracks[0].rows[0].text,'原始甲稿');
  console.log('OK · time edits, simultaneous and missing lines, split, preview, restore and project round trip');
  const legacy=await actual();delete legacy.quick;
  for(const r of legacy.rows){delete r.base;delete r.doubt;delete r.unknown}
  legacy.rows[0].text='旧版人工文字';legacy.rows[0].person='旧版人名';
  await openProject(legacy);assert.match(await text('#notice'),/旧工程/);
  await fill('#text','新版修改');await click('#restoreRow');assert.match(await text('#modalBody'),/旧工程/);
  await click('#restoreNow');assert.equal(await val('#text'),'旧版人工文字');assert.equal(await val('#person'),'旧版人名');
  await page.evaluate(()=>window.saveMode='cancel');await click('#save');assert.match(await text('#dirty'),/未保存/);
  await page.evaluate(()=>window.saveMode='error');await click('#save');assert.match(await text('#toast'),/没有改用下载/);
  await page.evaluate(()=>window.saveMode='');assert.match(await text('#dirty'),/未保存/);
  await fill('#text','再修改');
  const again=JSON.parse((await save())[1]);
  await openProject(again);await click('#restoreRow');await click('#restoreNow');
  assert.equal(await val('#text'),'旧版人工文字');
  console.log('OK · legacy engineering baseline, cancelled and failed saves do not fall back');
  await fill('#text','输入');
  await key('2');await key('d');await key('b');assert.equal(await val('#text'),'输入2db');
  assert.equal(await val('#person'),'旧版人名');assert.equal((await selected()).doubt,false);
  await release();
  await page.evaluate(()=>{
    document.body.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    for(const code of ['Digit2','KeyD','KeyB'])document.body.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true}));
    document.body.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
    document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit1',isComposing:true,bubbles:true}));
    document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit1',keyCode:229,bubbles:true}));
  });
  assert.equal(await val('#person'),'旧版人名');assert.equal((await selected()).doubt,false);
  await fill('#note','编辑笔记');await key('Escape');await key('3');assert.equal(await val('#person'),'小紫');
  await key('Meta+z');assert.equal(await val('#person'),'旧版人名');
  await setTime(2.3);await l('#seek').focus();await key('i');assert.equal(await val('#start'),'00:02.300');
  await key('l');assert.ok(Math.abs(await time()-5.3)<.03);await key('j');assert.ok(Math.abs(await time()-2.3)<.03);
  await key('Space');await page.waitForFunction(()=>!document.querySelector('audio').paused);
  await key('Space');await page.waitForFunction(()=>document.querySelector('audio').paused);
  await click('#keys');await typeKey('[data-bind="who2"]','d');assert.match(await text('#keyStatus'),/已用于/);
  await key('Control+c');assert.match(await text('#keyStatus'),/保留/);
  await key('x');await click('[data-clear="who1"]');
  await typeKey('[data-bind="in"]','Shift+u');await shot('trial-keys');
  const [configName,configText]=await save('#writeKeys'),config=JSON.parse(configText);
  assert.equal(configName,'复核快捷键.json');assert.equal(config.bindings.who2,'X');
  assert.equal(config.bindings.who1,'');assert.equal(config.bindings.in,'Shift+U');
  assert.ok(!/[\u4e00-\u9fff]/.test(configText));assert.deepEqual(Object.keys(config),['schema','bindings']);
  await click('#applyKeys');assert.equal(await text('#in kbd'),'⇧U');
  await release();await key('1');assert.equal(await val('#person'),'旧版人名');
  await key('x');assert.equal(await val('#person'),'小蓝');
  await key('b');assert.ok(await visible('#before'));await key('a');assert.ok(await visible('#after'));
  await click('#keys');await click('#defaultKeys');await click('#applyKeys');assert.equal(await text('#in kbd'),'I');
  assert.deepEqual(requests,[]);
  await click('#keys');
  await l('#keyFile').setInputFiles(file('unsafe.json',{schema:config.schema,bindings:{...config.bindings,undo:'Mod+W'}}));
  await l('#modalError').waitFor();assert.match(await text('#modalError'),/保留/);
  await l('#keyFile').setInputFiles(file('keys.json',config));await page.waitForFunction(()=>document.getElementById('keyStatus').textContent.includes('已导入'));
  await click('#applyKeys');assert.equal(await text('#in kbd'),'⇧U');
  assert.deepEqual(errors,[]);
  console.log('OK · IME guards and portable shortcut configuration');
}catch(e){
  console.log('Failure',errors,await text('#toast').catch(()=>''),await text('#modalTitle').catch(()=>''));
  await page.screenshot({path:dir+'/stage1-failure.png'});throw e;
}finally{await ctx.close();await browser.close()}
