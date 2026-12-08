/*
 * Vantage – afgeleide begrippen bij de structuurscore (deterministisch, zonder eigen gewichten).
 * Werkt in de browser (window.VantageAfgeleid, na js/ichimoku.js) en in Node (require).
 *
 * De score zelf komt ongewijzigd uit js/ichimoku.js. Alles hier is beschrijvend: het zegt hoe de
 * Ichimoku-structuur er nu bij staat en wat er moet gebeuren voordat een onderdeel of het label wisselt.
 * Het is geen voorspelling.
 *
 * Invoer overal: bars = [{t, o, h, l, c}, ...] oplopend, ALLEEN gesloten candles.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./ichimoku.js'));
  else root.VantageAfgeleid = factory(root.VantageIchimoku);
})(typeof self !== 'undefined' ? self : this, function (V) {
  'use strict';

  const ONDERDELEN = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'];
  const SHIFT = 25;            // verschuiving kumo/chikou, gelijk aan js/ichimoku.js
  const GRENS_STERK = 65, GRENS_ZWAK = 35;
  const WISSEL_VENSTER = 24;   // zo ver kijken we vooruit bij "volgende wissel" (zie volgendeWissel)
  const EPS = 1e-9;
  const isGetal = x => typeof x === 'number' && x === x;

  // ── Perfect Storm ─────────────────────────────────────────────────────────
  /** 'bullish' als 1D, 12H en 4H alle drie sterk zijn, 'bearish' als alle drie zwak, anders null. */
  function perfectStorm(l1d, l12h, l4h) {
    if (l1d === 'sterk' && l12h === 'sterk' && l4h === 'sterk') return 'bullish';
    if (l1d === 'zwak' && l12h === 'zwak' && l4h === 'zwak') return 'bearish';
    return null;
  }

  // ── Bijna sterk / bijna zwak ──────────────────────────────────────────────
  /**
   * Alleen bij NEUTRAAL. Bijna sterk: één onderdeel op +1 zetten geeft een score >= 65.
   * Bijna zwak: één onderdeel op −1 zetten geeft een score <= 35.
   * Geeft per richting de onderdelen die dat doen, gesorteerd op de nieuwe score (grootste effect eerst).
   */
  function bijna(punt) {
    const uit = { sterk: [], zwak: [] };
    if (!punt || !isGetal(punt.score) || V.label(punt.score) !== 'neutraal') return uit;
    for (const k of ONDERDELEN) {
      if (punt[k] < 1) {
        const s = V.scoreOf({ ...punt, [k]: 1 });
        if (s >= GRENS_STERK) uit.sterk.push({ onderdeel: k, naam: V.NAMES[k], nieuweScore: s });
      }
      if (punt[k] > -1) {
        const s = V.scoreOf({ ...punt, [k]: -1 });
        if (s <= GRENS_ZWAK) uit.zwak.push({ onderdeel: k, naam: V.NAMES[k], nieuweScore: s });
      }
    }
    uit.sterk.sort((a, b) => b.nieuweScore - a.nieuweScore || ONDERDELEN.indexOf(a.onderdeel) - ONDERDELEN.indexOf(b.onderdeel));
    uit.zwak.sort((a, b) => a.nieuweScore - b.nieuweScore || ONDERDELEN.indexOf(a.onderdeel) - ONDERDELEN.indexOf(b.onderdeel));
    return uit;
  }

  // ── Tegenstrijdig ─────────────────────────────────────────────────────────
  /** Label sterk maar een onderdeel op −1, of zwak met een onderdeel op +1. De score blijft wat hij is. */
  function tegenstrijdig(punt) {
    if (!punt || !isGetal(punt.score)) return [];
    const lbl = V.label(punt.score);
    const tegen = lbl === 'sterk' ? -1 : lbl === 'zwak' ? 1 : 0;
    if (!tegen) return [];
    return ONDERDELEN.filter(k => punt[k] === tegen).map(k => ({ onderdeel: k, naam: V.NAMES[k] }));
  }

  // ── Leeftijd en labelwissels ──────────────────────────────────────────────
  /**
   * Leeftijd = aantal gesloten candles sinds het huidige label begon, de laatste candle meegeteld
   * (1 = het label is op de laatste candle ontstaan). minstens = true als de reeks eerder ophoudt.
   */
  function leeftijd(reeks) {
    const n = reeks.length;
    if (!n || !isGetal(reeks[n - 1].score)) return null;
    const lbl = V.label(reeks[n - 1].score);
    let k = 0;
    for (let i = n - 1; i >= 0; i--) {
      if (!isGetal(reeks[i].score)) return { candles: k, minstens: true, label: lbl };
      if (V.label(reeks[i].score) !== lbl) return { candles: k, minstens: false, label: lbl };
      k++;
    }
    return { candles: k, minstens: true, label: lbl };
  }

  /** Alle labelwissels in de reeks: [{t (open-tijd van de candle met het nieuwe label), van, naar, score}]. */
  function labelWissels(reeks) {
    const uit = [];
    for (let i = 1; i < reeks.length; i++) {
      const a = reeks[i - 1].score, b = reeks[i].score;
      if (!isGetal(a) || !isGetal(b)) continue;
      const la = V.label(a), lb = V.label(b);
      if (la !== lb) uit.push({ t: reeks[i].t, van: la, naar: lb, score: b });
    }
    return uit;
  }

  // ── Volgende wissel (vlakke-prijsregel) ───────────────────────────────────
  /**
   * Welk onderdeel slaat als eerste om ALS DE PRIJS GELIJK BLIJFT (volgende candles open=hoog=laag=slot
   * = laatste slot). Bekeken worden C2 (tenkan–kijun), C3 (chikou t.o.v. prijs: de chikou-countdown) en
   * C5 (toekomstige kumo). Venster: 1–24 candles; verder vergelijkt de chikou met verzonnen candles.
   * Geeft {eerste: {onderdeel, naam, bars, van, naar} | null, per: {C2, C3, C5}, tkAfstandATR}.
   */
  function volgendeWissel(bars, tfMs) {
    const n = bars.length;
    if (n < 80) return null;
    const basis = bars.slice(Math.max(0, n - 140));
    const laatste = basis[basis.length - 1], c = laatste.c;
    const stap = tfMs || (basis.length > 1 ? laatste.t - basis[basis.length - 2].t : 1);
    const ext = basis.slice();
    for (let k = 1; k <= WISSEL_VENSTER; k++) ext.push({ t: laatste.t + k * stap, o: c, h: c, l: c, c });
    const comp = V.components(ext);
    const i0 = basis.length - 1, nu = comp[i0];
    const per = {};
    let eerste = null;
    for (const k of ['C2', 'C3', 'C5']) {
      per[k] = null;
      if (!isGetal(nu[k])) continue;
      for (let j = 1; j <= WISSEL_VENSTER; j++) {
        const v = comp[i0 + j][k];
        if (isGetal(v) && v !== nu[k]) { per[k] = { onderdeel: k, naam: V.NAMES[k], bars: j, van: nu[k], naar: v }; break; }
      }
      if (per[k] && (!eerste || per[k].bars < eerste.bars)) eerste = per[k];
    }
    const atr = V.atrWilder(bars);
    const a = atr[n - 1];
    return { eerste, per, tkAfstandATR: isGetal(a) && a > 0 ? (nu.tenkan - nu.kijun) / a : NaN, venster: WISSEL_VENSTER };
  }

  // ── Kumo twist (de getekende kumo, al bekend) ─────────────────────────────
  /**
   * De kumo die de komende 25 candles onder/boven de prijs staat, is al berekend (Senkou A/B lopen
   * 25 candles vooruit). Twist = de eerste candle waar Senkou A en B van plaats wisselen.
   * Geeft {over (candles vanaf de laatste gesloten), t (open-tijd van die candle), naar: 'bullish'|'bearish'} of null.
   */
  function kumoTwist(bars, tfMs) {
    const n = bars.length;
    if (n < 80) return null;
    const { sa, sb } = V.lines(bars);
    const i = n - 1, stap = tfMs || (bars[i].t - bars[i - 1].t);
    const teken = j => Math.sign(sa[j] - sb[j]);
    const s0 = teken(i - SHIFT);
    if (!isGetal(s0)) return null;
    for (let k = 1; k <= SHIFT; k++) {
      const s = teken(i - SHIFT + k);
      if (s && s !== s0) return { over: k, t: bars[i].t + k * stap, naar: s > 0 ? 'bullish' : 'bearish' };
    }
    return null;
  }

  // ── Kumo, Kumo Walk ───────────────────────────────────────────────────────
  /** Positie t.o.v. de getekende kumo en de dikte in ATR (dik = minstens 1 ATR). */
  function kumoStand(bars) {
    const comp = V.components(bars), atr = V.atrWilder(bars);
    const p = comp[comp.length - 1], c = bars[bars.length - 1].c, a = atr[atr.length - 1];
    if (!isGetal(p.kumoBoven)) return null;
    const positie = c > p.kumoBoven ? 'boven' : c < p.kumoOnder ? 'onder' : 'in';
    const dikteATR = (p.kumoBoven - p.kumoOnder) / a;
    return { positie, boven: p.kumoBoven, onder: p.kumoOnder, dikteATR, dik: dikteATR >= 1 };
  }

  /** Kumo Walk: zoveel gesloten candles op rij sloot de prijs boven (of onder) de kumo van dat moment. */
  function kumoWalk(bars) {
    const comp = V.components(bars);
    const n = comp.length, last = comp[n - 1], c = bars[n - 1].c;
    if (!isGetal(last.kumoBoven)) return null;
    const richting = c > last.kumoBoven ? 'boven' : c < last.kumoOnder ? 'onder' : null;
    if (!richting) return { richting: null, candles: 0 };
    let k = 0;
    for (let i = n - 1; i >= 0; i--) {
      const p = comp[i];
      if (!isGetal(p.kumoBoven)) break;
      if (richting === 'boven' ? bars[i].c > p.kumoBoven : bars[i].c < p.kumoOnder) k++; else break;
    }
    return { richting, candles: k };
  }

  // ── RSI-divergentie (informatie, geen punten) ─────────────────────────────
  function rsiWilder(bars, n = 14) {
    const out = new Array(bars.length).fill(NaN);
    if (bars.length <= n) return out;
    let g = 0, v = 0;
    for (let i = 1; i <= n; i++) { const d = bars[i].c - bars[i - 1].c; if (d >= 0) g += d; else v -= d; }
    g /= n; v /= n;
    out[n] = v === 0 ? 100 : 100 - 100 / (1 + g / v);
    for (let i = n + 1; i < bars.length; i++) {
      const d = bars[i].c - bars[i - 1].c;
      g = (g * (n - 1) + Math.max(d, 0)) / n; v = (v * (n - 1) + Math.max(-d, 0)) / n;
      out[i] = v === 0 ? 100 : 100 - 100 / (1 + g / v);
    }
    return out;
  }

  /**
   * Gewone RSI-divergentie, dezelfde regels als de oude reversal-tab: 3-bar-swings; bullish = lagere bodem in
   * prijs (min. 0,2%) met een RSI-bodem die minstens 2 punten hoger ligt, de eerste bodem met RSI < 30, en
   * tussendoor geen RSI boven 50. Bearish gespiegeld (> 70, niet onder 50). Swings 5–maxBars uit elkaar, de
   * laatste swing hooguit maxBars geleden. Geeft de meest recente, of null.
   */
  function rsiDivergentie(bars, maxBars = 40) {
    const n = bars.length;
    if (n < 40) return null;
    const rsi = rsiWilder(bars), lows = [], highs = [];
    for (let i = 1; i < n - 1; i++) {
      if (!isGetal(rsi[i])) continue;
      if (bars[i].l < bars[i - 1].l && bars[i].l < bars[i + 1].l) lows.push(i);
      if (bars[i].h > bars[i - 1].h && bars[i].h > bars[i + 1].h) highs.push(i);
    }
    const tussen = (a, b, f) => { for (let i = a + 1; i < b; i++) if (f(rsi[i])) return true; return false; };
    const zoek = (swings, bull) => {
      for (let x = swings.length - 1; x >= 1; x--) {
        const s2 = swings[x];
        if (n - 1 - s2 > maxBars) break;
        for (let y = x - 1; y >= 0; y--) {
          const s1 = swings[y];
          if (s2 - s1 < 5) continue;
          if (s2 - s1 > maxBars) break;
          if (bull) {
            if (tussen(s1, s2, r => r > 50)) break;
            if (!(rsi[s1] < 30) || !(bars[s2].l < bars[s1].l * 0.998) || !(rsi[s2] > rsi[s1] + 2)) continue;
          } else {
            if (tussen(s1, s2, r => r < 50)) break;
            if (!(rsi[s1] > 70) || !(bars[s2].h > bars[s1].h * 1.002) || !(rsi[s2] < rsi[s1] - 2)) continue;
          }
          const prijs = i => (bull ? bars[i].l : bars[i].h);
          return { richting: bull ? 'bullish' : 'bearish', geleden: n - 1 - s2,
            s1: { t: bars[s1].t, prijs: prijs(s1), rsi: rsi[s1] }, s2: { t: bars[s2].t, prijs: prijs(s2), rsi: rsi[s2] } };
        }
      }
      return null;
    };
    const a = zoek(lows, true), b = zoek(highs, false);
    if (a && b) return a.geleden <= b.geleden ? a : b;
    return a || b;
  }

  // ── Wat breekt het label (prijsniveau) ────────────────────────────────────
  function scoreBijSlot(basis, x, stap) {
    const l = basis[basis.length - 1];
    const ext = basis.concat([{ t: l.t + stap, o: l.c, h: Math.max(l.c, x), l: Math.min(l.c, x), c: x }]);
    const comp = V.components(ext), p = comp[comp.length - 1];
    return { ...p, score: V.scoreOf(p) };
  }

  /**
   * Bij welk slot van de VOLGENDE candle verandert het label? (candle opent op het laatste slot, hoog/laag
   * = open en slot). Sterk: zoeken naar beneden; zwak: naar boven; neutraal: beide kanten.
   * Geeft [{richting, prijs, naar, onderdelen: [C..], niveau: {naam, prijs} | null, nu: bool}].
   * nu = true: bij een slot op de huidige prijs wisselt het label al (bijv. omdat de chikou doorschuift).
   */
  function breekniveaus(bars, tfMs) {
    const n = bars.length;
    if (n < 110) return [];
    const basis = bars.slice(n - 110), l = basis[basis.length - 1];
    const stap = tfMs || (l.t - basis[basis.length - 2].t);
    const nuPunt = V.components(bars)[n - 1];
    const huidig = V.label(V.scoreOf(nuPunt));
    if (huidig === 'onvoldoende data') return [];
    const prijs = l.c;
    const opPrijs = scoreBijSlot(basis, prijs, stap);
    const { sa, sb, ten, kij } = V.lines(bars);
    // niveaus die voor de volgende candle gelden
    const niveaus = [
      { naam: 'kumo-bovenrand', prijs: Math.max(sa[n - SHIFT], sb[n - SHIFT]) },
      { naam: 'kumo-onderrand', prijs: Math.min(sa[n - SHIFT], sb[n - SHIFT]) },
      { naam: 'kijun', prijs: kij[n - 1] },
      { naam: 'tenkan', prijs: ten[n - 1] },
      { naam: 'chikou-niveau (slot ' + SHIFT + ' candles terug)', prijs: bars[n - SHIFT].c }
    ].filter(x => isGetal(x.prijs));
    const uit = [];
    const richtingen = huidig === 'sterk' ? [-1] : huidig === 'zwak' ? [1] : [1, -1];
    for (const r of richtingen) {
      const doel = lbl => (huidig === 'neutraal' ? lbl === (r > 0 ? 'sterk' : 'zwak') : lbl !== huidig);
      if (doel(V.label(opPrijs.score))) {
        uit.push({ richting: r > 0 ? 'omhoog' : 'omlaag', prijs, naar: V.label(opPrijs.score), nu: true,
          onderdelen: ONDERDELEN.filter(k => opPrijs[k] !== nuPunt[k]), niveau: null });
        continue;
      }
      // grof zoeken in stappen van 0,25% tot 60% weg, dan verfijnen (bisectie)
      let ok = prijs, gevonden = null;
      for (let s = 1; s <= 240; s++) {
        const x = prijs * (1 + r * 0.0025 * s);
        if (x <= 0) break;
        if (doel(V.label(scoreBijSlot(basis, x, stap).score))) { gevonden = x; break; }
        ok = x;
      }
      if (gevonden === null) continue;
      let a = ok, b = gevonden;
      for (let it = 0; it < 40; it++) {
        const m = (a + b) / 2;
        if (doel(V.label(scoreBijSlot(basis, m, stap).score))) b = m; else a = m;
      }
      const net = scoreBijSlot(basis, b, stap), ervoor = scoreBijSlot(basis, a, stap);
      const onderdelen = ONDERDELEN.filter(k => Math.abs(net[k] - ervoor[k]) > EPS);
      let niveau = null;
      for (const nv of niveaus) {
        const d = Math.abs(nv.prijs - b) / b;
        if (d < 0.005 && (!niveau || d < Math.abs(niveau.prijs - b) / b)) niveau = nv;
      }
      uit.push({ richting: r > 0 ? 'omhoog' : 'omlaag', prijs: b, naar: V.label(net.score), nu: false, onderdelen, niveau });
    }
    return uit;
  }

  // ── Zin in gewone taal ────────────────────────────────────────────────────
  const TEKST = {
    C1: { 1: 'prijs boven de wolk', 0: 'prijs in de wolk', '-1': 'prijs onder de wolk' },
    C2: { 1: 'TK bullish', 0: 'tenkan gelijk aan kijun', '-1': 'TK bearish' },
    C3: { 1: 'chikou boven de prijs', 0: 'chikou op de prijs', '-1': 'chikou onder de prijs' },
    C4: { 1: 'chikou boven de wolk', 0: 'chikou in de wolk', '-1': 'chikou onder de wolk' },
    C5: { 1: 'toekomstige kumo bullish', 0: 'toekomstige kumo vlak', '-1': 'toekomstige kumo bearish' },
    C6: { 1: 'kijun stijgt', 0: 'kijun vlak', '-1': 'kijun daalt' }
  };
  /** Tekst voor één onderdeel; C1 in de wolk (−1 < C1 < 1) telt als 'in de wolk'. */
  function onderdeelTekst(k, v) {
    if (!isGetal(v)) return V.NAMES[k] + ': onbekend';
    const key = k === 'C1' ? (v >= 1 ? 1 : v <= -1 ? -1 : 0) : v > 0 ? 1 : v < 0 ? -1 : 0;
    return TEKST[k][key];
  }
  const opsom = a => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' en ' + a[a.length - 1]);
  const hoofd = s => s.charAt(0).toUpperCase() + s.slice(1);

  /** Eén zin uit C1–C6, bijv. "Prijs boven de wolk en TK bullish; alleen de chikou zit nog in de wolk." */
  function zin(punt) {
    if (!punt || !isGetal(punt.score)) return 'Nog niet genoeg gesloten candles voor een score.';
    const lbl = V.label(punt.score);
    const pos = ONDERDELEN.filter(k => (k === 'C1' ? punt[k] >= 1 : punt[k] > 0));
    const neg = ONDERDELEN.filter(k => (k === 'C1' ? punt[k] <= -1 : punt[k] < 0));
    const rest = ONDERDELEN.filter(k => !pos.includes(k) && !neg.includes(k));
    const t = ks => ks.map(k => onderdeelTekst(k, punt[k]));
    if (lbl === 'neutraal') {
      if (!pos.length && !neg.length) return hoofd(opsom(t(rest))) + '.';
      const delen = [];
      if (pos.length) delen.push('bullish: ' + opsom(t(pos)));
      if (neg.length) delen.push('bearish: ' + opsom(t(neg)));
      if (rest.length) delen.push('neutraal: ' + opsom(t(rest)));
      return 'Gemengd. ' + hoofd(delen.join('; ')) + '.';
    }
    const mee = lbl === 'sterk' ? pos : neg, tegen = lbl === 'sterk' ? neg : pos;
    const afwijkend = tegen.concat(rest);
    if (!afwijkend.length) return 'Alle zes onderdelen ' + (lbl === 'sterk' ? 'bullish' : 'bearish') + ': ' + opsom(t(mee)) + '.';
    const kort = mee.length > 3 ? t(mee.slice(0, 3)).concat([(mee.length - 3) + ' andere onderdelen']) : t(mee);
    return hoofd(opsom(kort)) + '; alleen ' + opsom(t(afwijkend)) + (afwijkend.length === 1 ? ' wijkt af.' : ' wijken af.');
  }

  // ── Bevestiging door de andere timeframes ─────────────────────────────────
  /** labels = {'1D','12H','4H'}. Hoeveel andere timeframes hebben hetzelfde label als tf. */
  function bevestiging(labels, tf) {
    const andere = ['1D', '12H', '4H'].filter(x => x !== tf && labels[x]);
    const zelfde = andere.filter(x => labels[x] === labels[tf]);
    return { tf, label: labels[tf], andere: andere.map(x => ({ tf: x, label: labels[x], gelijk: labels[x] === labels[tf] })), zelfde: zelfde.length, totaal: andere.length };
  }

  // ── Breadth en de korte brief ─────────────────────────────────────────────
  /** rijen = [{nu: label 1D, terug7: label 1D zeven candles eerder}] (alleen coins met een score). */
  function breadth(rijen) {
    const geldig = rijen.filter(r => r.nu && r.nu !== 'onvoldoende data');
    const n = geldig.length, pct = (a, f) => (a.length ? 100 * a.filter(f).length / a.length : NaN);
    const terug = geldig.filter(r => r.terug7 && r.terug7 !== 'onvoldoende data');
    const sterk = pct(geldig, r => r.nu === 'sterk'), zwak = pct(geldig, r => r.nu === 'zwak');
    const sterk7 = pct(terug, r => r.terug7 === 'sterk'), zwak7 = pct(terug, r => r.terug7 === 'zwak');
    return { n, nTerug: terug.length, sterk, zwak, neutraal: n ? 100 - sterk - zwak : NaN, sterk7, zwak7, dSterk: sterk - sterk7, dZwak: zwak - zwak7 };
  }

  const REGELS = {
    breedSterk: 50, breedZwak: 50, overwegend: 20, duidelijk: 10, iets: 5
  };

  function brede(b) {
    if (b.sterk >= REGELS.breedSterk) return 'breed sterk';
    if (b.zwak >= REGELS.breedZwak) return 'breed zwak';
    if (b.sterk - b.zwak >= REGELS.overwegend) return 'overwegend sterk';
    if (b.zwak - b.sterk >= REGELS.overwegend) return 'overwegend zwak';
    return 'gemengd';
  }

  const pr = x => (Math.round(x * 10) / 10).toLocaleString('nl-NL', { maximumFractionDigits: 0 });
  const verschil = d => {
    if (!isGetal(d)) return null;
    const a = Math.abs(d);
    if (a < REGELS.iets) return 'vrijwel gelijk';
    return (a >= REGELS.duidelijk ? 'duidelijk ' : 'iets ') + (d > 0 ? 'meer' : 'minder');
  };

  /**
   * Korte brief (3–4 zinnen) uit het BTC-label en de breadth, volgens vaste regels.
   * btc = {'1D': {score, label}, '12H': ..., '4H': ...}. Geeft {zinnen, regels: [{regel, uitkomst}]}.
   */
  function brief(btc, b) {
    const zinnen = [], regels = [];
    const l = tf => (btc && btc[tf] && btc[tf].label) || 'onvoldoende data';
    const s = tf => (btc && btc[tf] && isGetal(btc[tf].score) ? Math.round(btc[tf].score) : '–');
    zinnen.push(`BTC staat op 1D ${l('1D')} (${s('1D')}), op 12H ${l('12H')} (${s('12H')}) en op 4H ${l('4H')} (${s('4H')}).`);
    regels.push({ regel: 'Label: sterk bij een score van 65 of meer, zwak bij 35 of minder, daartussen neutraal.', uitkomst: `BTC 1D ${s('1D')} → ${l('1D')}` });
    const ps = perfectStorm(l('1D'), l('12H'), l('4H'));
    if (ps) {
      zinnen.push(ps === 'bullish' ? 'Alle drie de timeframes zijn sterk: Perfect Storm.' : 'Alle drie de timeframes zijn zwak: Perfect Storm bearish.');
      regels.push({ regel: 'Perfect Storm: 1D, 12H en 4H tegelijk sterk (of tegelijk zwak).', uitkomst: 'ja' });
    }
    if (!b || !b.n) {
      zinnen.push('Breadth is nog niet beschikbaar.');
      return { zinnen, regels };
    }
    const soort = brede(b);
    zinnen.push(`Van de ${b.n} coins staat ${pr(b.sterk)}% op 1D sterk en ${pr(b.zwak)}% op 1D zwak: de brede markt is ${soort}.`);
    regels.push({ regel: `Breed sterk: ${REGELS.breedSterk}% of meer sterk. Breed zwak: ${REGELS.breedZwak}% of meer zwak. Overwegend sterk/zwak: minstens ${REGELS.overwegend} procentpunt verschil tussen sterk en zwak. Anders gemengd.`, uitkomst: `${pr(b.sterk)}% sterk, ${pr(b.zwak)}% zwak → ${soort}` });
    const vs = verschil(b.dSterk), vz = verschil(b.dZwak);
    if (vs) {
      zinnen.push(vs === 'vrijwel gelijk' && vz === 'vrijwel gelijk'
        ? 'Ten opzichte van 7 dagen terug is dat vrijwel gelijk.'
        : `Ten opzichte van 7 dagen terug: ${vs} coins sterk (${b.dSterk > 0 ? '+' : ''}${pr(b.dSterk)} pp), ${vz} coins zwak (${b.dZwak > 0 ? '+' : ''}${pr(b.dZwak)} pp).`);
      regels.push({ regel: `Verandering t.o.v. 7 dagen terug: minder dan ${REGELS.iets} procentpunt = vrijwel gelijk; ${REGELS.iets}–${REGELS.duidelijk} = iets; ${REGELS.duidelijk} of meer = duidelijk.`, uitkomst: `sterk ${pr(b.sterk7)}% → ${pr(b.sterk)}%, zwak ${pr(b.zwak7)}% → ${pr(b.zwak)}%` });
    }
    if (!ps) {
      const richtingBtc = l('1D') === 'sterk' ? 1 : l('1D') === 'zwak' ? -1 : 0;
      const richtingMarkt = /sterk/.test(soort) ? 1 : /zwak/.test(soort) ? -1 : 0;
      const z = richtingBtc === richtingMarkt ? 'BTC en de brede markt staan dezelfde kant op.'
        : !richtingBtc || !richtingMarkt ? 'BTC en de brede markt geven samen geen eenduidig beeld.'
        : 'BTC en de brede markt staan tegenover elkaar.';
      zinnen.push(z);
      regels.push({ regel: 'Vergelijking: richting van BTC 1D (sterk/zwak/neutraal) naast de richting van de brede markt.', uitkomst: z });
    }
    return { zinnen, regels };
  }

  // ── Alles voor één coin-timeframe ─────────────────────────────────────────
  /**
   * Volledige analyse van één timeframe. reeksLengte = hoeveel scores mee terug voor sparkline en breadth.
   * Zware onderdelen (breekniveaus) niet: die rekent de pagina pas uit als je een coin opent.
   */
  function analyse(bars, tfMs, reeksLengte = 60) {
    if (!bars || bars.length < 130) return { fout: 'te weinig gesloten candles', n: bars ? bars.length : 0 };
    const s = V.scores(bars), p = s[s.length - 1];
    const lbl = V.label(p.score);
    const punten = {};
    for (const k of ONDERDELEN) punten[k] = (50 / 6) * p[k];
    return {
      n: bars.length, t: p.t, prijs: bars[bars.length - 1].c, score: p.score, label: lbl,
      punt: { C1: p.C1, C2: p.C2, C3: p.C3, C4: p.C4, C5: p.C5, C6: p.C6, score: p.score,
        tenkan: p.tenkan, kijun: p.kijun, kumoBoven: p.kumoBoven, kumoOnder: p.kumoOnder, kijunAfstandATR: p.kijunAfstandATR },
      punten,
      reeks: s.slice(-reeksLengte).map(x => ({ t: x.t, score: x.score })),
      leeftijd: leeftijd(s),
      wissels: labelWissels(s.slice(-200)),
      bijna: bijna(p),
      tegen: tegenstrijdig(p),
      wissel: volgendeWissel(bars, tfMs),
      twist: kumoTwist(bars, tfMs),
      kumo: kumoStand(bars),
      walk: kumoWalk(bars),
      rsiDiv: rsiDivergentie(bars)
    };
  }

  return {
    ONDERDELEN, REGELS, WISSEL_VENSTER,
    perfectStorm, bijna, tegenstrijdig, leeftijd, labelWissels, volgendeWissel, kumoTwist, kumoStand, kumoWalk,
    rsiWilder, rsiDivergentie, breekniveaus, onderdeelTekst, zin, bevestiging, breadth, brief, analyse
  };
});
