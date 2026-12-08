/*
 * Vantage – portfolio (handmatig, alleen in deze browser) en meldingen bij labelwissels.
 * Geen AI-import, geen sleutels. Alles staat in localStorage van de bezoeker.
 */
(function () {
  'use strict';
  const D = window.VantageData;
  const app = () => window.VantageApp;
  const $ = s => document.querySelector(s);
  const SLEUTEL_PORT = 'ichimoku_portfolio';
  const SLEUTEL_MELD = 'vantage_meldingen_v1', SLEUTEL_HIST = 'vantage_meldingen_historie_v1';
  const isGetal = x => typeof x === 'number' && x === x;

  // ── Portfolio ────────────────────────────────────────────────────────────
  let port = [];
  try { port = JSON.parse(localStorage.getItem(SLEUTEL_PORT) || '[]').filter(h => h && h.symbol); } catch (e) { port = []; }
  const bewaar = () => { try { localStorage.setItem(SLEUTEL_PORT, JSON.stringify(port.map(h => ({ symbol: h.symbol, amount: h.amount, avgBuy: h.avgBuy || null })))); } catch (e) { /* vol */ } };
  let laatstePrijsTeken = 0;
  const losPrijs = {};       // symbool → prijs (coins die niet in de scannerlijst staan)
  let losGehaald = 0;

  const coinVoor = sym => D.staat.coins.find(c => c.symbool === sym);
  const prijsVan = sym => { const c = coinVoor(sym); return c && isGetal(c.prijs) ? c.prijs : losPrijs[sym]; };

  async function haalLossePrijzen() {
    const nodig = port.map(h => h.symbol).filter(s => !coinVoor(s));
    if (!nodig.length || Date.now() - losGehaald < 60e3) return;
    losGehaald = Date.now();
    try {
      const r = await fetch('https://data-api.binance.vision/api/v3/ticker/price?symbols=' + encodeURIComponent(JSON.stringify(nodig.map(s => s + 'USDT'))));
      if (!r.ok) return;
      for (const t of await r.json()) losPrijs[t.symbol.replace(/USDT$/, '')] = +t.price;
      teken();
    } catch (e) { /* geen prijs: dan '–' */ }
  }

  function teken() {
    const el = $('#portfolio-tabel');
    if (!el) return;
    const A = app();
    const rijen = port.map((h, i) => {
      const p = prijsVan(h.symbol), waarde = isGetal(p) ? p * h.amount : NaN;
      const pnl = isGetal(p) && h.avgBuy ? (p / h.avgBuy - 1) * 100 : NaN;
      const c = coinVoor(h.symbol), x = c && A.a(c.id, '1D');
      return { h, i, p, waarde, pnl, c, x };
    });
    const totaal = rijen.reduce((s, r) => s + (isGetal(r.waarde) ? r.waarde : 0), 0);
    el.innerHTML = (port.length ? `<div class="tabelscroll"><table class="tabel"><thead><tr><th>Coin</th><th class="num">Aantal</th><th class="num">Prijs</th><th class="num">Waarde</th><th class="num">t.o.v. aankoop</th><th>1D</th><th><span class="sr">Verwijderen</span></th></tr></thead><tbody>
      ${rijen.map(r => `<tr><td>${r.c ? `<button class="coinlink" type="button" data-coin="${A.esc(r.c.id)}">${A.esc(r.h.symbol)}</button>` : A.esc(r.h.symbol)}</td>
        <td class="num">${A.getal(r.h.amount, r.h.amount < 10 ? 4 : 2)}</td><td class="num">${isGetal(r.p) ? '$' + A.prijs(r.p) : '–'}</td><td class="num">${isGetal(r.waarde) ? '$' + A.getal(r.waarde, 0) : '–'}</td>
        <td class="num ${r.pnl > 0 ? 'k-pos' : r.pnl < 0 ? 'k-neg' : ''}">${isGetal(r.pnl) ? A.pct(r.pnl) : '–'}</td><td>${r.x ? A.pill(r.x.label) : '<span class="klein">–</span>'}</td>
        <td><button class="verwijder" type="button" data-weg="${r.i}" aria-label="${A.esc(r.h.symbol)} verwijderen">✕</button></td></tr>`).join('')}
      </tbody></table></div><p class="klein" style="margin-top:6px">Totaal: <span class="num">$${A.getal(totaal, 0)}</span>. Het 1D-label is de structuurscore van die coin, geen advies.</p>`
      : '<p class="klein">Nog geen holdings. Voeg ze hieronder toe; ze blijven alleen in deze browser.</p>') +
      '';
    const wis = $('#port-wis'); if (wis) wis.classList.toggle('verborgen', !port.length);

    haalLossePrijzen();
  }

  async function krakenImport() {
    const st = $('#kraken-status');
    st.textContent = 'Verbinden met localhost:3001…';
    try {
      const ok = await fetch('http://localhost:3001/status', { signal: AbortSignal.timeout(3000) });
      if (!ok.ok) throw new Error('proxy niet bereikbaar');
      const r = await fetch('http://localhost:3001/portfolio', { signal: AbortSignal.timeout(15000) });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'onbekende fout');
      for (const it of d.holdings) {
        const sym = String(it.symbol).toUpperCase(), i = port.findIndex(h => h.symbol === sym);
        if (i >= 0) port[i].amount = +it.amount; else port.push({ symbol: sym, amount: +it.amount, avgBuy: null });
      }
      bewaar(); teken();
      $('#kraken-status').textContent = d.holdings.length + ' posities geïmporteerd.';
    } catch (e) {
      st.textContent = 'Niet gelukt: ' + e.message + '. Dit werkt alleen als je kraken-proxy.js zelf lokaal draait.';
    }
  }

  document.addEventListener('submit', e => {
    if (e.target.id !== 'port-form') return;
    e.preventDefault();
    const sym = $('#port-sym').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const aantal = parseFloat($('#port-aantal').value), aankoop = parseFloat($('#port-aankoop').value);
    if (!sym || !(aantal > 0)) return;
    const i = port.findIndex(h => h.symbol === sym), h = { symbol: sym, amount: aantal, avgBuy: aankoop > 0 ? aankoop : null };
    if (i >= 0) port[i] = h; else port.push(h);
    losGehaald = 0; bewaar(); teken();
    $('#port-sym').focus();
  });

  // ── Meldingen bij labelwissels ───────────────────────────────────────────
  const leesJson = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v === null ? d : v; } catch (e) { return d; } };
  const schrijfJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* vol */ } };
  let meld = leesJson(SLEUTEL_MELD, null), hist = leesJson(SLEUTEL_HIST, []);
  if (!Array.isArray(meld)) {
    // eenmalig overnemen uit de oude scanner (bullish/bearish/neutral per timeframe)
    const oud = leesJson('ichimoku_alerts', []), tf = { tf_4h: '4H', tf_12h: '12H', tf_1d: '1D', any: 'elk' }, l = { bullish: 'sterk', bearish: 'zwak', neutral: 'neutraal' };
    meld = (Array.isArray(oud) ? oud : []).filter(x => x && tf[x.tf] && l[x.signal]).map(x => ({ id: x.id || Date.now(), coinId: x.coinId, sym: x.symbol, tf: tf[x.tf], label: l[x.signal] }));
    schrijfJson(SLEUTEL_MELD, meld);
  }
  if (!Array.isArray(hist)) hist = [];

  let coinsInSelect = -1;
  function tekenMeldingen() {
    const el = $('#meldingen-lijst');
    if (!el) return;
    const A = app(), coins = D.staat.coins.filter(c => D.markt(c));
    const sel = $('#meld-coin');
    if (sel && coinsInSelect !== coins.length) {
      const huidig = sel.value;
      sel.innerHTML = '<option value="">Coin…</option>' + coins.map(c => `<option value="${A.esc(c.id)}"${c.id === huidig ? ' selected' : ''}>${A.esc(c.symbool)}</option>`).join('');
      coinsInSelect = coins.length;
    }
    const st = $('#meld-toestemming-status');
    if (st) st.textContent = typeof Notification === 'undefined' ? 'niet ondersteund' : Notification.permission === 'granted' ? 'toegestaan' : Notification.permission === 'denied' ? 'geblokkeerd in de browser' : '';
    el.innerHTML = (meld.length ? `<ul class="lijst">${meld.map(m => `<li><b>${A.esc(m.sym)}</b><span class="pill">${m.tf === 'elk' ? 'ELKE TF' : m.tf}</span><span>wordt ${m.label === 'elk' ? 'iets anders' : A.pill(m.label)}</span>
        <button class="verwijder" type="button" data-meldweg="${A.esc(String(m.id))}" aria-label="Melding ${A.esc(m.sym)} verwijderen">✕</button></li>`).join('')}</ul>` : '<p class="klein">Nog geen meldingen ingesteld.</p>') +
      (hist.length ? `<div class="dagkop">Laatste meldingen</div><ul class="lijst">${hist.slice(0, 10).map(h => `<li><span class="klein num">${A.esc(A.utcDatum(h.ts))} ${A.esc(A.utcTijd(h.ts))}</span><b>${A.esc(h.sym)}</b><span class="pill">${h.tf}</span><span>${A.esc(h.van)} → ${A.esc(h.naar)}</span></li>`).join('')}</ul>` : '');
  }

  document.addEventListener('submit', e => {
    if (e.target.id !== 'meld-form') return;
    e.preventDefault();
    const c = D.staat.perId.get($('#meld-coin').value);
    if (!c) return;
    meld.push({ id: Date.now(), coinId: c.id, sym: c.symbool, tf: $('#meld-tf').value, label: $('#meld-label').value });
    schrijfJson(SLEUTEL_MELD, meld); tekenMeldingen();
  });

  function toast(tekst) {
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = tekst;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 7000);
  }

  function controleerMeldingen(nieuw) {
    for (const w of nieuw) {
      for (const m of meld) {
        if (m.coinId !== w.id || (m.tf !== 'elk' && m.tf !== w.tf) || (m.label !== 'elk' && m.label !== w.naar)) continue;
        const tekst = `${w.sym} ${w.tf}: ${w.van} → ${w.naar}`;
        hist.unshift({ ts: w.sluit, sym: w.sym, tf: w.tf, van: w.van, naar: w.naar });
        toast('Labelwissel: ' + tekst);
        try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Vantage: ' + tekst, { body: 'Beschrijving van de structuur, geen voorspelling.' }); } catch (e) { /* niet ondersteund */ }
        break;
      }
    }
    hist = hist.slice(0, 50); schrijfJson(SLEUTEL_HIST, hist);
    tekenMeldingen();
  }

  const volgtCoin = id => meld.some(m => m.coinId === id && m.tf === 'elk' && m.label === 'elk');
  function wisselVolg(c) {
    if (!c) return;
    if (volgtCoin(c.id)) meld = meld.filter(m => !(m.coinId === c.id && m.tf === 'elk' && m.label === 'elk'));
    else meld.push({ id: Date.now(), coinId: c.id, sym: c.symbool, tf: 'elk', label: 'elk' });
    schrijfJson(SLEUTEL_MELD, meld);
  }

  document.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.weg !== undefined) { port.splice(+t.dataset.weg, 1); bewaar(); teken(); }
    if (t.id === 'port-wis' && confirm('Alle holdings uit deze browser wissen?')) { port = []; bewaar(); teken(); }
    if (t.id === 'kraken-import') krakenImport();
    if (t.dataset.meldweg !== undefined) { meld = meld.filter(m => String(m.id) !== t.dataset.meldweg); schrijfJson(SLEUTEL_MELD, meld); tekenMeldingen(); }
    if (t.id === 'meld-toestemming' && typeof Notification !== 'undefined') { await Notification.requestPermission(); tekenMeldingen(); }
  });

  window.VantagePortfolio = { teken, tekenMeldingen, prijzenBijgewerkt: () => { if (app() && app().ui.tab === 'klimaat' && Date.now() - laatstePrijsTeken > 10e3) { laatstePrijsTeken = Date.now(); teken(); } }, controleerMeldingen, volgtCoin, wisselVolg };
})();
