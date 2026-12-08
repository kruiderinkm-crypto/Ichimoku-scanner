// Vergelijkt js/ichimoku.js met de TradingView-indicator "Vantage structuurscore" (Pine v2)
// op BINANCE:BTCUSDT.P 1D. De Pine-plot "1D" op dag t is de score van de GESLOTEN dag t−1.
// Gebruik: node test/test_tradingview.js
'use strict';
const path = require('path');
const V = require(path.join(__dirname, '..', 'js', 'ichimoku.js'));
const f = require(path.join(__dirname, 'tv_btcusdtp_1d.json'));
const bars = f.c.map((c, i) => ({ t: (f.t0 + i * f.stap) * 1000, o: c, h: f.h[i], l: f.l[i], c }));
const nu = bars[bars.length - 1].t + 3600e3;                  // de laatste dag loopt nog
const gesloten = V.dropOpenBar(bars, V.TF_MS['1D'], nu);
const s = V.scores(gesloten), byT = new Map(s.map(p => [p.t, p.score]));
let n = 0, fout = 0, maxd = 0;
f.pine_1d.forEach((p, i) => {
  const tPine = (f.pine_t0 + i * f.stap) * 1000, tBar = tPine - f.stap * 1000;
  const j = byT.get(tBar); if (j === undefined) return;
  n++; const d = Math.abs(j - p); maxd = Math.max(maxd, d);
  if (!(d < 1e-6)) { fout++; console.log('afwijking', new Date(tBar).toISOString().slice(0, 10), j, p); }
});
console.log(`TradingView-vergelijking BTCUSDT.P 1D: ${n} dagen, max verschil ${maxd.toExponential(2)}, fouten ${fout}; laatste gesloten score ${s[s.length - 1].score.toFixed(2)} (${V.label(s[s.length - 1].score)})`);
process.exitCode = fout || n < 70 ? 1 : 0;
