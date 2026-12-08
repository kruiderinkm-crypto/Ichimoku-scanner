#!/usr/bin/env node
/*
 * Vantage Record – legt elke dag de 1D-structuurscore vast en beoordeelt die na 9 dagen.
 * Draait in de GitHub Action .github/workflows/record.yml (dagelijks 00:10 UTC). Node 20, geen pakketten.
 *
 * - record/scores.csv      datum,coin,score_1d,label,close,bron
 *     Eén regel per coin voor de laatst GESLOTEN dagcandle (datum = UTC-datum van die candle).
 * - record/beoordeling.csv datum,coin,label,rendement_9d,rendement_9d_atr
 *     Zodra de candle van datum + 9 dagen gesloten is: rendement_9d = slot(datum+9) / slot(datum) − 1
 *     (als fractie, slot(datum) uit scores.csv) en rendement_9d_atr = (slot(datum+9) − slot(datum)) / ATR14(datum)
 *     (Wilder, zelfde definitie als js/ichimoku.js).
 *
 * ALLEEN TOEVOEGEN: bestaande regels worden nooit gewijzigd of verwijderd (de Action controleert dat ook).
 * Bron: eerst Binance USDT-M futures (fapi). Weigert fapi (bijv. HTTP 451 vanuit de VS), dan Binance spot via
 * data-api.binance.vision; dat staat dan in de kolom bron. Een regel wordt alleen beoordeeld met dezelfde bron.
 *
 * Gebruik: node scripts/record.js [--map record]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const V = require('../js/ichimoku.js');
const L = require('../js/coinlijst.js');

const DAG = 86400e3;
const HORIZON = 9;
const KOP_SCORES = 'datum,coin,score_1d,label,close,bron';
const KOP_BEOORDELING = 'datum,coin,label,rendement_9d,rendement_9d_atr';
const BRONNEN = {
  'binance-fapi': { basis: 'https://fapi.binance.com/fapi/v1', futures: true },
  'binance-spot-vision': { basis: 'https://data-api.binance.vision/api/v3', futures: false }
};
const CG = 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1';

const slaap = ms => new Promise(r => setTimeout(r, ms));
const datumVan = t => new Date(t).toISOString().slice(0, 10);

async function haalJson(fetchFn, url, pogingen = 3) {
  let laatste;
  for (let p = 1; p <= pogingen; p++) {
    try {
      const r = await fetchFn(url, { headers: { 'user-agent': 'vantage-record' } });
      if (!r.ok) {
        const fout = new Error(`HTTP ${r.status} voor ${url}`);
        fout.status = r.status;
        if (r.status === 451 || r.status === 403 || r.status === 404 || r.status === 400) throw fout; // niet opnieuw proberen
        laatste = fout;
      } else return await r.json();
    } catch (e) {
      if (e.status) throw e;
      laatste = e;
    }
    await slaap(1500 * p);
  }
  throw laatste;
}

function leesCsv(bestand, kop) {
  if (!fs.existsSync(bestand)) { fs.writeFileSync(bestand, kop + '\n'); return []; }
  const tekst = fs.readFileSync(bestand, 'utf8');
  const regels = tekst.split('\n').filter(Boolean);
  if (regels[0] !== kop) throw new Error(`${bestand}: onverwachte kopregel "${regels[0]}"`);
  if (tekst.length && !tekst.endsWith('\n')) throw new Error(`${bestand}: laatste regel zonder regeleinde`);
  const namen = kop.split(',');
  return regels.slice(1).map(r => { const v = r.split(','); const o = {}; namen.forEach((n, i) => { o[n] = v[i]; }); return o; });
}

/** Kies de bron: fapi als die antwoordt, anders spot via data-api.binance.vision. */
async function kiesBron(fetchFn, log) {
  const pogingen = [];
  for (const [naam, b] of Object.entries(BRONNEN)) {
    try {
      const info = await haalJson(fetchFn, b.basis + '/exchangeInfo', 2);
      const symbolen = L.symbolenUitExchangeInfo(info, b.futures);
      if (!symbolen.size) throw new Error('exchangeInfo zonder USDT-symbolen');
      log(`bron ${naam}: bereikbaar (${symbolen.size} USDT-markten)`);
      return { naam, ...b, symbolen, pogingen };
    } catch (e) {
      pogingen.push(`${naam}: ${e.message}`);
      log(`bron ${naam}: NIET bereikbaar (${e.message})`);
    }
  }
  const fout = new Error('Geen Binance-bron bereikbaar: ' + pogingen.join(' | '));
  fout.geenBron = true;
  throw fout;
}

async function klines(fetchFn, bron, symbool) {
  const ruw = await haalJson(fetchFn, `${bron.basis}/klines?symbol=${symbool}&interval=1d&limit=300`);
  return ruw.map(k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
}

async function voerUit({ map = path.join(__dirname, '..', 'record'), nu = Date.now(), fetchFn = fetch, log = console.log, pauze = 120 } = {}) {
  fs.mkdirSync(map, { recursive: true });
  const fScores = path.join(map, 'scores.csv'), fBeoord = path.join(map, 'beoordeling.csv');
  const scores = leesCsv(fScores, KOP_SCORES);
  const beoord = leesCsv(fBeoord, KOP_BEOORDELING);
  const bestaand = new Set(scores.map(r => r.datum + '|' + r.coin));
  const beoordeeld = new Set(beoord.map(r => r.datum + '|' + r.coin));

  const bron = await kiesBron(fetchFn, log);

  // Coinlijst: dezelfde regels als de scanner. Valt CoinGecko uit, dan de coins van de vorige dag.
  let markten = [];
  try {
    const cg = await haalJson(fetchFn, CG, 3);
    const coins = L.kiesCoins(cg, bron.futures ? bron.symbolen : null, bron.futures ? null : bron.symbolen, 100);
    markten = coins.map(c => (bron.futures ? c.fut : c.spot)).filter(Boolean).map(x => ({ markt: x.markt, symbool: x.symbool }));
    log(`coinlijst: CoinGecko top 100, ${markten.length} met een markt op ${bron.naam}`);
  } catch (e) {
    const laatsteDatum = scores.filter(r => r.bron === bron.naam).map(r => r.datum).sort().pop();
    markten = scores.filter(r => r.datum === laatsteDatum && r.bron === bron.naam).map(r => ({ markt: r.coin, symbool: r.coin + 'USDT' }));
    log(`coinlijst: CoinGecko niet bereikbaar (${e.message}); ${markten.length} coins van ${laatsteDatum || '(geen)'} gebruikt`);
  }
  // Coins met een nog niet beoordeelde regel van dezelfde bron ook ophalen (ook als ze uit de top 100 vielen).
  const extra = new Set(scores.filter(r => r.bron === bron.naam && !beoordeeld.has(r.datum + '|' + r.coin)).map(r => r.coin));
  for (const m of markten) extra.delete(m.markt);
  for (const coin of extra) markten.push({ markt: coin, symbool: coin + 'USDT', alleenBeoordelen: true });

  const nieuweScores = [], nieuweBeoord = [], fouten = [];
  for (const m of markten) {
    try {
      const alle = await klines(fetchFn, bron, m.symbool);
      const bars = V.dropOpenBar(alle, DAG, nu);
      if (!m.alleenBeoordelen) {
        if (bars.length < 130) throw new Error(`maar ${bars.length} gesloten dagcandles`);
        const s = V.scores(bars), p = s[s.length - 1];
        const datum = datumVan(p.t);
        if (p.score === p.score && !bestaand.has(datum + '|' + m.markt)) {
          nieuweScores.push([datum, m.markt, p.score.toFixed(2), V.label(p.score), bars[bars.length - 1].c, bron.naam].join(','));
          bestaand.add(datum + '|' + m.markt);
        }
      }
      // Beoordeling na 9 dagen, alleen voor regels met dezelfde bron
      const perDatum = new Map(bars.map((b, i) => [datumVan(b.t), i]));
      const atr = V.atrWilder(bars);
      for (const r of scores) {
        if (r.coin !== m.markt || r.bron !== bron.naam || beoordeeld.has(r.datum + '|' + r.coin)) continue;
        const i0 = perDatum.get(r.datum), i9 = perDatum.get(datumVan(Date.parse(r.datum + 'T00:00:00Z') + HORIZON * DAG));
        if (i0 === undefined || i9 === undefined) continue;
        const c0 = +r.close, c9 = bars[i9].c;
        const ret = c9 / c0 - 1, retAtr = (c9 - c0) / atr[i0];
        nieuweBeoord.push([r.datum, r.coin, r.label, ret.toFixed(6), retAtr === retAtr ? retAtr.toFixed(4) : ''].join(','));
        beoordeeld.add(r.datum + '|' + r.coin);
      }
    } catch (e) {
      fouten.push(`${m.markt}: ${e.message}`);
    }
    if (pauze) await slaap(pauze);
  }

  nieuweScores.sort(); nieuweBeoord.sort();
  if (nieuweScores.length) fs.appendFileSync(fScores, nieuweScores.join('\n') + '\n');
  if (nieuweBeoord.length) fs.appendFileSync(fBeoord, nieuweBeoord.join('\n') + '\n');
  log(`toegevoegd: ${nieuweScores.length} scores, ${nieuweBeoord.length} beoordelingen; fouten: ${fouten.length}`);
  for (const f of fouten.slice(0, 20)) log('  fout ' + f);
  return { bron: bron.naam, bronPogingen: bron.pogingen, scores: nieuweScores.length, beoordelingen: nieuweBeoord.length, fouten, coins: markten.length };
}

module.exports = { voerUit, leesCsv, KOP_SCORES, KOP_BEOORDELING, BRONNEN };

if (require.main === module) {
  const i = process.argv.indexOf('--map');
  const map = i > 0 ? path.resolve(process.argv[i + 1]) : undefined;
  voerUit({ map }).then(r => {
    if (process.env.GITHUB_STEP_SUMMARY) {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        `### Vantage Record\n- bron: **${r.bron}**${r.bronPogingen.length ? ' (niet bereikbaar: ' + r.bronPogingen.join('; ') + ')' : ''}\n` +
        `- coins: ${r.coins}\n- nieuwe scores: ${r.scores}\n- nieuwe beoordelingen: ${r.beoordelingen}\n- fouten: ${r.fouten.length}\n`);
    }
    if (r.coins > 0 && r.fouten.length >= r.coins) process.exitCode = 1;
  }).catch(e => { console.error('Record mislukt: ' + e.message); process.exitCode = e.geenBron ? 2 : 1; });
}
