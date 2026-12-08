/*
 * Vantage – gegevenslaag van de scanner (browser): coinlijst, klines, analyses, cache, live prijzen.
 * Bron: Binance USDT-M futures (fapi), zoals het onderzoek. Weigert fapi (bijv. HTTP 451 in de VS), dan
 * Binance spot via data-api.binance.vision; de pagina laat dan zien welke bron gebruikt wordt.
 * Rate limits: klines alleen opnieuw ophalen nadat een candle van die timeframe gesloten is; tussendoor
 * komt alles uit de cache (ook na herladen, via localStorage). Maximaal 6 verzoeken tegelijk.
 */
(function (root) {
  'use strict';
  const V = root.VantageIchimoku, A = root.VantageAfgeleid, L = root.VantageCoinlijst;

  const TFS = [
    { k: '1D', iv: '1d', ms: 864e5, rol: 'context' },
    { k: '12H', iv: '12h', ms: 432e5, rol: 'bevestiging' },
    { k: '4H', iv: '4h', ms: 144e5, rol: 'timing' }
  ];
  const BRONNEN = {
    fapi: { id: 'fapi', naam: 'Binance USDT-M futures', basis: 'https://fapi.binance.com/fapi/v1', futures: true, ws: 'wss://fstream.binance.com/stream?streams=' },
    spot: { id: 'spot', naam: 'Binance spot (data-api.binance.vision)', basis: 'https://data-api.binance.vision/api/v3', futures: false, ws: 'wss://data-stream.binance.vision/stream?streams=' }
  };
  const CG = 'https://api.coingecko.com/api/v3';
  const CG_TTL = 60 * 60e3;
  const SLEUTEL_CG = 'vantage_cg_v2', SLEUTEL_ANALYSE = 'vantage_analyse_v2', SLEUTEL_WISSELS = 'vantage_wissels_v1';
  const BEWAAR_WISSELS = 30 * 864e5;
  const MARGE_NA_SLUITEN = 20e3;   // even wachten tot Binance de gesloten candle heeft
  const PARALLEL = 6;

  const lees = k => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  const schrijf = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const slaap = ms => new Promise(r => setTimeout(r, ms));

  const staat = {
    bron: null, bronFout: null, coins: [], perId: new Map(),
    analyses: {},            // id → {1D, 12H, 4H}
    bars: {},                // id → {tf: bars} (alleen in het geheugen)
    versheid: { coingecko: null, tf: {}, ws: null, wsVerbonden: false },
    fouten: [], luisteraars: new Set()
  };
  const meld = (soort, extra) => staat.luisteraars.forEach(f => { try { f(soort, extra); } catch (e) { console.error(e); } });

  async function haal(url, { timeout = 15000, pogingen = 3 } = {}) {
    let laatste;
    for (let p = 1; p <= pogingen; p++) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeout);
      try {
        const r = await fetch(url, { signal: ctl.signal });
        clearTimeout(timer);
        if (r.ok) return await r.json();
        const fout = new Error('HTTP ' + r.status); fout.status = r.status;
        if (r.status === 429 || r.status === 418) {          // rate limit: wachten zoals Binance vraagt
          const wacht = (+r.headers.get('retry-after') || 10) * 1000;
          laatste = fout; await slaap(Math.min(wacht, 60e3)); continue;
        }
        throw fout;
      } catch (e) {
        clearTimeout(timer);
        if (e.status) throw e;
        laatste = e.name === 'AbortError' ? new Error('time-out') : e;
        if (p < pogingen) await slaap(800 * p);
      }
    }
    throw laatste;
  }

  async function kiesBron() {
    const pogingen = [];
    for (const b of [BRONNEN.fapi, BRONNEN.spot]) {
      try {
        const info = await haal(b.basis + '/exchangeInfo', { pogingen: 2 });
        const symbolen = L.symbolenUitExchangeInfo(info, b.futures);
        if (!symbolen.size) throw new Error('geen markten');
        staat.bron = { ...b, symbolen };
        staat.bronFout = pogingen.length ? pogingen.join('; ') : null;
        return staat.bron;
      } catch (e) { pogingen.push(b.naam + ': ' + e.message); }
    }
    staat.bronFout = pogingen.join('; ');
    throw new Error('Binance is niet bereikbaar (' + staat.bronFout + ')');
  }

  async function laadMarkten() {
    const c = lees(SLEUTEL_CG);
    if (c && c.ts && Date.now() - c.ts < CG_TTL && Array.isArray(c.data) && c.data.length) { staat.versheid.coingecko = c.ts; return c.data; }
    try {
      const data = await haal(`${CG}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h`);
      if (!Array.isArray(data) || !data.length) throw new Error('lege lijst');
      const klein = data.map(x => ({ id: x.id, symbol: x.symbol, name: x.name, current_price: x.current_price, price_change_percentage_24h: x.price_change_percentage_24h, market_cap: x.market_cap }));
      schrijf(SLEUTEL_CG, { ts: Date.now(), data: klein });
      staat.versheid.coingecko = Date.now();
      return klein;
    } catch (e) {
      if (c && Array.isArray(c.data) && c.data.length) { staat.versheid.coingecko = c.ts; return c.data; } // oud, maar beter dan niets
      throw new Error('CoinGecko niet bereikbaar (' + e.message + ')');
    }
  }

  function markt(coin) { return staat.bron && (staat.bron.futures ? coin.fut : coin.spot); }

  async function laadCoins() {
    const markten = await laadMarkten();
    const b = staat.bron;
    staat.coins = L.kiesCoins(markten, b.futures ? b.symbolen : null, b.futures ? null : b.symbolen, 100);
    staat.perId = new Map(staat.coins.map(c => [c.id, c]));
    for (const c of staat.coins) { c.prijs = c.cgPrijs; c.d24 = c.cg24h; }
    return staat.coins;
  }

  const verwachtSlot = (tf, nu = Date.now()) => Math.floor((nu - MARGE_NA_SLUITEN) / tf.ms) * tf.ms - tf.ms;

  async function klines(coin, tf, limit = 300) {
    const m = markt(coin);
    if (!m) throw new Error('geen markt op ' + staat.bron.naam);
    const ruw = await haal(`${staat.bron.basis}/klines?symbol=${m.symbool}&interval=${tf.iv}&limit=${limit}`);
    const alle = ruw.map(k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
    return V.dropOpenBar(alle, tf.ms);
  }

  function compact(a) {
    if (!a || a.fout) return a;
    const r2 = x => (x === x ? Math.round(x * 100) / 100 : null);
    return { ...a, reeks: a.reeks.map(x => ({ t: x.t, score: r2(x.score) })), wissels: a.wissels.filter(w => w.t >= Date.now() - BEWAAR_WISSELS) };
  }

  /** Haal één timeframe op voor alle coins (of een selectie) en reken de analyses uit. */
  async function scanTF(tf, coins = staat.coins, voortgang) {
    let klaar = 0;
    const rij = coins.filter(c => markt(c));
    const werk = async c => {
      try {
        const bars = await klines(c, tf);
        (staat.bars[c.id] = staat.bars[c.id] || {})[tf.k] = bars;
        (staat.analyses[c.id] = staat.analyses[c.id] || {})[tf.k] = compact(A.analyse(bars, tf.ms));
      } catch (e) {
        (staat.analyses[c.id] = staat.analyses[c.id] || {})[tf.k] = { fout: e.message };
      }
      klaar++; if (voortgang) voortgang(klaar, rij.length);
    };
    const wachtrij = rij.slice();
    await Promise.all(Array.from({ length: PARALLEL }, async () => { while (wachtrij.length) await werk(wachtrij.shift()); }));
    staat.versheid.tf[tf.k] = { slot: verwachtSlot(tf), fetch: Date.now() };
    bewaarAnalyses();
    return rij.length;
  }

  function bewaarAnalyses() {
    const uit = { bron: staat.bron && staat.bron.id, tf: {} };
    for (const tf of TFS) {
      const v = staat.versheid.tf[tf.k];
      if (!v) continue;
      const coins = {};
      for (const c of staat.coins) if (staat.analyses[c.id] && staat.analyses[c.id][tf.k]) coins[c.id] = staat.analyses[c.id][tf.k];
      uit.tf[tf.k] = { ...v, coins };
    }
    if (!schrijf(SLEUTEL_ANALYSE, uit)) { try { localStorage.removeItem(SLEUTEL_ANALYSE); } catch (e) { /* vol of uitgeschakeld */ } }
  }

  /** Analyses uit de cache gebruiken als de laatste gesloten candle nog dezelfde is. Geeft de TF's die opnieuw moeten. */
  function herstelUitCache() {
    const c = lees(SLEUTEL_ANALYSE), opnieuw = [];
    for (const tf of TFS) {
      const t = c && c.bron === staat.bron.id && c.tf && c.tf[tf.k];
      const ids = t ? Object.keys(t.coins || {}) : [];
      const dekt = staat.coins.filter(x => markt(x)).every(x => ids.includes(x.id));
      if (t && t.slot === verwachtSlot(tf) && dekt) {
        for (const id of ids) if (staat.perId.has(id)) (staat.analyses[id] = staat.analyses[id] || {})[tf.k] = t.coins[id];
        staat.versheid.tf[tf.k] = { slot: t.slot, fetch: t.fetch, uitCache: true };
      } else opnieuw.push(tf);
    }
    return opnieuw;
  }

  /** TF's waarvan sinds de laatste fetch een nieuwe candle gesloten is. */
  const verouderd = () => TFS.filter(tf => !staat.versheid.tf[tf.k] || staat.versheid.tf[tf.k].slot < verwachtSlot(tf));

  /** Bars voor het dossier (uit het geheugen, anders ophalen: 3 verzoeken). */
  async function barsVoor(coin) {
    const uit = {};
    await Promise.all(TFS.map(async tf => {
      const m = staat.bars[coin.id] && staat.bars[coin.id][tf.k];
      if (m && m.length && m[m.length - 1].t === verwachtSlot(tf)) { uit[tf.k] = m; return; }
      try {
        const bars = await klines(coin, tf);
        (staat.bars[coin.id] = staat.bars[coin.id] || {})[tf.k] = bars;
        (staat.analyses[coin.id] = staat.analyses[coin.id] || {})[tf.k] = compact(A.analyse(bars, tf.ms));
        uit[tf.k] = bars;
      } catch (e) { uit[tf.k] = null; }
    }));
    return uit;
  }

  // ── Labelwissels (feed, max. 30 dagen, lokaal) ──────────────────────────
  /** Voegt de wissels uit de analyses samen met de opgeslagen lijst. Geeft {alle, nieuw, eersteKeer}. */
  function verwerkWissels() {
    const opgeslagen = lees(SLEUTEL_WISSELS);
    const eersteKeer = !Array.isArray(opgeslagen);
    const grens = Date.now() - BEWAAR_WISSELS;
    const map = new Map();
    for (const w of opgeslagen || []) if (w && w.t >= grens) map.set(w.id + '|' + w.tf + '|' + w.t, w);
    const nieuw = [];
    for (const c of staat.coins) {
      for (const tf of TFS) {
        const a = staat.analyses[c.id] && staat.analyses[c.id][tf.k];
        if (!a || a.fout) continue;
        for (const w of a.wissels || []) {
          if (w.t < grens) continue;
          const key = c.id + '|' + tf.k + '|' + w.t;
          if (map.has(key)) continue;
          const item = { id: c.id, sym: c.symbool, tf: tf.k, t: w.t, sluit: w.t + tf.ms, van: w.van, naar: w.naar };
          map.set(key, item);
          // alleen wissels op de laatst gesloten candle zijn "nieuw" (voor meldingen)
          if (w.t === a.t) nieuw.push(item);
        }
      }
    }
    const alle = [...map.values()].sort((a, b) => b.sluit - a.sluit || a.sym.localeCompare(b.sym));
    schrijf(SLEUTEL_WISSELS, alle);
    return { alle, nieuw: eersteKeer ? [] : nieuw, eersteKeer };
  }

  // ── Live prijzen (WebSocket, miniTicker) ────────────────────────────────
  let ws = null, wsPogingen = 0, wsTimer = null;
  function startLive() {
    stopLive();
    const coins = staat.coins.filter(c => markt(c));
    if (!coins.length || typeof WebSocket === 'undefined') return;
    const perSym = new Map(coins.map(c => [markt(c).symbool, c]));
    const streams = [...perSym.keys()].slice(0, 190).map(s => s.toLowerCase() + '@miniTicker').join('/');
    try { ws = new WebSocket(staat.bron.ws + streams); } catch (e) { return; }
    ws.onopen = () => { wsPogingen = 0; staat.versheid.wsVerbonden = true; meld('live'); };
    ws.onmessage = ev => {
      let d; try { d = JSON.parse(ev.data).data; } catch (e) { return; }
      const c = d && perSym.get(d.s);
      if (!c) return;
      const f = markt(c).factor || 1, slot = +d.c, open = +d.o;
      c.prijs = slot / f; c.d24 = open ? (slot / open - 1) * 100 : c.d24;
      staat.versheid.ws = Date.now();
      meld('prijs', c);
    };
    ws.onclose = () => {
      staat.versheid.wsVerbonden = false; meld('live');
      if (ws === null) return;
      wsTimer = setTimeout(startLive, Math.min(60e3, 2000 * 2 ** wsPogingen++));
    };
    ws.onerror = () => { /* onclose volgt */ };
  }
  function stopLive() {
    clearTimeout(wsTimer);
    if (ws) { const w = ws; ws = null; try { w.close(); } catch (e) { /* al dicht */ } }
  }

  // ── Marktgegevens (Klimaat) ─────────────────────────────────────────────
  async function marktgegevens() {
    const uit = {};
    try {
      const g = await haal(CG + '/global', { pogingen: 1 });
      const d = g && g.data;
      if (d) uit.global = { dominantie: d.market_cap_percentage && d.market_cap_percentage.btc, marktwaarde: d.total_market_cap && d.total_market_cap.usd, volume: d.total_volume && d.total_volume.usd, ts: Date.now() };
    } catch (e) { uit.globalFout = e.message; }
    try {
      const f = await haal('https://api.alternative.me/fng/?limit=1', { pogingen: 1 });
      const i = f && f.data && f.data[0];
      if (i) uit.fng = { waarde: +i.value, klasse: i.value_classification, ts: +i.timestamp * 1000 };
    } catch (e) { uit.fngFout = e.message; }
    return uit;
  }

  root.VantageData = {
    TFS, BRONNEN, staat, kiesBron, laadCoins, scanTF, herstelUitCache, verouderd, verwachtSlot, barsVoor, klines, markt,
    verwerkWissels, startLive, stopLive, marktgegevens, lees, schrijf,
    op: f => staat.luisteraars.add(f)
  };
})(typeof self !== 'undefined' ? self : this);
