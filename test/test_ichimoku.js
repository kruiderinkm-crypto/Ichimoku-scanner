// Vergelijkt js/ichimoku.js met de Python-referentie uit VANTAGE-SCORE-01 (analyse.components).
// Gebruik: node test/test_ichimoku.js
'use strict';
const path = require('path');
const V = require(path.join(__dirname, '..', 'js', 'ichimoku.js'));
const fx = require(path.join(__dirname, 'referentie_vantage_score_01.json'));
let fout = 0, n = 0, maxd = 0;
for (const [naam, f] of Object.entries(fx)) {
  const s = V.scores(f.bars);
  f.expected.forEach((e, i) => {
    const g = s[i].score;
    if (e === null) { if (g === g) { fout++; if (fout < 5) console.log('verwacht NaN', naam, i, g); } return; }
    n++; const d = Math.abs(g - e); maxd = Math.max(maxd, d);
    if (!(d < 1e-9)) { fout++; if (fout < 5) console.log('afwijking', naam, i, g, e, ['C1','C2','C3','C4','C5','C6'].map(k => s[i][k]), f.expectedC[i]); }
  });
}
console.log(`${n} scores vergeleken, max verschil ${maxd.toExponential(2)}, fouten ${fout}`);
process.exitCode = fout ? 1 : 0;
