// Laadt scanner.html offline in Chromium (Playwright) met nagebootste API-antwoorden en controleert:
//  - geen consolefouten / paginafouten
//  - de structuurscores 4H/12H/1D in de coinlijst zijn gelijk aan js/ichimoku.js op dezelfde candles,
//    en voor BTC/ETH/SOL gelijk aan de TradingView-indicator (test/tv_btcusdtp_1d.json, BINANCE:BTCUSDT.P 1D)
//  - geen verzoeken naar api.anthropic.com, Bot-tab verborgen zonder localStorage['vantage_bot_url']
// Gebruik: node test/test_scanner_browser.js [--schermafbeelding map]
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const V = require(path.join(ROOT, 'js', 'ichimoku.js'));
const fx = require(path.join(__dirname, 'tv_btcusdtp_1d.json'));
const uit = process.argv.includes('--schermafbeelding') ? process.argv[process.argv.indexOf('--schermafbeelding') + 1] : null;

// Per coin: welk deel van de TradingView-reeks (laatste index = lopende candle) en de verwachte score volgens de Pine-indicator.
// pine_1d[k] is de score van de gesloten dag vóór pine_t0 + k dagen.
const pineVoor = idx => { const t = fx.t0 + idx * fx.stap; const k = (t - fx.pine_t0) / fx.stap; return fx.pine_1d[k]; };
const COINS = {
  BTC: { id: 'bitcoin', eind: 199, schaal: 1 },        // laatste gesloten dag = 2026-12-07
  ETH: { id: 'ethereum', eind: 153, schaal: 0.04 },     // gesloten t/m 2026-10-20: score met deel-kumo (C1 fractioneel)
  SOL: { id: 'solana', eind: 130, schaal: 0.002 },      // precies 130 gesloten candles
};
for (const c of Object.values(COINS)) c.pine = pineVoor(c.eind);
const IV_MS = { '1h': 36e5, '4h': 4 * 36e5, '12h': 12 * 36e5, '1d': 864e5, '3d': 3 * 864e5, '1w': 7 * 864e5 };
function klines(sym, iv, limit, nu) {
  const c = COINS[sym.replace(/USDT$/, '')]; if (!c) return null;
  const ms = IV_MS[iv] || 36e5, start = Math.floor(nu / ms) * ms - c.eind * ms;   // laatste candle loopt nog
  const rows = [];
  for (let i = 0; i <= c.eind; i++) { const s = c.schaal; rows.push([start + i * ms, String(fx.c[Math.max(0, i - 1)] * s), String(fx.h[i] * s), String(fx.l[i] * s), String(fx.c[i] * s), '1000', start + (i + 1) * ms - 1, '0', 0, '0', '0', '0']); }
  return rows.slice(-Math.min(limit || 500, 1500));
}
function verwacht(sym, nu) {
  const rows = klines(sym + 'USDT', '1d', 1500, nu);
  const bars = rows.map(r => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4] }));
  return V.latest(V.dropOpenBar(bars, V.TF_MS['1D'], nu)).score;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const fouten = [], anthropic = [], geblokt = new Set();
  page.on('console', m => { if (m.type() === 'error') fouten.push('console: ' + m.text()); });
  page.on('pageerror', e => fouten.push('pagina: ' + e.message));
  await page.route('**/*', async route => {
    const u = new URL(route.request().url()), nu = Date.now();
    if (u.hostname === 'vantage.test') {
      const f = path.join(ROOT, decodeURIComponent(u.pathname.replace(/^\/+/, '')) || 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
      const type = f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'application/javascript' : 'application/octet-stream';
      return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(f) });
    }
    if (u.hostname === 'api.anthropic.com') { anthropic.push(u.href); return route.abort(); }
    const json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (u.hostname === 'api.coingecko.com' && u.pathname.endsWith('/coins/markets'))
      return json(Object.entries(COINS).map(([s, c], i) => ({ id: c.id, symbol: s.toLowerCase(), name: c.id[0].toUpperCase() + c.id.slice(1), image: '', current_price: fx.c[c.eind] * c.schaal, price_change_percentage_24h: 1.2, market_cap: 1e9 * (3 - i), total_volume: 1e8 })));
    if ((u.hostname === 'api.binance.com' || u.hostname === 'fapi.binance.com') && u.pathname.endsWith('/klines')) {
      const r = klines(u.searchParams.get('symbol'), u.searchParams.get('interval'), +u.searchParams.get('limit'), nu);
      return r ? json(r) : route.fulfill({ status: 400, contentType: 'application/json', body: '{"code":-1121,"msg":"Invalid symbol."}' });
    }
    if (u.hostname === 'api.binance.com' && u.pathname.includes('/ticker')) return json([]);
    if (u.hostname === 'fapi.binance.com') return json([]);
    geblokt.add(u.hostname); return route.abort();
  });
  if (process.env.BOT_URL) await page.addInitScript(v => localStorage.setItem('vantage_bot_url', v), process.env.BOT_URL);
  await page.goto('http://vantage.test/scanner.html');
  await page.waitForFunction(() => typeof DATA !== 'undefined' && DATA.length >= 3, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const nu = Date.now();
  const gezien = await page.evaluate(() => DATA.map(d => ({ sym: d.symbol.toUpperCase(), vs: d.vs ? Object.fromEntries(Object.entries(d.vs).map(([k, v]) => [k, v && v.score])) : null })));
  const lijst = await page.$$eval('#coinList .coin-row', rows => rows.map(r => ({ id: r.dataset.id, scores: [...r.querySelectorAll('[data-vs]')].map(e => e.dataset.vs + '=' + e.textContent.trim()) })));
  let ok = true;
  for (const [sym, c] of Object.entries(COINS)) {
    const g = gezien.find(x => x.sym === sym), js = verwacht(sym, nu);
    const regel = `${sym}: Pine ${c.pine.toFixed(2)} · JS ${js.toFixed(2)} · scanner ${g && g.vs ? ['4H', '12H', '1D'].map(k => k + ' ' + (g.vs[k] == null ? '–' : g.vs[k].toFixed(2))).join(' ') : 'geen'}`;
    const goed = g && g.vs && ['4H', '12H', '1D'].every(k => Math.abs(g.vs[k] - js) < 1e-9) && Math.abs(js - c.pine) < 1e-9;
    if (!goed) ok = false; console.log((goed ? 'OK   ' : 'FOUT ') + regel);
  }
  console.log('Coinlijst:', JSON.stringify(lijst));
  if (lijst.length < 3 || lijst.some(r => r.scores.length !== 3)) { ok = false; console.log('FOUT coinlijst toont niet drie scores per coin'); }
  // sorteren op 1D (hoog → laag) en zoeken
  await page.click('.vs-kop [data-sort="vs1D"]');
  const volgorde = await page.$$eval('#coinList .coin-row', rows => rows.map(r => r.dataset.id).join(','));
  const okSort = volgorde === 'solana,ethereum,bitcoin';
  if (!okSort) ok = false; console.log((okSort ? 'OK   ' : 'FOUT ') + 'sorteren op 1D: ' + volgorde);
  await page.fill('#coinSearch', 'eth');
  const zichtbaar = await page.$$eval('#coinList .coin-row', rows => rows.filter(r => r.style.display !== 'none').map(r => r.dataset.id).join(','));
  await page.fill('#coinSearch', '');
  const okZoek = zichtbaar === 'ethereum';
  if (!okZoek) ok = false; console.log((okZoek ? 'OK   ' : 'FOUT ') + 'zoeken "eth": ' + zichtbaar);
  // detailpaneel
  await page.click('#coinList .coin-row[data-id="ethereum"]');
  await page.waitForTimeout(500);
  const detail = await page.$eval('#detailScores', e => e.innerText).catch(() => '');
  const okDetail = /C1/.test(detail) && /C6/.test(detail) && /kijun/i.test(detail) && /geen koopsignaal/i.test(detail);
  if (!okDetail) ok = false; console.log((okDetail ? 'OK   ' : 'FOUT ') + 'detailpaneel met opbouw C1–C6, kijunafstand en disclaimer');
  // overige tabbladen openen (bestaande features moeten blijven werken)
  for (const tab of ['signals', 'reversal', 'bubbles', 'funding', 'portfolio', 'scanner']) {
    await page.evaluate(t => switchTab(t, [...document.querySelectorAll('.sidebar-nav .tab-btn')].find(b => (b.getAttribute('onclick') || '').includes("'" + t + "'"))), tab);
    await page.waitForTimeout(400);
  }
  const signalen = await page.evaluate(() => ({ flagship: FLAGSHIP_SIGNALS.length, reversal: REVERSAL_SIGNALS.length }));
  console.log('INFO tabbladen geopend; Signals ' + signalen.flagship + ', Reversal ' + signalen.reversal);
  const botZichtbaar = await page.$eval('#botTab', e => getComputedStyle(e).display !== 'none').catch(() => null);
  const verwachtBot = !!process.env.BOT_URL;
  if (botZichtbaar !== verwachtBot) ok = false; console.log((botZichtbaar === verwachtBot ? 'OK   ' : 'FOUT ') + `Bot-tab ${botZichtbaar ? 'zichtbaar' : 'verborgen'} (vantage_bot_url ${verwachtBot ? 'gezet' : 'niet gezet'})`);
  if (anthropic.length) { ok = false; console.log('FOUT verzoeken naar api.anthropic.com: ' + anthropic.length); } else console.log('OK   geen verzoeken naar api.anthropic.com');
  const echteFouten = fouten.filter(f => !/net::ERR_FAILED|Failed to load resource|ERR_BLOCKED/.test(f));
  if (echteFouten.length) { ok = false; console.log('FOUT consolefouten:\n  ' + echteFouten.join('\n  ')); } else console.log('OK   geen consolefouten (geblokkeerde externe hosts: ' + [...geblokt].join(', ') + ')');
  if (uit) {
    fs.mkdirSync(uit, { recursive: true });
    await page.screenshot({ path: path.join(uit, 'desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(uit, 'mobiel_detail.png') });
    await page.evaluate(() => typeof sluitDetail === 'function' && sluitDetail());
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(uit, 'mobiel_lijst.png') });
  }
  await browser.close();
  console.log(ok ? '\nALLES IN ORDE' : '\nNIET IN ORDE');
  process.exitCode = ok ? 0 : 1;
})().catch(e => { console.error(e); process.exit(1); });
