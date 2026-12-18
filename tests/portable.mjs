import http from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL,headless:true,
  args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-proxy-server','--mute-audio']});
const context=await browser.newContext({acceptDownloads:true,viewport:{width:1280,height:800}});
await context.addInitScript(()=>{window.showSaveFilePicker=undefined});
const page=await context.newPage();
page.setDefaultTimeout(4000);
const errors=[],external=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',d=>d.accept());
const url=pathToFileURL(resolve('index.html')).href;
const l=s=>page.locator(s), click=s=>l(s).first().click(), fill=(s,v)=>l(s).fill(v);
async function download(button){
  const [f]=await Promise.all([page.waitForEvent('download'),click(button)]);
  return readFileSync(await f.path());
}
async function shot(name){
  if(process.env.REVIEW_CHECKS)await page.screenshot({path:resolve(process.env.REVIEW_CHECKS,name+'.png')});
}
async function offline(){
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(['file:','blob:'].includes(u.protocol))return r.continue();
    external.push(u.origin);return r.abort();
  });
  await page.goto(url);
  await shot('offline-home');
  await click('#demo');
  await l('#r0').waitFor();
  if(process.env.REVIEW_CHECKS){
    await page.setViewportSize({width:1280,height:972});
    await page.evaluate(()=>document.fonts.ready);
    await shot('workbench');
    await page.setViewportSize({width:1280,height:800});
  }
  await click('#play');
  await page.waitForFunction(()=>!document.querySelector('audio').paused);
  await click('#play');
  await fill('#text','换机后的自定义文本');
  const data=await download('#save');
  await page.reload();
  await l('#projectFile').setInputFiles({name:'demo.json',mimeType:'application/json',buffer:data});
  await click('#useDemoAudio');
  await l('#r0').waitFor();
  assert.equal(await l('#text').inputValue(),'换机后的自定义文本');
  await shot('offline-review');
  await click('#export');
  assert.match((await download('[data-export="srt"]')).toString(),/换机后的自定义文本/);
  await click('#models');
  assert.match(await l('#modalBody').innerText(),/start.py/);
  assert.match(await l('#modalBody').innerText(),/QuickStart\.cmd/);
  assert.match(await l('#modalBody').innerText(),/QuickStart\.command/);
  assert.deepEqual(external,[]);
  console.log('OK offline demo, save, reconnect, subtitles and zero network requests');
}
async function online(){
  const requests=[];
  let nextSpeech;
  const mock=http.createServer(async(req,res)=>{
    const parts=[];for await(const chunk of req)parts.push(chunk);
    requests.push({url:req.url,body:Buffer.concat(parts),auth:req.headers.authorization});
    res.setHeader('Content-Type','application/json');
    if(req.url==='/v1/chat/completions'){
      res.end(JSON.stringify({choices:[{message:{content:'建议回听。'}}]}));return;
    }
    if(nextSpeech)return res.end(JSON.stringify(nextSpeech));
    res.end(JSON.stringify({segments:[
      {start:0.5,end:2.5,speaker:'S01',text:'春天到了。'},
      {start:3,end:6,speaker:'S02',text:'去看花吗？'}
    ]}));
  });
  mock.listen(0,'127.0.0.1');await once(mock,'listening');
  const base='http://127.0.0.1:'+mock.address().port+'/v1';
  const launcher=spawn(process.env.PYTHON||'python3',['-B','start.py','--no-browser'],{stdio:['ignore','pipe','inherit']});
  try{
    const lines=readline.createInterface({input:launcher.stdout});
    const [link]=await once(lines,'line');
    await page.goto(link);
    await click('#models');
    await fill('#endpoint',base);await fill('#modelName','fake-audio');
    await fill('#token','fictional-session-secret');await click('#storeModel');
    await click('#demo');
    await l('#r0').waitFor();
    await fill('#text','留住我的修改');
    await click('#run');
    assert.ok((await l('#destination').innerText()).includes(base+'/audio/transcriptions'));
    assert.equal(requests.length,0);
    await shot('audio-preview');
    await click('#go');
    await l('#busy').waitFor({state:'hidden'});
    assert.equal(requests.length,1);
    assert.equal(requests[0].url,'/v1/audio/transcriptions');
    assert.equal(requests[0].auth,'Bearer fictional-session-secret');
    assert.equal(await l('#text').inputValue(),'留住我的修改');
    const raw=(await download('#save')).toString();
    const file=JSON.parse(raw);
    assert.equal(file.tracks.at(-1).rows[0].text,'春天到了。');
    assert.equal(file.tracks.at(-1).rows[1].sp,'S02');
    for(const secret of ['fictional-session-secret',base,'fake-audio'])assert.ok(!raw.includes(secret));
    console.log('OK confirmed audio, speakers, comparison and no connection settings in project');
    await fill('#note','私密笔记');
    await click('#assist');
    await fill('#endpoint',base);await fill('#modelName','fake-text');
    await shot('settings');
    await click('#storeModel');
    await click('#assist');
    assert.equal(await l('#attachNote').isChecked(),false);
    assert.ok(!(await l('#question').inputValue()).includes('私密笔记'));
    await click('#attachNote');
    assert.match(await l('#notePreview').inputValue(),/私密笔记/);
    await fill('#notePreview','本次附上');
    await fill('#question','核对一句');
    assert.equal(requests.length,1);
    await click('#ask');await l('#answer').waitFor();
    assert.equal(requests.length,2);
    assert.equal(requests[1].url,'/v1/chat/completions');
    assert.equal(requests[1].auth,undefined);
    assert.equal(JSON.parse(requests[1].body).messages[1].content,'核对一句\n本次附上');
    assert.match(await l('#answer').innerText(),/建议回听。/);
    assert.equal(await l('#note').inputValue(),'私密笔记');
    assert.equal(await l('#text').inputValue(),'留住我的修改');
    console.log('OK separate text profile, exact preview, opt-in notes, advice only');
    await click('#models');
    const addresses=await download('#writeProfiles');
    assert.equal(JSON.parse(addresses).profiles.length,2);
    for(const value of ['fictional-session-secret','留住我的修改','私密笔记','本次附上']){
      assert.ok(!addresses.toString().includes(value));
    }
    await page.reload();
    await click('#models');
    assert.equal(await l('.profileRow').count(),0);
    await l('#profileFile').setInputFiles({name:'models.json',mimeType:'application/json',buffer:addresses});
    await l('#approveProfiles').waitFor();
    await click('#approveProfiles');
    assert.equal(await l('.profileRow').count(),2);
    await click('[data-edit="0"]');
    assert.equal(await l('#token').inputValue(),'');
    await click('#close');
    assert.equal(requests.length,2);
    console.log('OK profile portability without credentials or work data, no automatic requests');
    await click('#demo');
    await l('#r0').waitFor();
    await fill('#text','不可被坏结果替换');
    for(const response of [
      {segments:[{start:0,end:1,text:'  '}]},
      {text:'错误录音的返回',duration:3600},
      {text:'摘要不符',sha256:'0'.repeat(64)},
      {segments:[{start:29,end:20,text:'无效时间'}]},
      {segments:[]}
    ]){
      nextSpeech=response;
      await click('#run');
      await l('#asComparison').uncheck();
      await click('#go');
      await l('#busy').waitFor({state:'hidden'});
      assert.equal(await l('#text').inputValue(),'不可被坏结果替换');
    }
    nextSpeech={text:'没有时间信息的整段稿'};
    await click('#run');await l('#asComparison').uncheck();await click('#go');
    await l('#busy').waitFor({state:'hidden'});
    assert.equal(await l('#text').inputValue(),nextSpeech.text);
    const plain=JSON.parse((await download('#save')).toString());
    assert.equal(plain.rows.length,1);
    assert.equal(plain.rows[0].end,plain.media.duration);
    assert.equal(plain.tracks[0].checked,false);
    console.log('OK rejected malformed and mismatching responses, plain transcript marked unverified');
    await click('#quit');
    await once(launcher,'exit');
  }finally{
    if(launcher.exitCode===null)launcher.kill();
    mock.close();
  }
}
try{
  if(process.argv[2]!=='offline')await online();
  if(process.argv[2]!=='online')await offline();
  assert.deepEqual(errors,[]);
}catch(e){
  console.error(errors,await l('#toast').textContent({timeout:300}).catch(()=>''));await shot('failed');throw e;
}finally{await browser.close()}
