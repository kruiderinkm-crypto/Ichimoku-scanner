// Laadt scanner.html in Chromium (Playwright) met nagebootste Binance/CoinGecko-antwoorden (geen netwerk) en controleert:
//  - geen consolefouten of paginafouten, desktop en mobiel; geen verzoeken naar andere hosts dan de toegestane
//  - scores in Klimaat, Scanner en Coin gelijk aan js/ichimoku.js op dezelfde candles; BTC/ETH/SOL 1D ook gelijk aan
//    de TradingView-indicator (test/tv_btcusdtp_1d.json, BINANCE:BTCUSDT.P)
//  - sorteren, filters, zoeken, Perfect Storm, bijna sterk/zwak, wissels, dossier (uitspraak, blokken, grafiek), Record
//  - reservebron spot (fapi 451), cache bij herladen (geen nieuwe klines), Bot-link alleen met localStorage
//  - geen woorden als koopsignaal/veilig/gevaarlijk/risk-on/off; "voorspelling" alleen als "geen voorspelling"
// Gebruik: node test/test_scanner_browser.js [--schermafbeelding map]
'use strict';
const fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');
const ROOT = path.join(__dirname, '..');
const V = require(path.join(ROOT, 'js', 'ichimoku.js'));
const A = require(path.join(ROOT, 'js', 'afgeleid.js'));
const fx = require(path.join(__dirname, 'tv_btcusdtp_1d.json'));
const uitMap = process.argv.includes('--schermafbeelding') ? process.argv[process.argv.indexOf('--schermafbeelding') + 1] : null;
if (uitMap) fs.mkdirSync(uitMap, { recursive: true });

let ok = 0, fout = 0;
const check = (naam, v, x) => { if (v) ok++; else { fout++; console.log('FOUT', naam, x === undefined ? '' : JSON.stringify(x).slice(0, 400)); } };

const MS = { '4h': 4 * 36e5, '12h': 12 * 36e5, '1d': 864e5 };
const NU = Date.now();
// TradingView-reeks: index eind = lopende candle. pine_1d[k] = score van de gesloten dag vóór pine_t0 + k dagen.
const pineVoor = idx => fx.pine_1d[(fx.t0 + idx * fx.stap - fx.pine_t0) / fx.stap];
const TV = { BTC: { eind: 199, schaal: 1 }, ETH: { eind: 153, schaal: 0.04 }, SOL: { eind: 130, schaal: 0.002 } };

function zaadReeks(n, zaad, trend) {
  let x = zaad, p = 50 + zaad; const uit = [];
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) { const o = p; p *= 1 + trend + (rnd() - 0.5) * (trend ? 0.004 : 0.05) + (trend ? 0 : Math.sin(i / 13 + zaad) * 0.012); uit.push([o, Math.max(o, p) * 1.004, Math.min(o, p) * 0.996, p]); }
  return uit;
}
// basis = markt zonder USDT (BTC, 1000PEPE, …); geeft rijen zoals Binance (laatste candle loopt nog)
function klines(basis, iv) {
  const ms = MS[iv], open = Math.floor(NU / ms) * ms;
  const sym = basis.replace(/^1000/, '');
  let ohlc;
  if (TV[sym]) { const c = TV[sym]; ohlc = []; for (let i = 0; i <= c.eind; i++) ohlc.push([fx.c[Math.max(0, i - 1)] * c.schaal, fx.h[i] * c.schaal, fx.l[i] * c.schaal, fx.c[i] * c.schaal]); }
  else if (sym === 'UP') ohlc = zaadReeks(301, 3, 0.01);
  else if (sym === 'DOWN') ohlc = zaadReeks(301, 4, -0.01);
  else ohlc = zaadReeks(301, [...sym + iv].reduce((a, c) => a + c.charCodeAt(0), 0), 0);
  const n = ohlc.length;
  return ohlc.map((r, i) => [open - (n - 1 - i) * ms, String(r[0]), String(r[1]), String(r[2]), String(r[3]), '1', open - (n - 2 - i) * ms - 1, '0', 0, '0', '0', '0']).slice(-300);
}
const COINS = [
  ['bitcoin', 'btc', 'Bitcoin', 90000], ['tether', 'usdt', 'Tether', 1], ['ethereum', 'eth', 'Ethereum', 3000], ['solana', 'sol', 'Solana', 150],
  ['pepe', 'pepe', 'Pepe', 0.00001], ['wrapped-bitcoin', 'wbtc', 'Wrapped Bitcoin', 90000], ['omhoog', 'up', 'Omhoog', 2], ['omlaag', 'down', 'Omlaag', 3],
  ['aaa', 'aaa', 'Aaa', 4], ['bbb', 'bbb', 'Bbb', 5], ['ccc', 'ccc', 'Ccc', 6], ['ddd', 'ddd', 'Ddd', 7], ['eee', 'eee', 'Eee', 8], ['fff', 'fff', 'Fff', 9]
];
const FUT = { btc: 'BTC', eth: 'ETH', sol: 'SOL', pepe: '1000PEPE', up: 'UP', down: 'DOWN', aaa: 'AAA', bbb: 'BBB', ccc: 'CCC', ddd: 'DDD', eee: 'EEE', fff: 'FFF' };
const SPOT = { btc: 'BTC', eth: 'ETH', sol: 'SOL', pepe: 'PEPE', up: 'UP', down: 'DOWN', aaa: 'AAA', bbb: 'BBB', ccc: 'CCC', ddd: 'DDD', eee: 'EEE', fff: 'FFF', wbtc: 'WBTC' };

function verwacht(basis, iv) {
  const bars = klines(basis, iv).map(r => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4] }));
  return A.analyse(V.dropOpenBar(bars, MS[iv], NU), MS[iv]);
}
const TFIV = { '1D': '1d', '12H': '12h', '4H': '4h' };

function beoordelingCsv() {
  const r = ['datum,coin,label,rendement_9d,rendement_9d_atr'];
  const d = i => new Date(NU - (12 + (i % 20)) * 864e5).toISOString().slice(0, 10);
  for (let i = 0; i < 40; i++) r.push(`${d(i)},C${i},sterk,${(i % 5 === 0 ? -0.01 : 0.02).toFixed(6)},${(i % 5 === 0 ? -0.5 : 1).toFixed(4)}`);
  for (let i = 0; i < 31; i++) r.push(`${d(i)},N${i},neutraal,0.001000,0.0500`);
  for (let i = 0; i < 5; i++) r.push(`${d(i)},Z${i},zwak,-0.010000,-0.4000`);
  return r.join('\n') + '\n';
}

async function maakPagina(browser, { fapi = true, opties = {}, botUrl = null, record = true } = {}) {
  const ctx = await browser.newContext(opties);
  if (botUrl) await ctx.addInitScript(u => localStorage.setItem('vantage_bot_url', u), botUrl);
  const page = await ctx.newPage();
  const log = { console: [], extern: [], klines: 0, anthropic: 0 };
  page.on('console', m => { if (m.type() === 'error') log.console.push(m.text()); });
  page.on('pageerror', e => log.console.push('pageerror: ' + e.message));
  await page.routeWebSocket(/fstream\.binance\.com|data-stream\.binance\.vision/, ws => {
    setTimeout(() => ws.send(JSON.stringify({ stream: 'btcusdt@miniTicker', data: { e: '24hrMiniTicker', s: 'BTCUSDT', c: '12345.6', o: '12000' } })), 300);
  });
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url());
    const json = (d, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(d) });
    if (u.host === 'vantage.test') {
      if (record && u.pathname === '/record/beoordeling.csv') return route.fulfill({ status: 200, contentType: 'text/csv', body: beoordelingCsv() });
      const f = path.join(ROOT, decodeURIComponent(u.pathname));
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: 'nee' });
      const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv' }[path.extname(f)] || 'application/octet-stream';
      return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(f) });
    }
    if (u.host === 'api.coingecko.com' && u.pathname.endsWith('/coins/markets'))
      return json(COINS.map(([id, symbol, name, p]) => ({ id, symbol, name, current_price: p, price_change_percentage_24h: 1.5, market_cap: 1e9 })));
    if (u.host === 'api.coingecko.com' && u.pathname.endsWith('/global'))
      return json({ data: { market_cap_percentage: { btc: 56.2 }, total_market_cap: { usd: 3.1e12 }, total_volume: { usd: 1.2e11 } } });
    if (u.host === 'api.alternative.me') return json({ data: [{ value: '41', value_classification: 'Fear', timestamp: String(Math.floor(NU / 1000)) }] });
    if (u.host === 'fapi.binance.com') {
      if (!fapi) return json({ code: 0, msg: 'Service unavailable from a restricted location' }, 451);
      if (u.pathname.endsWith('/exchangeInfo')) return json({ symbols: Object.values(FUT).map(b => ({ symbol: b + 'USDT', status: 'TRADING', quoteAsset: 'USDT', contractType: 'PERPETUAL' })) });
      if (u.pathname.endsWith('/klines')) { log.klines++; return json(klines(u.searchParams.get('symbol').replace(/USDT$/, ''), u.searchParams.get('interval'))); }
    }
    if (u.host === 'data-api.binance.vision') {
      if (u.pathname.endsWith('/exchangeInfo')) return json({ symbols: Object.values(SPOT).map(b => ({ symbol: b + 'USDT', status: 'TRADING', quoteAsset: 'USDT' })) });
      if (u.pathname.endsWith('/klines')) { log.klines++; return json(klines(u.searchParams.get('symbol').replace(/USDT$/, ''), u.searchParams.get('interval'))); }
      if (u.pathname.endsWith('/ticker/price')) return json([]);
    }
    if (u.host.includes('anthropic')) log.anthropic++;
    log.extern.push(u.href);
    return route.abort();
  });
  return { ctx, page, log };
}

const wachtGeladen = page => page.waitForFunction(() => {
  const s = window.VantageData && window.VantageData.staat;
  return s && s.coins.length && ['1D', '12H', '4H'].every(k => s.versheid.tf[k]) && !document.querySelector('#status').textContent;
}, null, { timeout: 30000 });

const VERBODEN = /koopsignaal|veilig|gevaarlijk|risk[- ]?on|risk[- ]?off/i;
async function controleerWoorden(page, naam) {
  const t = await page.evaluate(() => document.body.innerText);
  check('verboden woorden ' + naam, !VERBODEN.test(t), (t.match(VERBODEN) || [])[0]);
  const vp = t.match(/.{0,12}voorspel\w*/gi) || [];
  check('"voorspelling" alleen als "geen voorspelling" ' + naam, vp.every(x => /geen voorspelling/i.test(x)), vp);
}
const schot = async (page, naam) => { if (uitMap) await page.screenshot({ path: path.join(uitMap, naam + '.png'), fullPage: true }); };

(async () => {
  const browser = await chromium.launch();

  // ── 1. Desktop, fapi ─────────────────────────────────────────────────────
  {
    const { ctx, page, log } = await maakPagina(browser, { opties: { viewport: { width: 1400, height: 950 } } });
    await page.goto('http://vantage.test/scanner.html');
    await wachtGeladen(page);
    await page.waitForTimeout(300);

    // TradingView: de verwachte scores van BTC/ETH/SOL 1D zijn de Pine-waarden
    for (const [s, c] of Object.entries(TV)) {
      const e = verwacht(s, '1d');
      check('Pine = module ' + s, Math.abs(e.score - pineVoor(c.eind)) < 1e-6, { s, js: e.score, pine: pineVoor(c.eind) });
    }
    // Klimaat: BTC-vakken
    const btc = await page.$$eval('#btc-vakken .tfvak .getal', els => els.map(e => e.textContent.trim()));
    check('BTC-vakken', JSON.stringify(btc) === JSON.stringify(['1D', '12H', '4H'].map(k => String(Math.round(verwacht('BTC', TFIV[k]).score)))), btc);
    // breadth narekenen
    const markten = COINS.filter(c => FUT[c[1]]).map(c => FUT[c[1]]);
    const b = A.breadth(markten.map(m => { const x = verwacht(m, '1d'), r = x.reeks; return { nu: x.label, terug7: V.label(r[r.length - 8].score) }; }));
    const bTekst = await page.textContent('#breadth');
    check('breadth sterk', bTekst.includes(Math.round(b.sterk) + '%') && bTekst.includes(Math.round(b.zwak) + '%'), { bTekst, b });
    const zinnen = await page.$$eval('#brief > p', els => els.length);
    check('brief 3–4 zinnen', zinnen >= 3 && zinnen <= 4, zinnen);
    await page.click('#brief summary');
    check('brief regels', (await page.$$('#brief .regels tr')).length >= 3);
    check('markt', (await page.textContent('#markt')).includes('56,2%'));
    check('kalender', (await page.$('#kalender p, #kalender .lijst')) !== null);
    await controleerWoorden(page, 'klimaat');
    await schot(page, 'desktop_klimaat');

    // Scanner
    await page.click('#knop-scanner');
    const rijen = await page.$$eval('#coinlijst .coinrij', els => els.map(e => ({ id: e.dataset.coin, cel: [...e.querySelectorAll('.cel')].map(c => c.firstChild.textContent.trim()) })));
    check('aantal rijen (zonder stablecoin en zonder markt)', rijen.length === 12, rijen.length);
    let gelijk = true;
    for (const r of rijen) {
      const c = COINS.find(x => x[0] === r.id), m = FUT[c[1]];
      const e = ['1D', '12H', '4H'].map(k => String(Math.round(verwacht(m, TFIV[k]).score)));
      if (JSON.stringify(e) !== JSON.stringify(r.cel)) { gelijk = false; console.log('  afwijking', r, e); }
    }
    check('scores in de lijst = module', gelijk);
    check('standaard gesorteerd op 1D aflopend', rijen.every((r, i) => i === 0 || +rijen[i - 1].cel[0] >= +r.cel[0]));
    await page.click('#sort-12H');
    const r12 = await page.$$eval('#coinlijst .coinrij', els => els.map(e => +e.querySelectorAll('.cel')[1].firstChild.textContent));
    check('sorteren op 12H', r12.every((v, i) => i === 0 || r12[i - 1] >= v), r12);
    await page.click('#sort-12H');
    const r12b = await page.$$eval('#coinlijst .coinrij', els => els.map(e => +e.querySelectorAll('.cel')[1].firstChild.textContent));
    check('sorteren op 12H oplopend', r12b.every((v, i) => i === 0 || r12b[i - 1] <= v), r12b);
    await page.click('#sort-1D');
    await page.click('[data-filter="storm"]');
    const storm = await page.$$eval('#coinlijst .coinrij', els => els.map(e => e.dataset.coin));
    const psVerwacht = COINS.filter(c => FUT[c[1]] && A.perfectStorm(verwacht(FUT[c[1]], '1d').label, verwacht(FUT[c[1]], '12h').label, verwacht(FUT[c[1]], '4h').label)).map(c => c[0]).sort();
    check('Perfect Storm-filter', JSON.stringify(storm.slice().sort()) === JSON.stringify(psVerwacht) && storm.includes('omhoog') && storm.includes('omlaag'), { storm, psVerwacht });
    check('PS-markering', (await page.$$('#coinlijst .pill.storm')).length === psVerwacht.length);
    check('PS bearish', (await page.$$('#coinlijst .coinrij[data-coin="omlaag"] .pill.storm.bearish')).length === 1);
    await page.click('[data-filter="sterk"]');
    const sterk = await page.$$eval('#coinlijst .coinrij', els => els.map(e => e.querySelector('.cel small').textContent));
    check('filter sterk', sterk.length > 0 && sterk.every(t => t.startsWith('STERK')), sterk);
    await page.click('[data-filter="alles"]');
    await page.fill('#zoek', 'eth');
    check('zoeken', JSON.stringify(await page.$$eval('#coinlijst .coinrij', els => els.map(e => e.dataset.coin))) === '["ethereum"]');
    await page.fill('#zoek', '');
    // bijna sterk/zwak: zelfde aantal als de module
    let nBijna = 0;
    for (const m of markten) for (const k of ['1D', '12H', '4H']) { const x = verwacht(m, TFIV[k]); nBijna += (x.bijna.sterk.length ? 1 : 0) + (x.bijna.zwak.length ? 1 : 0); }
    const bijnaTekst = await page.textContent('#bijna');
    check('bijna-blok', nBijna === 0 ? /Geen coins/.test(bijnaTekst) : (await page.$$('#bijna li')).length === Math.min(8, nBijna), { nBijna, bijnaTekst: bijnaTekst.slice(0, 200) });
    let nWissels = 0;
    for (const m of markten) for (const k of ['1D', '12H', '4H']) nWissels += verwacht(m, TFIV[k]).wissels.filter(w => w.t >= NU - 30 * 864e5).length;
    const wisselsLi = await page.$$eval('#wissels li', els => els.length);
    check('wissels-feed', nWissels > 0 && wisselsLi > 0 && wisselsLi <= nWissels, { nWissels, wisselsLi });
    check('zonder markt vermeld', (await page.textContent('#zonder-markt')).includes('WBTC'));
    // live prijs via WebSocket
    await page.waitForFunction(() => /12\.345/.test(document.querySelector('[data-prijs="bitcoin"]').textContent), null, { timeout: 5000 }).then(() => check('live prijs', true), () => check('live prijs', false));
    await controleerWoorden(page, 'scanner');
    await schot(page, 'desktop_scanner');

    // Coin-dossier ETH (TradingView-score met deel-kumo)
    await page.click('#coinlijst .coinrij[data-coin="ethereum"]');
    await page.waitForSelector('#dossier svg.grafiek', { timeout: 15000 });
    const eth = verwacht('ETH', '1d');
    check('adres', (await page.evaluate(() => location.hash)) === '#coin/ethereum');
    check('uitspraak score', (await page.textContent('.uitspraak .getal')).trim() === String(Math.round(eth.score)));
    check('uitspraak label', (await page.textContent('.uitspraak .woord')).trim() === eth.label);
    check('uitspraak zin', (await page.textContent('.uitspraak .zin')).trim() === A.zin(eth.punt));
    check('feiten 2×2', (await page.$$('.uitspraak .feiten > div')).length === 4);
    check('drie lezingen + sparklines', (await page.$$('.lezing-rij')).length === 3 && (await page.$$('.lezing-rij svg.spark')).length === 3);
    check('waarom-tabel', (await page.$$('.onderdelen tr')).length === 7);
    const pts = await page.$$eval('.onderdelen td.pt', els => els.map(e => e.textContent.trim()));
    check('punten per onderdeel', A.ONDERDELEN.every((k, i) => pts[i] === (eth.punten[k] > 0 ? '+' : '') + eth.punten[k].toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), pts);
    const tvLink = await page.getAttribute('a[href*="tradingview.com/chart"]', 'href');
    check('TradingView-link', tvLink.includes('BINANCE%3AETHUSDT.P'), tvLink);
    const dossierTekst = await page.textContent('#dossier');
    check('blokken', ['Wat bevestigt het', 'Volgende wissel', 'Kumo Walk', 'RSI-divergentie'].every(t => dossierTekst.includes(t)));
    check('breekniveau of uitleg', /Een slot (onder|boven)|Ook bij een slot|geen slot/.test(dossierTekst));
    await controleerWoorden(page, 'coin');
    await schot(page, 'desktop_coin');
    // TF-keuze en 1000PEPE
    await page.click('[data-dossiertf="4H"]');
    check('dossier 4H', (await page.textContent('#dossier h2')).length > 0 && (await page.textContent('#dossier')).includes('Ichimoku 4H'));
    await page.evaluate(() => window.VantageApp.openCoin('pepe'));
    await page.waitForSelector('#dossier svg.grafiek', { timeout: 15000 });
    check('1000PEPE TradingView', (await page.getAttribute('a[href*="tradingview.com/chart"]', 'href')).includes('1000PEPEUSDT.P'));
    // Tegenstrijdig: waarschuwing als een onderdeel tegen het label ingaat (bij deze data: alleen controleren dat het klopt)
    for (const id of ['bitcoin', 'ethereum', 'solana', 'aaa', 'bbb', 'ccc']) {
      await page.evaluate(i => window.VantageApp.openCoin(i), id);
      await page.waitForSelector('.uitspraak', { timeout: 15000 });
      const m = FUT[COINS.find(x => x[0] === id)[1]], x = verwacht(m, '1d');
      check('tegenstrijdig ' + id, ((await page.$('.uitspraak .waarschuwing')) !== null) === (x.tegen.length > 0));
    }

    // Record
    await page.click('#knop-record');
    await page.waitForSelector('#record-stats table');
    await page.click('[data-periode="alles"]');
    const rec = await page.$$eval('#record-stats tbody tr', els => els.map(e => e.innerText));
    check('record sterk', /40/.test(rec[0]) && rec[0].includes('+1,40%') && rec[0].includes('80%'), rec[0]);
    check('record neutraal', /31/.test(rec[1]) && !/te weinig/.test(rec[1]), rec[1]);
    check('record zwak te weinig', /te weinig data/.test(rec[2]), rec[2]);
    check('record bron', (await page.textContent('#record-stats')).includes('binance-spot-vision'));
    await controleerWoorden(page, 'record');
    await schot(page, 'desktop_record');

    // Bot-link verborgen
    check('Bot verborgen', await page.$eval('#bot-link', e => e.classList.contains('verborgen')));
    // Herladen: analyses uit de cache, geen nieuwe klines
    const voor = log.klines;
    await page.goto('http://vantage.test/scanner.html#scanner');
    await wachtGeladen(page);
    check('cache bij herladen', log.klines === voor, { voor, na: log.klines });
    check('voettekst', (await page.textContent('.voet')).includes('Beschrijving van de structuur, geen voorspelling.') && /1D gesloten .* · laatste fetch/.test(await page.textContent('#bronnen')));
    check('geen consolefouten (desktop)', log.console.length === 0, log.console);
    check('geen externe verzoeken', log.extern.length === 0, log.extern);
    check('geen anthropic', log.anthropic === 0);
    await ctx.close();
  }

  // ── 2. Mobiel, fapi geblokkeerd (451): spot ──────────────────────────────
  {
    const { ctx, page, log } = await maakPagina(browser, { fapi: false, opties: { ...devices['iPhone 13'] } });
    await page.goto('http://vantage.test/scanner.html');
    await wachtGeladen(page);
    check('spot-bron in voettekst', (await page.textContent('#bronnen')).includes('Binance spot'));
    const breed = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check('mobiel klimaat past', await breed());
    await schot(page, 'mobiel_klimaat');
    await page.click('#knop-scanner');
    check('mobiel scanner past', await breed());
    const n = await page.$$eval('#coinlijst .coinrij', els => els.length);
    check('spot: ook WBTC (staat op spot)', n === 13, n);
    const pepe = await page.$eval('#coinlijst .coinrij[data-coin="pepe"] .cel', e => e.firstChild.textContent.trim());
    check('spot PEPE', pepe === String(Math.round(verwacht('PEPE', '1d').score)), pepe);
    await schot(page, 'mobiel_scanner');
    await page.click('#coinlijst .coinrij[data-coin="solana"]');
    await page.waitForSelector('#dossier svg.grafiek', { timeout: 15000 });
    check('mobiel coin past', await breed());
    check('SOL 130 candles = Pine', (await page.textContent('.uitspraak .getal')).trim() === String(Math.round(pineVoor(TV.SOL.eind))));
    await schot(page, 'mobiel_coin');
    await page.click('#knop-record');
    await page.waitForSelector('#record-stats table');
    check('mobiel record past', await breed());
    await schot(page, 'mobiel_record');
    check('tabbalk zichtbaar', await page.isVisible('#tabbalk'));
    // De browser meldt een HTTP-weigering altijd als netwerkfout in de console; dat is hier de bedoeling (fapi 451).
    const andere = log.console.filter(m => m.indexOf('status of 451') < 0);
    check('geen consolefouten (mobiel, behalve de verwachte 451)', andere.length === 0, log.console);
    check('geen externe verzoeken (mobiel)', log.extern.filter(u => !u.includes('fapi.binance.com')).length === 0, log.extern);
    await ctx.close();
  }

  // ── 3. Bot-link met localStorage, en een ongeldige URL ───────────────────
  {
    const { ctx, page } = await maakPagina(browser, { botUrl: 'https://bot.voorbeeld.ts.net/' });
    await page.goto('http://vantage.test/scanner.html');
    check('Bot zichtbaar', !(await page.$eval('#bot-link', e => e.classList.contains('verborgen'))) && (await page.getAttribute('#bot-link', 'href')) === 'https://bot.voorbeeld.ts.net/');
    await ctx.close();
    const t2 = await maakPagina(browser, { botUrl: 'javascript:alert(1)' });
    await t2.page.goto('http://vantage.test/scanner.html');
    check('Bot javascript-URL geweigerd', await t2.page.$eval('#bot-link', e => e.classList.contains('verborgen')));
    await t2.ctx.close();
  }

  await browser.close();
  console.log(`test_scanner_browser: ${ok} controles geslaagd, ${fout} fouten`);
  process.exitCode = fout ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
