/*
 * Vantage – Ichimoku-rekenmodule (structuurscore 0–100 per timeframe)
 *
 * Definities identiek aan het onderzoek VANTAGE-SCORE-01
 * (repo vantage-bot-v2, research/vantage_score_01/OPZET.md en analyse.py, commit 82ea7d3).
 * Uitkomst van dat onderzoek: geen onderbouwde ongelijke gewichten; de score is een
 * BESCHRIJVENDE structuurscore met gelijke gewichten op C1–C6, geen koopsignaal.
 *
 * Werkt in de browser (window.VantageIchimoku) en in Node (require).
 * Invoer: bars = [{t, o, h, l, c}, ...] oplopend in tijd, ALLEEN GESLOTEN candles
 * (gebruik dropOpenBar). Score op index i gebruikt alleen bars <= i.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VantageIchimoku = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TENKAN = 9, KIJUN = 26, SENKOU_B = 52, SHIFT = 25, CHIKOU_CLOUD = 50;
  const SLOPE_BARS = 5, SLOPE_MIN = 0.002, ATR_LEN = 14;
  const NAMES = {
    C1: 'Prijs t.o.v. kumo',
    C2: 'TK-relatie',
    C3: 'Chikou t.o.v. prijs',
    C4: 'Chikou t.o.v. kumo',
    C5: 'Toekomstige kumo',
    C6: 'Kijunhelling'
  };

  const sign = x => (x !== x ? NaN : x > 0 ? 1 : x < 0 ? -1 : 0);
  const at = (a, i) => (i >= 0 && i < a.length ? a[i] : NaN);

  function donchian(bars, n) {
    const out = new Array(bars.length).fill(NaN);
    for (let i = n - 1; i < bars.length; i++) {
      let hi = -Infinity, lo = Infinity;
      for (let j = i - n + 1; j <= i; j++) { if (bars[j].h > hi) hi = bars[j].h; if (bars[j].l < lo) lo = bars[j].l; }
      out[i] = (hi + lo) / 2;
    }
    return out;
  }

  function atrWilder(bars, n = ATR_LEN) {
    const len = bars.length, tr = new Array(len), out = new Array(len).fill(NaN);
    for (let i = 0; i < len; i++) {
      const b = bars[i];
      tr[i] = i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c));
    }
    if (len < n) return out;
    let s = 0; for (let i = 0; i < n; i++) s += tr[i];
    out[n - 1] = s / n;
    for (let i = n; i < len; i++) out[i] = (out[i - 1] * (n - 1) + tr[i]) / n;
    return out;
  }

  function lines(bars) {
    const ten = donchian(bars, TENKAN), kij = donchian(bars, KIJUN), sb = donchian(bars, SENKOU_B);
    const sa = ten.map((x, i) => (x + kij[i]) / 2);
    return { ten, kij, sa, sb };
  }

  /** Onderdelen C1–C6 (−1 … +1) en extra informatie per bar. */
  function components(bars) {
    const { ten, kij, sa, sb } = lines(bars);
    const atr = atrWilder(bars);
    const n = bars.length, out = [];
    for (let i = 0; i < n; i++) {
      const c = bars[i].c;
      const a25 = at(sa, i - SHIFT), b25 = at(sb, i - SHIFT);
      const top = Math.max(a25, b25), bot = Math.min(a25, b25);
      let C1 = NaN;
      if (a25 === a25 && b25 === b25) {
        if (c > top) C1 = 1; else if (c < bot) C1 = -1;
        else { const w = top - bot; const pos = (c - bot) / (w === 0 ? 1 : w); C1 = (2 * pos - 1) * 0.5; }
      }
      const C2 = sign(ten[i] - kij[i]);
      const C3 = i >= SHIFT ? sign(c - bars[i - SHIFT].c) : NaN;
      const a50 = at(sa, i - CHIKOU_CLOUD), b50 = at(sb, i - CHIKOU_CLOUD);
      const C4 = (a50 === a50 && b50 === b50) ? (c > Math.max(a50, b50) ? 1 : c < Math.min(a50, b50) ? -1 : 0) : NaN;
      const C5 = sign(sa[i] - sb[i]);
      const sl = (kij[i] - at(kij, i - SLOPE_BARS)) / kij[i];
      const C6 = sl !== sl ? NaN : sl > SLOPE_MIN ? 1 : sl < -SLOPE_MIN ? -1 : 0;
      out.push({
        t: bars[i].t, C1, C2, C3, C4, C5, C6,
        // informatie zonder punten (onderzoek: niet onderbouwd als onderdeel van de score)
        kijunAfstandATR: (c - kij[i]) / atr[i],
        tenkan: ten[i], kijun: kij[i], kumoBoven: top, kumoOnder: bot
      });
    }
    return out;
  }

  /** Structuurscore 0–100 (50 + 50 × gemiddelde van C1–C6); NaN als nog niet genoeg data. */
  function scoreOf(p) {
    const v = [p.C1, p.C2, p.C3, p.C4, p.C5, p.C6];
    if (v.some(x => x !== x)) return NaN;
    const s = 50 + 50 * (v.reduce((a, b) => a + b, 0) / 6);
    return Math.min(100, Math.max(0, s));
  }

  function scores(bars) { return components(bars).map(p => ({ ...p, score: scoreOf(p) })); }

  /** Laatste gesloten bar met score, onderdelen in punten (elk onderdeel max ±8,33). */
  function latest(bars) {
    const s = scores(bars), p = s[s.length - 1];
    if (!p) return null;
    const punten = {};
    for (const k of Object.keys(NAMES)) punten[k] = (50 / 6) * p[k];
    return { ...p, punten, namen: NAMES };
  }

  /** Haal een nog lopende candle weg: tfMs = duur van de timeframe in ms. */
  function dropOpenBar(bars, tfMs, now = Date.now()) {
    return bars.length && bars[bars.length - 1].t + tfMs > now ? bars.slice(0, -1) : bars;
  }

  /** Label voor de UI (beschrijvend, geen signaal). */
  function label(score) {
    if (score !== score) return 'onvoldoende data';
    if (score >= 85) return 'volledig bullish';
    if (score >= 65) return 'bullish';
    if (score > 35) return 'neutraal';
    if (score > 15) return 'bearish';
    return 'volledig bearish';
  }

  return { components, scores, scoreOf, latest, dropOpenBar, label, lines, atrWilder, NAMES, TF_MS: { '4H': 4 * 3600e3, '12H': 12 * 3600e3, '1D': 24 * 3600e3 } };
});
