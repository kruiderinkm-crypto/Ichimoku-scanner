// Tests voor js/afgeleid.js en js/coinlijst.js. Gebruik: node test/test_afgeleid.js
// Waar het kan, rekent de test onafhankelijk na (eigen lussen) in plaats van de module te herhalen.
'use strict';
const path = require('path');
const V = require(path.join(__dirname, '..', 'js', 'ichimoku.js'));
const A = require(path.join(__dirname, '..', 'js', 'afgeleid.js'));
const L = require(path.join(__dirname, '..', 'js', 'coinlijst.js'));
const f = require(path.join(__dirname, 'tv_btcusdtp_1d.json'));

let ok = 0, fout = 0;
function check(naam, voorwaarde, extra) {
  if (voorwaarde) ok++; else { fout++; console.log('FOUT', naam, extra === undefined ? '' : JSON.stringify(extra)); }
}
const gelijk = (a, b, e = 1e-9) => Math.abs(a - b) < e;
const DAG = 86400e3;
const echt = f.c.map((c, i) => ({ t: (f.t0 + i * f.stap) * 1000, o: i ? f.c[i - 1] : c, h: f.h[i], l: f.l[i], c }));

// Pseudo-willekeurige reeks (vast zaadje) voor meer gevallen
function reeks(n, zaad, start = 100) {
  let x = zaad, p = start; const uit = [];
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) {
    const o = p; p = Math.max(1, p * (1 + (rnd() - 0.5) * 0.06 + Math.sin(i / 17 + zaad) * 0.01));
    uit.push({ t: i * DAG, o, h: Math.max(o, p) * (1 + rnd() * 0.02), l: Math.min(o, p) * (1 - rnd() * 0.02), c: p });
  }
  return uit;
}
const reeksen = [echt].concat([1, 2, 3, 4, 5, 6, 7, 8].map(z => reeks(220, z)));
const punt = a => { const p = { C1: a[0], C2: a[1], C3: a[2], C4: a[3], C5: a[4], C6: a[5] }; p.score = V.scoreOf(p); return p; };

// ── Perfect Storm
check('storm bullish', A.perfectStorm('sterk', 'sterk', 'sterk') === 'bullish');
check('storm bearish', A.perfectStorm('zwak', 'zwak', 'zwak') === 'bearish');
check('storm geen', A.perfectStorm('sterk', 'sterk', 'neutraal') === null && A.perfectStorm('zwak', 'sterk', 'zwak') === null);

// ── Bijna sterk / zwak
{
  const p = punt([1, 1, 0, 0, 0, -1]);                   // 58,33 neutraal
  const b = A.bijna(p);
  check('bijna sterk onderdelen', b.sterk.map(x => x.onderdeel).join() === 'C6,C3,C4,C5', b.sterk);
  check('bijna sterk score C6', gelijk(b.sterk[0].nieuweScore, 75));
  check('bijna zwak leeg', b.zwak.length === 0, b.zwak);
  const q = punt([-1, 0, -1, 0, 0, 1]);                  // 41,67 neutraal
  const z = A.bijna(q);
  check('bijna zwak C6 eerst', z.zwak[0].onderdeel === 'C6' && gelijk(z.zwak[0].nieuweScore, 25), z.zwak);
  check('bijna zwak alle', z.zwak.map(x => x.onderdeel).join() === 'C6,C2,C4,C5', z.zwak);
  check('bijna niet bij sterk', A.bijna(punt([1, 1, 1, 1, 0, 0])).sterk.length === 0);
  // controle tegen brute kracht op echte punten
  for (const bars of reeksen) for (const p2 of V.scores(bars).slice(-60)) {
    if (p2.score !== p2.score) continue;
    const r = A.bijna(p2), neutraal = V.label(p2.score) === 'neutraal';
    for (const k of A.ONDERDELEN) {
      const omhoog = neutraal && p2[k] < 1 && V.scoreOf({ ...p2, [k]: 1 }) >= 65;
      const omlaag = neutraal && p2[k] > -1 && V.scoreOf({ ...p2, [k]: -1 }) <= 35;
      if (omhoog !== r.sterk.some(x => x.onderdeel === k) || omlaag !== r.zwak.some(x => x.onderdeel === k)) { check('bijna brute', false, { k, p2 }); }
    }
  }
}

// ── Tegenstrijdig
check('tegen sterk', A.tegenstrijdig(punt([1, 1, 1, 1, 1, -1])).map(x => x.onderdeel).join() === 'C6');
check('tegen zwak', A.tegenstrijdig(punt([-1, 1, -1, -1, -1, -1])).map(x => x.onderdeel).join() === 'C2');
check('tegen neutraal leeg', A.tegenstrijdig(punt([1, -1, 1, -1, 0, 0])).length === 0);
check('tegen C1 in wolk telt niet', A.tegenstrijdig(punt([-0.4, 1, 1, 1, 1, 1])).length === 0);

// ── Leeftijd en wissels
{
  const r = [NaN, 40, 50, 70, 80, 90].map((s, i) => ({ t: i, score: s }));
  const l = A.leeftijd(r);
  check('leeftijd 3', l.candles === 3 && !l.minstens && l.label === 'sterk', l);
  const l2 = A.leeftijd([NaN, 70, 71].map((s, i) => ({ t: i, score: s })));
  check('leeftijd minstens', l2.candles === 2 && l2.minstens, l2);
  const w = A.labelWissels([10, 40, 50, 70, 80, 30].map((s, i) => ({ t: i, score: s })));
  check('wissels', JSON.stringify(w.map(x => [x.t, x.van, x.naar])) === JSON.stringify([[1, 'zwak', 'neutraal'], [3, 'neutraal', 'sterk'], [5, 'sterk', 'zwak']]), w);
  for (const bars of reeksen) {
    const s = V.scores(bars), lt = A.leeftijd(s), n = s.length;
    let k = 0; while (k < n && V.label(s[n - 1 - k].score) === V.label(s[n - 1].score) && s[n - 1 - k].score === s[n - 1 - k].score) k++;
    check('leeftijd brute', lt.candles === k, { lt, k });
  }
}

// ── Volgende wissel: onafhankelijk narekenen (chikou-countdown en tenkan/kijun met eigen Donchian)
{
  const don = (b, i, len) => { let hi = -Infinity, lo = Infinity; for (let j = i - len + 1; j <= i; j++) { hi = Math.max(hi, b[j].h); lo = Math.min(lo, b[j].l); } return (hi + lo) / 2; };
  const sgn = x => (x > 0 ? 1 : x < 0 ? -1 : 0);
  let getest = 0;
  for (const bars of reeksen) {
    for (let eind = 150; eind <= bars.length; eind += 7) {
      const b = bars.slice(0, eind), n = b.length, c = b[n - 1].c;
      const w = A.volgendeWissel(b, DAG);
      // C3: slot blijft c; chikou vergelijkt met slot van 25 candles eerder
      const c3nu = sgn(c - b[n - 1 - 25].c);
      let k3 = null; for (let j = 1; j <= 24; j++) if (sgn(c - b[n - 1 - 25 + j].c) !== c3nu) { k3 = j; break; }
      check('C3 countdown', (w.per.C3 && w.per.C3.bars) === (k3 === null ? undefined : k3) || (w.per.C3 === null && k3 === null), { eind, w: w.per.C3, k3 });
      // C2 en C5 met verlengde reeks
      const ext = b.slice(); for (let j = 1; j <= 24; j++) ext.push({ t: 0, o: c, h: c, l: c, c });
      const c2 = i => sgn(don(ext, i, 9) - don(ext, i, 26));
      const c5 = i => sgn((don(ext, i, 9) + don(ext, i, 26)) / 2 - don(ext, i, 52));
      let k2 = null, k5 = null;
      for (let j = 1; j <= 24; j++) { if (k2 === null && c2(n - 1 + j) !== c2(n - 1)) k2 = j; if (k5 === null && c5(n - 1 + j) !== c5(n - 1)) k5 = j; }
      check('C2 wissel', (w.per.C2 ? w.per.C2.bars : null) === k2, { eind, w: w.per.C2, k2 });
      check('C5 wissel', (w.per.C5 ? w.per.C5.bars : null) === k5, { eind, w: w.per.C5, k5 });
      const min = [k2, k3, k5].filter(x => x !== null);
      check('eerste wissel', (w.eerste ? w.eerste.bars : null) === (min.length ? Math.min(...min) : null));
      getest++;
    }
  }
  check('wissel getest', getest > 50, getest);
}

// ── Kumo twist: eerste candle (1–25 vooruit) waar Senkou A/B van de getekende kumo wisselen
{
  for (const bars of reeksen) {
    const n = bars.length, tw = A.kumoTwist(bars, DAG), { sa, sb } = V.lines(bars);
    const s0 = Math.sign(sa[n - 1 - 25] - sb[n - 1 - 25]);
    let k = null; for (let j = 1; j <= 25; j++) { const s = Math.sign(sa[n - 1 - 25 + j] - sb[n - 1 - 25 + j]); if (s && s !== s0) { k = j; break; } }
    check('twist', (tw ? tw.over : null) === k, { tw, k });
    if (tw) check('twist tijd', tw.t === bars[n - 1].t + tw.over * DAG);
  }
}

// ── Kumo-stand en Kumo Walk
{
  for (const bars of reeksen) {
    const comp = V.components(bars), n = bars.length, st = A.kumoStand(bars), w = A.kumoWalk(bars);
    const c = bars[n - 1].c, p = comp[n - 1];
    check('kumo positie', st.positie === (c > p.kumoBoven ? 'boven' : c < p.kumoOnder ? 'onder' : 'in'));
    check('kumo dik', st.dik === (st.dikteATR >= 1));
    let k = 0; const r = c > p.kumoBoven ? 1 : c < p.kumoOnder ? -1 : 0;
    if (r) for (let i = n - 1; i >= 0 && comp[i].kumoBoven === comp[i].kumoBoven; i--) { if (r > 0 ? bars[i].c > comp[i].kumoBoven : bars[i].c < comp[i].kumoOnder) k++; else break; }
    check('kumo walk', w.candles === k && w.richting === (r > 0 ? 'boven' : r < 0 ? 'onder' : null), { w, k });
  }
}

// ── RSI: vergelijken met de oude implementatie uit scanner.html (calcRSI, Wilder 14)
{
  const oud = (c, period) => { const rsi = new Array(c.length).fill(NaN); let g = 0, l = 0;
    for (let i = 1; i <= period; i++) { const d = c[i].c - c[i - 1].c; if (d >= 0) g += d; else l += Math.abs(d); }
    let ag = g / period, al = l / period; rsi[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    for (let i = period + 1; i < c.length; i++) { const d = c[i].c - c[i - 1].c; ag = (ag * (period - 1) + (d >= 0 ? d : 0)) / period; al = (al * (period - 1) + (d < 0 ? -d : 0)) / period; rsi[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
    return rsi; };
  const a = A.rsiWilder(echt), b = oud(echt, 14);
  check('rsi gelijk aan oud', a.every((x, i) => (x !== x && b[i] !== b[i]) || gelijk(x, b[i])));
  // Gemaakte bullish divergentie: sterke daling (RSI < 30), kleine opleving (RSI < 50), langzame lagere bodem.
  const bars = []; let p = 100;
  const push = (np) => { bars.push({ t: bars.length * DAG, o: p, h: Math.max(p, np) * 1.001, l: Math.min(p, np) * (np < p ? 0.999 : 0.9995), c: np }); p = np; };
  for (let i = 0; i < 30; i++) push(p * (1 + Math.sin(i) * 0.004));
  for (let i = 0; i < 12; i++) push(p * 0.96);
  for (let i = 0; i < 4; i++) push(p * 1.01);
  for (let i = 0; i < 6; i++) push(p * 0.993);
  for (let i = 0; i < 3; i++) push(p * 1.02);
  const d = A.rsiDivergentie(bars);
  check('rsi divergentie bullish', d && d.richting === 'bullish' && d.s2.prijs < d.s1.prijs && d.s2.rsi > d.s1.rsi + 2 && d.s1.rsi < 30, d);
  const spiegel = bars.map(x => ({ t: x.t, o: 1e4 / x.o, h: 1e4 / x.l, l: 1e4 / x.h, c: 1e4 / x.c }));
  const e = A.rsiDivergentie(spiegel);
  check('rsi divergentie bearish', e && e.richting === 'bearish' && e.s2.prijs > e.s1.prijs && e.s1.rsi > 70, e);
}

// ── Breekniveaus: bij het gevonden slot wisselt het label echt, en 0,1% ervoor nog niet
{
  let n = 0;
  for (const bars of reeksen) for (let eind = 130; eind <= bars.length; eind += 9) {
    const b = bars.slice(0, eind), l = b[b.length - 1];
    const lbl = V.label(V.scores(b)[b.length - 1].score);
    const slot = x => { const ext = b.concat([{ t: l.t + DAG, o: l.c, h: Math.max(l.c, x), l: Math.min(l.c, x), c: x }]); const s = V.scores(ext); return V.label(s[s.length - 1].score); };
    for (const r of A.breekniveaus(b, DAG)) {
      n++;
      check('breek label', slot(r.prijs) === r.naar, { eind, r });
      if (r.nu) { check('breek nu = huidige prijs', r.prijs === l.c); continue; }
      const ervoor = r.prijs * (r.richting === 'omlaag' ? 1.001 : 0.999);
      const doel = lb => (lbl === 'neutraal' ? lb === r.naar : lb !== lbl);
      check('breek nog niet net ervoor', !doel(slot(ervoor)), { eind, r, lbl });
      check('breek richting', lbl === 'sterk' ? r.richting === 'omlaag' : lbl === 'zwak' ? r.richting === 'omhoog' : true);
      if (r.niveau) check('breek niveau dichtbij', Math.abs(r.niveau.prijs - r.prijs) / r.prijs < 0.005);
    }
  }
  check('breek getest', n > 20, n);
}

// ── Zin in gewone taal
check('zin sterk', A.zin(punt([1, 1, 1, 1, 0, 1])) === 'Prijs boven de wolk, TK bullish, chikou boven de prijs en 2 andere onderdelen; alleen toekomstige kumo vlak wijkt af.', A.zin(punt([1, 1, 1, 1, 0, 1])));
check('zin alles', A.zin(punt([1, 1, 1, 1, 1, 1])).startsWith('Alle zes onderdelen bullish'));
check('zin zwak', A.zin(punt([-1, -1, 1, -1, -1, -1])).endsWith('alleen chikou boven de prijs wijkt af.'), A.zin(punt([-1, -1, 1, -1, -1, -1])));
check('zin neutraal', A.zin(punt([0.2, 1, -1, 0, 1, -1])) === 'Gemengd. Bullish: TK bullish en toekomstige kumo bullish; bearish: chikou onder de prijs en kijun daalt; neutraal: prijs in de wolk en chikou in de wolk.', A.zin(punt([0.2, 1, -1, 0, 1, -1])));
check('zin wolk', A.onderdeelTekst('C1', 0.3) === 'prijs in de wolk' && A.onderdeelTekst('C1', 1) === 'prijs boven de wolk');

// ── Bevestiging
{
  const b = A.bevestiging({ '1D': 'sterk', '12H': 'sterk', '4H': 'neutraal' }, '1D');
  check('bevestiging', b.zelfde === 1 && b.totaal === 2 && b.andere[0].tf === '12H' && b.andere[0].gelijk && !b.andere[1].gelijk, b);
}

// ── Breadth en brief
{
  const rijen = [];
  for (let i = 0; i < 6; i++) rijen.push({ nu: 'sterk', terug7: i < 2 ? 'sterk' : 'neutraal' });
  for (let i = 0; i < 2; i++) rijen.push({ nu: 'zwak', terug7: 'zwak' });
  for (let i = 0; i < 2; i++) rijen.push({ nu: 'neutraal', terug7: 'zwak' });
  rijen.push({ nu: 'onvoldoende data', terug7: 'sterk' });
  const b = A.breadth(rijen);
  check('breadth', b.n === 10 && gelijk(b.sterk, 60) && gelijk(b.zwak, 20) && gelijk(b.sterk7, 20) && gelijk(b.zwak7, 40) && gelijk(b.dSterk, 40), b);
  const br = A.brief({ '1D': { score: 72, label: 'sterk' }, '12H': { score: 66, label: 'sterk' }, '4H': { score: 50, label: 'neutraal' } }, b);
  check('brief zinnen 3–4', br.zinnen.length >= 3 && br.zinnen.length <= 4, br.zinnen);
  check('brief breed sterk', br.zinnen[1].includes('breed sterk'), br.zinnen);
  check('brief verandering', br.zinnen[2].includes('duidelijk meer coins sterk (+40 pp)') && br.zinnen[2].includes('duidelijk minder coins zwak (-20 pp)'), br.zinnen[2]);
  check('brief zelfde kant', br.zinnen[3] === 'BTC en de brede markt staan dezelfde kant op.');
  check('brief regels', br.regels.length === 4 && br.regels.every(r => r.regel && r.uitkomst));
  const storm = A.brief({ '1D': { score: 70, label: 'sterk' }, '12H': { score: 70, label: 'sterk' }, '4H': { score: 70, label: 'sterk' } }, b);
  check('brief storm', storm.zinnen.length === 4 && storm.zinnen[1].includes('Perfect Storm'), storm.zinnen);
  const verboden = /koopsignaal|veilig|gevaarlijk|risk-on|risk-off|voorspel/i;
  check('brief woorden', [br, storm].every(x => x.zinnen.concat(x.regels.map(r => r.regel + r.uitkomst)).every(z => !verboden.test(z))));
  const g = A.brief({ '1D': { score: 30, label: 'zwak' } }, { n: 10, sterk: 30, zwak: 25, sterk7: 31, zwak7: 24, dSterk: -1, dZwak: 1 });
  check('brief gemengd', g.zinnen[1].includes('gemengd') && g.zinnen[2].includes('vrijwel gelijk') && g.zinnen[3].includes('geen eenduidig beeld'), g.zinnen);
}

// ── Analyse van één timeframe
{
  const a = A.analyse(echt, DAG), lt = V.latest(echt);
  check('analyse score', gelijk(a.score, lt.score) && a.label === V.label(lt.score));
  check('analyse punten', A.ONDERDELEN.every(k => gelijk(a.punten[k], lt.punten[k])));
  check('analyse reeks', a.reeks.length === 60 && a.reeks[59].t === lt.t);
  check('analyse te kort', A.analyse(echt.slice(0, 129), DAG).fout === 'te weinig gesloten candles');
}

// ── Coinlijst
{
  const m = (id, symbol, prijs) => ({ id, symbol, name: id, current_price: prijs, market_cap: 1 });
  const markten = [m('bitcoin', 'btc', 90000), m('tether', 'usdt', 1), m('ethereum', 'eth', 3000), m('pepe', 'pepe', 0.00001),
    m('nieuwe-usd', 'nusd', 1.001), m('wrapped-bitcoin', 'wbtc', 90000), m('bitcoin-cash', 'bch', 400), m('kopie-eth', 'eth', 3000), m('tron', 'trx', 0.3)];
  const fut = new Set(['BTCUSDT', 'ETHUSDT', '1000PEPEUSDT', 'BCHUSDT', 'TRXUSDT']);
  const spot = new Set(['BTCUSDT', 'ETHUSDT', 'PEPEUSDT', 'WBTCUSDT']);
  const c = L.kiesCoins(markten, fut, spot, 6);
  check('coins stable eruit', !c.some(x => x.id === 'tether' || x.id === 'nieuwe-usd'));
  check('coins max', c.length === 6 && c[5].id === 'kopie-eth', c.map(x => x.id));
  const pepe = c.find(x => x.id === 'pepe');
  check('coins 1000pepe', pepe.fut.symbool === '1000PEPEUSDT' && pepe.fut.factor === 1000 && pepe.spot.symbool === 'PEPEUSDT');
  check('coins wbtc geen futures', c.find(x => x.id === 'wrapped-bitcoin').fut === null);
  check('coins dubbel symbool', c.find(x => x.id === 'kopie-eth').fut === null);
  check('coins rang', c.map(x => x.rang).join() === '1,2,3,4,5,6');
  const info = { symbols: [{ symbol: 'BTCUSDT', status: 'TRADING', quoteAsset: 'USDT', contractType: 'PERPETUAL' },
    { symbol: 'BTCUSDT_261225', status: 'TRADING', quoteAsset: 'USDT', contractType: 'CURRENT_QUARTER' },
    { symbol: 'XUSDT', status: 'SETTLING', quoteAsset: 'USDT', contractType: 'PERPETUAL' }] };
  check('exchangeInfo', [...L.symbolenUitExchangeInfo(info, true)].join() === 'BTCUSDT');
}

console.log(`test_afgeleid: ${ok} controles geslaagd, ${fout} fouten`);
process.exitCode = fout ? 1 : 0;
