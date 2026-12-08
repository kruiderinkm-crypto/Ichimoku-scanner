// Test voor scripts/record.js met een nagebootste Binance en CoinGecko (geen netwerk).
// Gebruik: node test/test_record.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const V = require('../js/ichimoku.js');
const R = require('../scripts/record.js');

let ok = 0, fout = 0;
const check = (naam, v, x) => { if (v) ok++; else { fout++; console.log('FOUT', naam, x === undefined ? '' : JSON.stringify(x)); } };
const DAG = 86400e3, START = Date.parse('2026-01-01T00:00:00Z');

function bars(symbool, nu) {
  let x = [...symbool].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 2147483648, p = 100;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const uit = [];
  for (let t = START; t <= nu; t += DAG) { const o = p; p *= 1 + (rnd() - 0.48) * 0.05; uit.push([t, o, Math.max(o, p) * 1.01, Math.min(o, p) * 0.99, p]); }
  return uit;
}
const json = (data, status = 200) => ({ ok: status < 300, status, json: async () => data });

function nepFetch({ nu, fapi = true, spot = true, cg = true, log = [] }) {
  return async url => {
    log.push(url);
    if (url.includes('coingecko')) {
      if (!cg) return json({}, 429);
      return json([{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', current_price: 1e5 }, { id: 'tether', symbol: 'usdt', name: 'Tether', current_price: 1 },
        { id: 'ethereum', symbol: 'eth', name: 'Ethereum', current_price: 3e3 }, { id: 'pepe', symbol: 'pepe', name: 'Pepe', current_price: 1e-5 }]);
    }
    const isFapi = url.includes('fapi.binance.com');
    if (isFapi && !fapi) return json({ code: 0, msg: 'Service unavailable from a restricted location' }, 451);
    if (!isFapi && !spot) return json({}, 451);
    if (url.endsWith('/exchangeInfo')) {
      const syms = isFapi ? ['BTCUSDT', 'ETHUSDT', '1000PEPEUSDT'] : ['BTCUSDT', 'ETHUSDT', 'PEPEUSDT'];
      return json({ symbols: syms.map(s => ({ symbol: s, status: 'TRADING', quoteAsset: 'USDT', contractType: isFapi ? 'PERPETUAL' : undefined })) });
    }
    const m = /symbol=([A-Z0-9]+)/.exec(url);
    return json(bars(m[1] + (isFapi ? 'F' : 'S'), nu).slice(-300));
  };
}

(async () => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), 'record-'));
  const stil = () => {};
  const dag1 = Date.parse('2026-12-08T00:10:00Z');

  // 1. Eerste run: fapi bereikbaar
  let r = await R.voerUit({ map, nu: dag1, fetchFn: nepFetch({ nu: dag1 }), log: stil, pauze: 0 });
  const s1 = fs.readFileSync(path.join(map, 'scores.csv'), 'utf8');
  const regels = s1.trim().split('\n');
  check('kop scores', regels[0] === R.KOP_SCORES);
  check('3 coins (zonder stablecoin)', r.scores === 3 && regels.length === 4, regels);
  check('datum = laatst gesloten dag', regels.slice(1).every(x => x.startsWith('2026-12-07,')), regels);
  check('1000PEPE en bron', regels.some(x => x.split(',')[1] === '1000PEPE') && regels.slice(1).every(x => x.endsWith(',binance-fapi')));
  // score narekenen
  {
    const b = V.dropOpenBar(bars('BTCUSDTF', dag1).slice(-300).map(k => ({ t: k[0], o: k[1], h: k[2], l: k[3], c: k[4] })), DAG, dag1);
    const s = V.scores(b), p = s[s.length - 1];
    const rij = regels.find(x => x.split(',')[1] === 'BTC').split(',');
    check('score BTC', rij[2] === p.score.toFixed(2) && rij[3] === V.label(p.score) && +rij[4] === b[b.length - 1].c, { rij, score: p.score });
  }

  // 2. Nogmaals dezelfde dag: niets dubbel
  r = await R.voerUit({ map, nu: dag1 + 3600e3, fetchFn: nepFetch({ nu: dag1 + 3600e3 }), log: stil, pauze: 0 });
  check('geen dubbele regels', r.scores === 0 && fs.readFileSync(path.join(map, 'scores.csv'), 'utf8') === s1);

  // 3. Dagelijks verder tot 9 dagen later: beoordeling verschijnt, oude regels blijven gelijk
  let vorigeS = s1, vorigeB = fs.readFileSync(path.join(map, 'beoordeling.csv'), 'utf8');
  for (let d = 1; d <= 10; d++) {
    const nu = dag1 + d * DAG;
    await R.voerUit({ map, nu, fetchFn: nepFetch({ nu }), log: stil, pauze: 0 });
    const s = fs.readFileSync(path.join(map, 'scores.csv'), 'utf8'), b = fs.readFileSync(path.join(map, 'beoordeling.csv'), 'utf8');
    check('alleen toevoegen scores dag ' + d, s.startsWith(vorigeS) && s.length > vorigeS.length);
    check('alleen toevoegen beoordeling dag ' + d, b.startsWith(vorigeB));
    vorigeS = s; vorigeB = b;
  }
  const beo = vorigeB.trim().split('\n');
  check('kop beoordeling', beo[0] === R.KOP_BEOORDELING);
  // 2026-12-07 + 9 = 2026-12-16, gesloten op 12-17 00:00 → runs t/m 12-17 00:10 (d = 9): 2 datums × 3 coins
  check('beoordelingen 12-07 en 12-08', beo.length === 1 + 6 && beo.slice(1).every(x => /^2026-12-0[78],/.test(x)), beo);
  {
    const rij = beo.find(x => x.startsWith('2026-12-07,BTC,')).split(',');
    const b = bars('BTCUSDTF', dag1 + 10 * DAG).map(k => ({ t: k[0], o: k[1], h: k[2], l: k[3], c: k[4] }));
    const per = new Map(b.map((x, i) => [new Date(x.t).toISOString().slice(0, 10), i]));
    const sc = s1.split('\n').find(x => x.startsWith('2026-12-07,BTC,')).split(',');
    const c0 = +sc[4], c9 = b[per.get('2026-12-16')].c;
    check('rendement 9d', rij[3] === (c9 / c0 - 1).toFixed(6) && rij[2] === sc[3], { rij, c0, c9 });
    check('rendement in ATR (teken en orde)', Math.sign(+rij[4]) === Math.sign(c9 - c0) && Math.abs(+rij[4]) < 50, rij);
  }

  // 4. fapi geblokkeerd (451): spot via data-api.binance.vision, met bron in de kolom
  const map2 = fs.mkdtempSync(path.join(os.tmpdir(), 'record-'));
  const urls = [];
  r = await R.voerUit({ map: map2, nu: dag1, fetchFn: nepFetch({ nu: dag1, fapi: false, log: urls }), log: stil, pauze: 0 });
  const s2 = fs.readFileSync(path.join(map2, 'scores.csv'), 'utf8').trim().split('\n').slice(1);
  check('spot-bron', r.bron === 'binance-spot-vision' && s2.length === 3 && s2.every(x => x.endsWith(',binance-spot-vision')), s2);
  check('spot PEPE', s2.some(x => x.split(',')[1] === 'PEPE'));
  check('spot via data-api', urls.filter(u => u.includes('klines')).every(u => u.startsWith('https://data-api.binance.vision/api/v3/klines')));
  check('poging fapi gemeld', r.bronPogingen.length === 1 && /451/.test(r.bronPogingen[0]), r.bronPogingen);

  // 5. Geen bron: fout, niets geschreven
  const map3 = fs.mkdtempSync(path.join(os.tmpdir(), 'record-'));
  let fout3 = null;
  try { await R.voerUit({ map: map3, nu: dag1, fetchFn: nepFetch({ nu: dag1, fapi: false, spot: false }), log: stil, pauze: 0 }); } catch (e) { fout3 = e; }
  check('geen bron = fout', fout3 && fout3.geenBron && /451/.test(fout3.message), fout3 && fout3.message);
  check('geen bron = niets geschreven', fs.readFileSync(path.join(map3, 'scores.csv'), 'utf8') === R.KOP_SCORES + '\n');

  // 6. CoinGecko weg: coins van de vorige dag
  const nu6 = dag1 + 11 * DAG;
  r = await R.voerUit({ map, nu: nu6, fetchFn: nepFetch({ nu: nu6, cg: false }), log: stil, pauze: 0 });
  check('CoinGecko-reserve', r.scores === 3, r);

  // 7. Een gewijzigde kopregel wordt geweigerd
  const map4 = fs.mkdtempSync(path.join(os.tmpdir(), 'record-'));
  fs.writeFileSync(path.join(map4, 'scores.csv'), 'datum,coin\n');
  let fout4 = null;
  try { await R.voerUit({ map: map4, nu: dag1, fetchFn: nepFetch({ nu: dag1 }), log: stil, pauze: 0 }); } catch (e) { fout4 = e; }
  check('kopregel bewaakt', fout4 && /kopregel/.test(fout4.message));

  console.log(`test_record: ${ok} controles geslaagd, ${fout} fouten`);
  process.exitCode = fout ? 1 : 0;
})();
