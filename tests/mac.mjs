/* Optional real inference check. Supply a model directory and your own synthetic speech.
   Launch with an isolated HOME. The launcher will only reuse an already prepared runtime. */
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const [folder,recording,...modes]=process.argv.slice(2);
if(process.platform!=='darwin'||!folder||!recording||!modes.length||!process.env.TEST_HOME)
  throw Error('Specify TEST_HOME, folder, synthetic recording and modes (moss/fire/qwen/meeting).');
const proc=spawn('bash',['local-quickstart/QuickStart.command','--no-browser','--models',resolve(folder)],{
  env:{...process.env,HOME:process.env.TEST_HOME,HF_HUB_OFFLINE:'1',PIP_NO_INDEX:'1',PYTHONUNBUFFERED:'1'},
  stdio:['pipe','pipe','inherit']});
proc.stdin.end('n\n');
const lines=createInterface({input:proc.stdout});
let browser;
try{
  let link;
  for await(const line of lines){
    if(line.startsWith('http://127.0.0.1:')){link=line;break}
  }
  assert.ok(link,'Prepare the isolated environment before testing.');
  const root=new URL(link).origin;
  browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL,headless:true,
    args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-proxy-server','--mute-audio']});
  const page=await browser.newPage({viewport:{width:1280,height:800},acceptDownloads:true});
  page.setDefaultTimeout(6000);
  page.on('dialog',d=>d.accept());
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const target=new URL(route.request().url());
    if(target.origin===root||target.protocol==='blob:')return route.continue();
    errors.push('unexpected network');return route.abort();
  });
  await page.addInitScript(()=>{window.showSaveFilePicker=undefined});
  await page.goto(link);
  const click=s=>page.locator(s).click();
  for(const mode of modes){
    await page.locator('#audioFile').setInputFiles(recording);
    await page.locator('#workspace').waitFor();
    await page.locator('#busy').waitFor({state:'hidden'});
    await click('#localSpeech');
    const offered=await page.locator('#localMode option').evaluateAll(opts=>opts.map(x=>x.value));
    assert.ok(offered.includes(mode));
    if(offered.includes('moss'))assert.equal(offered[0],'moss');
    if(process.env.ONLY_MOSS)assert.deepEqual(offered,['moss']);
    await page.locator('#localMode').selectOption(mode);
    if(process.env.REVIEW_CHECKS)await page.screenshot({path:resolve(process.env.REVIEW_CHECKS,'mac-'+mode+'.png')});
    await click('#localGo');
    await page.locator('#busy').waitFor({state:'hidden',timeout:240000});
    const info=await page.locator('#toast').textContent();
    assert.ok(await page.locator('#text').isVisible(),info);
    assert.ok(await page.locator('#text').isEditable());
    const [saved]=await Promise.all([page.waitForEvent('download'),click('#save')]);
    const raw=readFileSync(await saved.path(),'utf8');
    assert.ok(!raw.includes(resolve(folder))&&!raw.includes('127.0.0.1:'));
    const project=JSON.parse(raw);
    assert.ok(project.rows.some(row=>row.text.trim().length));
    if(['meeting','moss'].includes(mode))assert.ok(project.rows.some(row=>row.sp));
    assert.deepEqual(project.tracks.map(t=>t.kind),mode==='meeting'?['moss','dual']:[mode]);
    console.log(mode,{modes:offered,rows:project.rows.length,tracks:project.tracks.length,chars:project.rows.reduce((n,r)=>n+r.text.length,0)});
  }
  assert.deepEqual(errors,[]);
  const exit=once(proc,'exit');await click('#quit');await exit;
}finally{
  if(browser)await browser.close();
  if(proc.exitCode===null)proc.kill('SIGINT');
}
