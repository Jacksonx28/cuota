// CDP dark-mode contrast audit + screenshots for Cuota
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const BASE = process.env.BASE || 'http://localhost:3100';
const OUT = process.env.OUT || '/tmp/shots';
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=9223', '--window-size=1440,1000',
  '--user-data-dir=/tmp/cuota-chrome-profile-' + Date.now(),
  '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 20; i++) {
  try { targets = await (await fetch('http://127.0.0.1:9223/json')).json(); break; }
  catch { await new Promise(r => setTimeout(r, 500)); }
}
if (!targets) throw new Error('chrome CDP never came up');
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

await send('Page.enable'); await send('Runtime.enable');
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result?.result?.value;
}
async function goto(url) { await send('Page.navigate', { url }); await sleep(2600); }
async function shot(name, full = false) {
  let clip;
  if (full) {
    const h = await evalJs('document.documentElement.scrollHeight');
    const w = await evalJs('document.documentElement.clientWidth');
    clip = { x: 0, y: 0, width: w, height: Math.min(h, 12000), scale: 1 };
  }
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, ...(clip ? { clip } : {}) });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64'));
  console.log('shot', name);
}
async function setViewport(w, h) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
}

const AUDIT = `(() => {
  function parse(c){const m=c.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const p=m[1].split(',').map(Number);return{r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1};}
  function lum({r,g,b}){const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b);}
  function effBg(el){let n=el;while(n){const bg=parse(getComputedStyle(n).backgroundColor);if(bg&&bg.a>0.85)return bg;n=n.parentElement;}return{r:13,g:23,b:48,a:1};}
  const out=[];
  for(const el of document.querySelectorAll('body *')){
    const txt=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim().length>1);
    if(!txt)continue;
    const cs=getComputedStyle(el);
    if(cs.visibility==='hidden'||cs.display==='none'||parseFloat(cs.opacity)<0.5)continue;
    const r=el.getBoundingClientRect(); if(r.width<2||r.height<2)continue;
    const fg=parse(cs.color); if(!fg)continue;
    const bg=effBg(el);
    const L1=lum(fg),L2=lum(bg);
    const ratio=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
    const size=parseFloat(cs.fontSize), bold=parseInt(cs.fontWeight)>=700;
    const large=size>=24||(size>=18.66&&bold);
    const need=large?3:4.5;
    if(ratio<need){
      out.push({sel:el.tagName.toLowerCase()+(el.className&&typeof el.className==='string'?'.'+el.className.trim().split(/\\s+/).join('.'):''),
        text:el.textContent.trim().slice(0,45),ratio:+ratio.toFixed(2),need,size,
        fg:cs.color,bg:'rgb('+bg.r+','+bg.g+','+bg.b+')'});
    }
  }
  const seen=new Set(),ded=[];
  for(const o of out){const k=o.sel+o.fg+o.bg;if(!seen.has(k)){seen.add(k);ded.push(o);}}
  return ded;
})()`;

await goto(BASE + '/');
await evalJs(`localStorage.setItem('cuota-theme','dark')`);

const routes = [
  ['home', '/'], ['how', '/how-it-works'], ['create', '/create'],
  ['pool-demo', '/pool/demo'], ['claim-demo', '/pool/demo/claim'],
  ['receipt-demo', '/pool/demo/receipt'], ['my-bills', '/my-bills'],
];
const mode = process.argv[2] || 'audit';
for (const [name, path] of routes) {
  await setViewport(1440, 1000);
  await goto(BASE + path);
  const theme = await evalJs(`document.documentElement.dataset.theme`);
  if (mode === 'audit') {
    const issues = await evalJs(AUDIT);
    console.log(`\n== ${name} ${path} theme=${theme} issues=${issues.length}`);
    for (const i of issues) console.log(`  ${i.ratio}/${i.need} ${i.sel} "${i.text}" fg=${i.fg} bg=${i.bg} ${i.size}px`);
  } else {
    await evalJs(`window.scrollTo(0, document.body.scrollHeight)`);
    await sleep(900);
    await evalJs(`window.scrollTo(0,0)`);
    await sleep(500);
    await shot(`${name}-dark-desktop`, true);
    await setViewport(390, 844);
    await sleep(700);
    await shot(`${name}-dark-390`, true);
  }
}
if (mode === 'shots') {
  await setViewport(1440, 1000);
  await goto(BASE + '/');
  await evalJs(`document.querySelector('.outcomes-section').scrollIntoView({block:'center'})`);
  await sleep(900);
  await shot('outcomes-dark-desktop');
  await setViewport(390, 844);
  await sleep(600);
  await evalJs(`document.querySelector('.outcomes-section').scrollIntoView({block:'start'})`);
  await sleep(900);
  await shot('outcomes-dark-390');
  await goto(BASE + '/');
  await evalJs(`document.querySelector('.nav-toggle')?.click()`);
  await sleep(900);
  await shot('sidebar-dark-390');
}
ws.close(); chrome.kill();
console.log('done');
