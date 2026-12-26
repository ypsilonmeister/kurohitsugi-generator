// Optional maintainer test: NODE_PATH=/path/to/node_modules node tools/browser-smoke.cjs
// Playwright + Chromium required for tests only. The app itself needs neither.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const files = new Map(['index.html','data.js','ui.css','chant-engine/engine.js','chant-engine/adapters/kurohitsugi.js'].map(f => ['/'+f,f]));
const server = http.createServer(async (req,res) => {
  const key = new URL(req.url,'http://localhost').pathname;
  const file = files.get(key === '/' ? '/index.html' : key);
  if (!file) { res.writeHead(404).end(); return; }
  try {
    const type = {'.html':'text/html','.js':'application/javascript','.css':'text/css'}[path.extname(file)];
    res.writeHead(200, {'Content-Type':type+'; charset=utf-8'}).end(await fs.readFile(path.join(root,file)));
  } catch { res.writeHead(404).end(); }
});
async function verify(browser, url, width, height) {
  const context = await browser.newContext({viewport:{width,height},reducedMotion:'reduce',acceptDownloads:true});
  const errors=[],external=[];
  // Use the actual copy control; intercept only OS clipboard (not available on some headless/file clients).
  await context.addInitScript(() => {
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copied=text;}}});
  });
  await context.route(/^https?:\/\//,async r => {
    if (r.request().url().startsWith('http://127.0.0.1:')) return r.continue();
    external.push(r.request().url()); return r.abort();
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  const desktop = width > 1000, prefix=desktop?'desktop':width===360?'mobile':'narrow';
  const word=i=>page.locator('#previewTextContainer button[data-slot="'+i+'"]');
  const values=()=>page.locator('#slotsContainer input').evaluateAll(a=>a.map(e=>e.value));
  const src=(await fs.realpath(root)); // smoke records only expected file:// base, never shares it.
  const shot=async label=>{if(process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,prefix+'-'+label+'.png')});};
  try {
    await page.goto(url);
    const initial=(await values())[9]; assert.equal(await word(9).innerText(),initial);
    assert.equal(await page.locator('#themePills button').count(),23);
    assert.equal(await page.locator('#previewTextContainer').evaluate(e=>getComputedStyle(e).writingMode),'vertical-rl');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await shot('initial');
    await word(9).focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#wordDialog').isVisible(),true);
    const editor=page.locator('#quickInput'), sample='検証|✨ & + 猫', markup='<b title="字">文字 & 句</b>';
    await editor.fill(sample);
    assert.ok((await page.locator('#quickContext').textContent()).includes(sample));
    await page.click('#quickLock'); assert.equal(await page.locator('#quickRoll').isDisabled(),true);
    await shot('word');
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement===document.querySelector('#previewTextContainer [data-slot="9"]'));
    await page.click('#btnUndo'); // lock is its own undo
    assert.equal(await word(9).getAttribute('data-locked'),'false');
    assert.equal(await word(9).innerText(),sample);
    await page.click('#btnUndo'); assert.equal(await word(9).innerText(),initial);
    await word(9).click(); await editor.fill(sample); await page.click('#quickLock'); await page.click('#quickClose');
    const pre=await values();
    await page.click(desktop?'#btnSpinAll':'#btnSpinMobile');
    const after=await values(); assert.equal(after[9],sample); assert.notDeepEqual(after.slice(0,9),pre.slice(0,9));
    await page.locator('#themePills button').filter({hasText:'闇鍋'}).click();
    await page.locator('#chaosSlider').fill('80'); assert.equal(await page.locator('#chaosValue').innerText(),'80%');
    await page.locator('#markovToggle').uncheck(); assert.equal((await values())[9],sample);
    await page.click('#btnModeHorizontal');
    const beforeSingle=await values();
    await word(0).click(); await page.click('#quickRoll'); await page.click('#quickClose');
    assert.deepEqual((await values()).slice(1),beforeSingle.slice(1));
    await page.click('#btnUndo'); assert.deepEqual(await values(),beforeSingle);
    // Ordinary angle brackets/quotes in a user's text are data both before and after sharing.
    await word(8).click(); await editor.fill(markup); await page.click('#quickClose');
    assert.equal(await word(8).innerText(),markup); assert.equal(await word(8).locator('*').count(),0);
    const selected=await values(), flow=await page.locator('#themePath').innerText();
    await page.click('#btnShare');
    const link=await page.evaluate(()=>window.copied);
    assert.ok(!link.includes(src)); assert.ok(link.includes('#s=v2.'));
    if(url.startsWith('file:')) assert.equal(new URL(link).origin,'https://ypsilonmeister.github.io');
    await page.goto('about:blank'); await page.goto(url+new URL(link).hash);
    assert.deepEqual(await values(),selected);
    assert.equal(await word(8).innerText(),markup); assert.equal(await word(8).locator('*').count(),0);
    assert.equal(await word(9).getAttribute('data-locked'),'true');
    assert.equal(await page.locator('#themePath').innerText(),flow);
    assert.equal(await page.locator('#markovToggle').isChecked(),false);
    assert.equal(await page.locator('#chaosValue').innerText(),'80%');
    assert.equal(await page.locator('#btnModeHorizontal').getAttribute('aria-pressed'),'true');
    await page.click('#btnCopyText');
    const plain=await page.evaluate(()=>window.copied);
    assert.ok(plain.includes(sample)&&plain.includes('#闇鍋'));
    async function png(w,h) {
      const [download]=await Promise.all([page.waitForEvent('download'),page.click('#btnSavePng')]);
      const data=await fs.readFile(await download.path()); assert.equal(data.subarray(1,4).toString(),'PNG');
      assert.equal(data.readUInt32BE(16),w); assert.equal(data.readUInt32BE(20),h);
      if (process.env.SCREENSHOT_DIR && width===360) await fs.writeFile(path.join(process.env.SCREENSHOT_DIR,'export-'+w+'x'+h+'.png'),data);
    }
    await png(1200,760); await page.click('#btnModeVertical'); await png(1080,1350);
    await page.click('#btnUnlockAll'); assert.equal(await word(9).getAttribute('data-locked'),'false');
    // Old urls, including an encoded pipe in one field and a blank last field.
    const old=Array.from({length:10},(_,i)=>i===9?'':i===2?'丙|丁':'語'+i);
    await page.goto(url+'#t=work&w='+old.map(encodeURIComponent).join('|'));
    await page.waitForFunction(()=>document.querySelectorAll('#slotsContainer input')[2].value==='丙|丁');
    assert.deepEqual(await values(),old);
    const encoded=old.map((_,i)=>'旧語'+i);
    await page.goto(url+'#t=work&w='+encoded.map(encodeURIComponent).join('%7C'));
    await page.waitForFunction(()=>document.querySelectorAll('#slotsContainer input')[0].value==='旧語0');
    assert.deepEqual(await values(),encoded);
    await page.goto(url+'#s=v2.invalid'); await page.waitForFunction(()=>document.querySelector('#toastMessage').textContent.includes('読み込めません'));
    assert.deepEqual(await values(),encoded);
    assert.deepEqual(errors,[]); assert.deepEqual(external,[]);
    console.log(prefix, width+'x'+height, new URL(url).protocol, 'PASS: editing, focus, lock, reroll, undo, mixed settings, copy, new/legacy share, two PNGs, zero external requests');
  } finally { await context.close(); }
}
(async()=>{
  if (process.env.SCREENSHOT_DIR) await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try {
    browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?
      {executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
    const base='http://127.0.0.1:'+server.address().port+'/';
    await verify(browser,base,360,740);
    await verify(browser,base,1363,936);
    await verify(browser,pathToFileURL(path.join(root,'index.html')).href,390,844);
  } finally { if(browser) await browser.close(); await new Promise(r=>server.close(r)); }
})().catch(e=>{console.error(e);process.exitCode=1;});
