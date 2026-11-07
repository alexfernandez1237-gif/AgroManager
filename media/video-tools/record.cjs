const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const DIR = process.argv[2];
const script = JSON.parse(fs.readFileSync(path.join(DIR, 'script.json'), 'utf8'));
const dur = Object.fromEntries(script.map((s) => [s.id, s.dur]));
const text = Object.fromEntries(script.map((s) => [s.id, s.text]));
const BASE = 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OVERLAY = `
(() => {
  if (window.__ovl) return; window.__ovl = true;
  const mk = () => {
    if (document.getElementById('__cursor')) return;
    const c = document.createElement('div'); c.id = '__cursor';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 9.2-6.6 1.4L16 20l-2.8 1.3-3.6-7.4L4 18z" fill="#151714" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: 'fixed', left: '-40px', top: '-40px', zIndex: 2147483647, pointerEvents: 'none', transition: 'transform 80ms', filter: 'drop-shadow(0 2px 3px rgba(0,0,0,.25))' });
    document.documentElement.appendChild(c);
    const cap = document.createElement('div'); cap.id = '__cap';
    Object.assign(cap.style, { position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)', maxWidth: '76%', zIndex: 2147483646, pointerEvents: 'none',
      background: 'rgba(14,18,15,.84)', color: '#fff', font: '500 21px/1.42 Inter, system-ui, sans-serif', padding: '12px 22px', borderRadius: '14px', textAlign: 'center',
      boxShadow: '0 10px 30px rgba(0,0,0,.25)', opacity: '0', transition: 'opacity 300ms', backdropFilter: 'blur(6px)' });
    document.documentElement.appendChild(cap);
  };
  document.addEventListener('DOMContentLoaded', mk); if (document.readyState !== 'loading') mk();
  window.addEventListener('mousemove', (e) => { const c = document.getElementById('__cursor'); if (c) { c.style.left = (e.clientX - 3) + 'px'; c.style.top = (e.clientY - 2) + 'px'; } }, true);
  window.addEventListener('mousedown', (e) => {
    const c = document.getElementById('__cursor'); if (c) c.style.transform = 'scale(.85)';
    const r = document.createElement('div');
    Object.assign(r.style, { position: 'fixed', left: e.clientX - 18 + 'px', top: e.clientY - 18 + 'px', width: '36px', height: '36px', borderRadius: '50%', border: '2.5px solid rgba(31,138,91,.85)', zIndex: 2147483645, pointerEvents: 'none', transition: 'transform 450ms ease-out, opacity 450ms ease-out' });
    document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = 'scale(1.8)'; r.style.opacity = '0' }); setTimeout(() => r.remove(), 500);
  }, true);
  window.addEventListener('mouseup', () => { const c = document.getElementById('__cursor'); if (c) c.style.transform = ''; }, true);
  // En la grabación (sin internet) se oculta la tarjeta de clima en lugar de mostrar un pronóstico inventado
  new MutationObserver(() => {
    for (const h of document.querySelectorAll('h3')) if (h.textContent.includes('Clima en el campo')) { const c = h.closest('.rounded-2xl'); if (c && c.style.display !== 'none') c.style.display = 'none' }
  }).observe(document, { childList: true, subtree: true });
  window.__caption = (t) => { mk(); const cap = document.getElementById('__cap'); if (!t) { cap.style.opacity = '0'; return } cap.textContent = t; cap.style.opacity = '1' };
})();`;

const card = (title, sub, dark) => `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>html,body{margin:0;height:100%;font-family:Inter,system-ui,sans-serif}
body{display:grid;place-items:center;background:${dark ? 'radial-gradient(1200px 600px at 50% 40%,#1f6b47 0%,#0f2a1d 55%,#0b1510 100%)' : 'radial-gradient(1100px 600px at 50% 35%,#ffffff 0%,#f1f3ee 60%,#e6ebe3 100%)'};color:${dark ? '#fff' : '#151714'}}
.w{text-align:center;animation:in 1.2s cubic-bezier(.2,.9,.3,1) both}.logo{width:96px;height:96px;margin:0 auto 28px;animation:pop 1s .1s cubic-bezier(.2,.9,.3,1.3) both}
h1{font-size:76px;letter-spacing:-.035em;margin:0;font-weight:700}p{font-size:27px;margin:16px 0 0;opacity:.72;font-weight:500}
.tag{display:inline-block;margin-top:36px;padding:8px 16px;border-radius:999px;font-size:16px;font-weight:600;background:${dark ? 'rgba(255,255,255,.12)' : 'rgba(31,107,71,.1)'};color:${dark ? '#cdebd9' : '#1f6b47'};animation:in 1s .6s both}
@keyframes in{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}@keyframes pop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}</style></head>
<body><div class="w"><svg class="logo" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${dark ? '#ffffff' : '#1f6b47'}"/><path d="M16 25c0-6 0-10 6-15-1 6-3 9-6 11m0 4c0-5-1-8-6-11 1 5 3 7 6 8" fill="none" stroke="${dark ? '#1f6b47' : '#fff'}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
<h1>${title}</h1><p>${sub}</p><div class="tag">Preview con datos de demostración</div></div></body></html>`;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2 });
  await ctx.addInitScript(OVERLAY);
  const page = await ctx.newPage();
  // Estado inicial limpio de la demo
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('agromanager:tour-done', '1'); localStorage.setItem('agromanager:theme', 'light'); localStorage.setItem('agromanager:campos-map', 'esquema') });
  await page.goto(BASE + '/', { waitUntil: 'networkidle' }); // genera datos
  await page.setContent(card('AgroManager', 'Gestión agropecuaria simple y completa', true));
  await sleep(1500);

  const frames = [];
  const cdp = await ctx.newCDPSession(page);
  fs.mkdirSync(path.join(DIR, 'frames'), { recursive: true });
  for (const f of fs.readdirSync(path.join(DIR, 'frames'))) fs.unlinkSync(path.join(DIR, 'frames', f));
  cdp.on('Page.screencastFrame', async (f) => {
    const name = `f${String(frames.length).padStart(6, '0')}.jpg`;
    fs.writeFileSync(path.join(DIR, 'frames', name), Buffer.from(f.data, 'base64'));
    frames.push({ name, t: f.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  await sleep(300);
  const t0 = Date.now() / 1000;
  const marks = [];
  let mx = 800, my = 450;
  const move = async (x, y, steps = 28) => { await page.mouse.move(x, y, { steps }); mx = x; my = y };
  const to = async (loc, opts = {}) => { await loc.scrollIntoViewIfNeeded().catch(() => {}); const b = await loc.boundingBox(); if (!b) return; await move(b.x + (opts.dx ?? b.width / 2), b.y + (opts.dy ?? b.height / 2), opts.steps ?? 30); await sleep(opts.pause ?? 250) };
  const click = async (loc, opts = {}) => { await to(loc, opts); await page.mouse.down(); await sleep(90); await page.mouse.up(); await sleep(opts.after ?? 500) };
  const scrollBy = async (dy, ms = 1400) => { await page.evaluate(([dy, ms]) => new Promise((r) => { const s = window.scrollY, t = performance.now(); const f = (n) => { const k = Math.min(1, (n - t) / ms); const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; window.scrollTo(0, s + dy * e); k < 1 ? requestAnimationFrame(f) : r() }; requestAnimationFrame(f) }), [dy, ms]) };
  const scrollTop = async () => { await page.evaluate(() => window.scrollTo({ top: 0 })) };
  const caption = async (t) => { await page.evaluate((t) => window.__caption && window.__caption(t), t).catch(() => {}) };
  const scene = async (id, fn) => {
    const start = Date.now() / 1000 - t0;
    marks.push({ id, start });
    await caption(text[id]);
    const end = Date.now() + (dur[id] + 0.7) * 1000;
    await fn();
    const left = end - Date.now();
    if (left > 0) await sleep(left);
    console.log('scene', id, 'start', start.toFixed(2), 'overrun', (-left / 1000).toFixed(2));
  };
  const nav = (label) => page.locator('aside nav a', { hasText: label }).first();

  await scene('intro', async () => { await sleep(500) });

  await scene('dash', async () => {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await caption(text.dash);
    await sleep(900);
    const chart = page.locator('.recharts-wrapper').first();
    const b = await chart.boundingBox();
    await move(b.x + b.width * 0.2, b.y + b.height * 0.45, 30);
    for (const k of [0.35, 0.5, 0.65, 0.8, 0.95]) { await move(b.x + b.width * k, b.y + b.height * 0.5, 22); await sleep(350) }
    await to(page.getByRole('button', { name: 'Pagar' }).first(), { steps: 34, pause: 900 });
    await to(page.getByRole('button', { name: 'Cobrar' }).first(), { steps: 20, pause: 900 });
  });

  await scene('kpis', async () => {
    await scrollBy(560, 1600);
    await sleep(300);
    await to(page.locator('a.lift').nth(2), { pause: 700 });
    await scrollBy(560, 1500);
    await sleep(500);
    const bars = page.locator('.recharts-bar-rectangle');
    const n = await bars.count();
    await to(bars.nth(Math.max(0, Math.floor(n / 2) - 2)), { pause: 900 });
    await click(bars.nth(Math.max(0, Math.floor(n / 2) - 2)), { after: 1200 });
  });

  await scene('ventas', async () => {
    await sleep(600);
    const x = page.getByRole('button', { name: 'Quitar filtro de mes' });
    if (await x.count()) await click(x, { after: 700 });
    await click(page.getByRole('tab', { name: /Tablero/ }), { after: 900 });
    const cols = page.locator('div.min-h-\\[220px\\]');
    const src = cols.nth(0).locator('[draggable=true]').first();
    if (await src.count()) {
      const sb = await src.boundingBox(); const tb = await cols.nth(1).boundingBox();
      await move(sb.x + sb.width / 2, sb.y + 30, 26); await sleep(300);
      await page.mouse.down(); await sleep(150);
      await move(sb.x + sb.width / 2 + 40, sb.y + 40, 8);
      await move(tb.x + tb.width / 2, tb.y + 120, 40); await sleep(200);
      await page.mouse.up(); await sleep(900);
    }
  });

  await scene('form', async () => {
    await scrollTop(); await sleep(300);
    await click(page.getByRole('button', { name: 'Nueva venta' }).first(), { after: 700 });
    const d = page.getByRole('dialog');
    await to(d.locator('select:visible').first(), { pause: 400 });
    await d.locator('select:visible').first().selectOption({ label: 'Supermercados El Trébol — Viedma, Río Negro' });
    await sleep(1800);
    await click(d.getByRole('button', { name: 'Siguiente' }), { after: 600 });
    const kgIn = d.locator('input[type=number]:visible').first();
    await click(kgIn, { after: 200 });
    await page.keyboard.type('3000', { delay: 140 });
    await sleep(1200);
    await click(d.getByRole('button', { name: 'Siguiente' }), { after: 1200 });
    await page.keyboard.press('Escape'); await sleep(400);
  });

  await scene('fin', async () => {
    await click(nav('Finanzas'), { after: 1000 });
    await to(page.locator('main button.lift').nth(1), { pause: 800 });
    await scrollBy(430, 1700); await sleep(500);
    await scrollBy(520, 1700); await sleep(300);
  });

  await scene('agenda', async () => {
    await click(nav('Agenda'), { after: 900 });
    const day = page.locator('main .grid-cols-7 button', { hasText: '$' }).nth(3);
    await click(day, { after: 1200 });
    await to(page.getByRole('button', { name: /Registrar (cobro|pago)/ }).first(), { pause: 600 });
  });

  await scene('stock', async () => {
    await click(nav('Stock'), { after: 900 });
    const cards = page.locator('main button.lift');
    for (const i of [0, 3, 4]) await to(cards.nth(i), { pause: 600, steps: 22 });
    await scrollBy(380, 1500);
  });

  await scene('campos', async () => {
    await click(nav('Campos y lotes'), { after: 1000 });
    await to(page.locator('main button.rounded-lg').filter({ hasText: 'L1' }).first(), { pause: 900 });
    await scrollBy(470, 1600); await sleep(300);
    await to(page.locator('main select[aria-label="Estado del lote"]').first(), { pause: 600 });
  });

  await scene('perfil', async () => {
    await click(nav('Clientes'), { after: 900 });
    await click(page.locator('main button.lift', { hasText: 'Distribuidora Del Sur' }).first(), { after: 1100 });
    await scrollBy(300, 1400);
  });

  await scene('stats', async () => {
    await click(nav('Estadísticas'), { after: 1000 });
    await scrollBy(290, 1400); await sleep(300);
    await to(page.locator('main').getByText('Compra-venta de cebolla').first(), { pause: 600 });
  });

  await scene('campo', async () => {
    await click(nav('Modo campo'), { after: 1200 });
    await to(page.getByRole('button', { name: /Registrar cosecha/ }).first(), { pause: 700 });
    await click(page.locator('header [data-tour="theme"]'), { after: 1600 });
  });

  await scene('outro', async () => {
    await page.setContent(card('AgroManager', 'Toda la operación del campo, en un solo lugar', true));
    await caption('');
    await sleep(400);
  });

  await sleep(800);
  await cdp.send('Page.stopScreencast');
  await sleep(300);
  const end = Date.now() / 1000 - t0;
  fs.writeFileSync(path.join(DIR, 'timeline.json'), JSON.stringify({ t0, end, marks, frames }, null, 1));
  console.log('frames', frames.length, 'length', end.toFixed(1));
  await browser.close();
})();
