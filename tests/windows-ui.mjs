/* Exercise the Windows-facing UI and the real local server, with a simulated MOSS result.
   Requires Python with imageio-ffmpeg. This does not install or load model weights. */
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const proc=spawn(process.env.PYTHON||'python3',['-B','-I','-X','utf8','local-quickstart/local_server.py',
  'tests','--torch-device','cpu','--no-browser'],{stdio:['ignore','pipe','inherit']});
const errors=[];
let browser;
try{
  const lines=createInterface({input:proc.stdout});
  const [url]=await once(lines,'line');
  const {origin,hash}=new URL(url);
  assert.equal(new URL(url).hostname,'127.0.0.1');
  const forbidden=await fetch(origin+'/api/local-start',{method:'POST',body:'fixture',
    headers:{'X-Review-Key':hash.slice(1),'X-Mode':'meeting','X-Duration':'12'}});
  assert.equal(forbidden.status,400);
  const missingJob=await fetch(origin+'/api/local-status',{headers:{'X-Review-Key':hash.slice(1)}});
  assert.equal(missingJob.status,400);
  browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL,headless:true,
    args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-proxy-server','--mute-audio']});
  const page=await browser.newPage({viewport:{width:1280,height:800},acceptDownloads:true});
  page.setDefaultTimeout(5000);
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{window.showSaveFilePicker=undefined});
  let processing=false,submitted=0;
  const id='b'.repeat(32);
  await page.route('**/*',async r=>{
    const req=r.request(), u=new URL(req.url());
    if(u.protocol==='blob:')return r.continue();
    if(u.origin!==origin){errors.push('nonlocal request');return r.abort()}
    if(u.pathname==='/api/local-start'){
      assert.equal(req.headers()['x-mode'],'moss');assert.equal(req.headers()['x-duration'],'12');
      submitted++;processing=true;
      return r.fulfill({status:202,json:{id}});
    }
    if(u.pathname==='/api/local-status'){
      assert.equal(req.headers()['x-request-id'],id);
      if(processing){processing=false;return r.fulfill({json:{id,status:'running',message:'正在模拟',elapsed:1,thermal:'未监测'}})}
      return r.fulfill({json:{id,status:'done',elapsed:2,thermal:'未监测',result:{mode:'moss',duration:12,
        rows:[{start:0,end:1.6,sp:'S01',text:'早上好。'},{start:1.3,end:2.1,sp:'S02',text:'你好。'}]}}});
    }
    if(u.pathname==='/api/run'){errors.push('service instead of local');return r.abort()}
    return r.continue();
  });
  await page.goto(url);
  const click=s=>page.locator(s).click();
  await click('#demo');await page.locator('#r0').waitFor();await click('#localSpeech');
  assert.deepEqual(await page.locator('#localMode option').evaluateAll(options=>options.map(o=>o.value)),['moss']);
  assert.equal(submitted,0);
  await page.locator('#localAppend').uncheck();
  await click('#localGo');
  await page.locator('#busy').waitFor({state:'hidden'});
  assert.equal(submitted,1);
  assert.equal(await page.locator('#text').inputValue(),'早上好。');
  await page.locator('#text').fill('编辑后的模拟文本');
  const [saved]=await Promise.all([page.waitForEvent('download'),click('#save')]);
  const project=JSON.parse(readFileSync(await saved.path(),'utf8'));
  assert.equal(project.tracks.length,1);
  assert.equal(project.rows[1].sp,'S02');
  assert.equal(project.rows[0].text,'编辑后的模拟文本');
  assert.deepEqual(errors,[]);
  const exit=once(proc,'exit');await click('#quit');await exit;
  console.log('OK MOSS-only browser controls, bridge rejects dual mode, simulated segments and edit/save');
}finally{
  if(browser)await browser.close();
  if(proc.exitCode===null)proc.kill();
}
