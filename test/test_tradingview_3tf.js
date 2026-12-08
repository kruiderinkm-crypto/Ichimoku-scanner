// Vergelijkt js/ichimoku.js met de TradingView-indicator "Vantage structuurscore" op BTC, ETH en SOL (USDT-M futures):
//  - BTC 4H en 12H: Pine op een 4h-grafiek, 60 bars; 12H-candles opgebouwd uit 4h-candles (TradingView levert geen 12h-reeks)
//  - ETH en SOL 1D: Pine op een 1D-grafiek, 20 dagen
//  - SOL 4H: Pine op een 4h-grafiek, 60 bars (SOL 1D staat de hele periode op 0, 4H heeft wel gebroken waarden)
// Pine gebruikt request.security(..., score()[1], lookahead_on): op een bar met open-tijd t staat de score van de
// laatst GESLOTEN candle van die timeframe, dus van de candle met open-tijd floor(t / tf) * tf − tf.
// Data: test/tv_referentie.json (opgehaald via TradingView, BINANCE:<COIN>USDT.P). BTC 1D: test/test_tradingview.js.
// Gebruik: node test/test_tradingview_3tf.js
'use strict';
const path = require('path');
const V = require(path.join(__dirname, '..', 'js', 'ichimoku.js'));
const R = require(path.join(__dirname, 'tv_referentie.json'));

const H4 = 4 * 3600, H12 = 12 * 3600, D1 = 86400;
const barsUit = o => o.t.map((t, i) => ({ t, o: o.o[i], h: o.h[i], l: o.l[i], c: o.c[i] }));
const zonderLaatste = b => b.slice(0, -1);          // de laatste candle liep nog toen de data werd opgehaald

function naar12h(bars4) {
  const groepen = new Map();
  for (const b of bars4) { const k = Math.floor(b.t / H12) * H12; if (!groepen.has(k)) groepen.set(k, []); groepen.get(k).push(b); }
  const uit = [];
  for (const [t, g] of [...groepen.entries()].sort((a, b) => a[0] - b[0])) {
    if (g.length !== 3) continue;                    // onvolledige 12h-candle (begin van de reeks of nog lopend)
    uit.push({ t, o: g[0].o, h: Math.max(...g.map(x => x.h)), l: Math.min(...g.map(x => x.l)), c: g[2].c });
  }
  return uit;
}

let n = 0, fout = 0, nietNul = 0, maxd = 0;
const regels = [];
function vergelijk(naam, bars, tf, pineT, pineV) {
  const s = new Map(V.scores(bars).map(p => [p.t, p.score]));
  let k = 0, f = 0, nz = 0;
  pineT.forEach((t, i) => {
    const tBar = Math.floor(t / tf) * tf - tf, js = s.get(tBar), p = pineV[i];
    if (js === undefined || js !== js) return;        // te weinig geschiedenis in deze reeks
    k++; const d = Math.abs(js - p); maxd = Math.max(maxd, d);
    if (p !== 0) nz++;
    if (!(d < 1e-6)) { f++; console.log('afwijking', naam, new Date(tBar * 1000).toISOString(), js, p); }
  });
  n += k; fout += f; nietNul += nz;
  regels.push(`${naam}: ${k} waarden vergeleken (${nz} niet nul), fouten ${f}`);
  if (k < 10) { fout++; regels.push(`  te weinig vergelijkingen voor ${naam}`); }
}

const btc4 = zonderLaatste(barsUit(R.ohlcv['BTCUSDT.P_4h']));
vergelijk('BTC 4H', btc4, H4, R.pine['BTCUSDT.P_4h'].t, R.pine['BTCUSDT.P_4h']['4H']);
vergelijk('BTC 12H', naar12h(btc4), H12, R.pine['BTCUSDT.P_4h'].t, R.pine['BTCUSDT.P_4h']['12H']);
vergelijk('ETH 1D', zonderLaatste(barsUit(R.ohlcv['ETHUSDT.P_1D'])), D1, R.pine['ETHUSDT.P_1D'].t, R.pine['ETHUSDT.P_1D']['1D']);
vergelijk('SOL 1D', zonderLaatste(barsUit(R.ohlcv['SOLUSDT.P_1D'])), D1, R.pine['SOLUSDT.P_1D'].t, R.pine['SOLUSDT.P_1D']['1D']);
vergelijk('SOL 4H', zonderLaatste(barsUit(R.ohlcv['SOLUSDT.P_4h'])), H4, R.pine['SOLUSDT.P_4h'].t, R.pine['SOLUSDT.P_4h']['4H']);
for (const r of regels) console.log(r);
console.log(`TradingView-vergelijking BTC/ETH/SOL: ${n} waarden, max verschil ${maxd.toExponential(2)}, fouten ${fout}`);
process.exitCode = fout ? 1 : 0;
