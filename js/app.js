/*
 * Vantage – pagina's: Klimaat, Scanner, Coin, Record (+ Bot-link als localStorage['vantage_bot_url'] gezet is).
 * Alles beschrijvend: de score zegt hoe de Ichimoku-structuur er nu bij staat, geen voorspelling.
 */
(function () {
  'use strict';
  const V = window.VantageIchimoku, A = window.VantageAfgeleid, D = window.VantageData;
  const TFS = D.TFS, TF = Object.fromEntries(TFS.map(t => [t.k, t]));
  const $ = s => document.querySelector(s);
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isGetal = x => typeof x === 'number' && x === x;
  const NL = 'nl-NL';

  // ── Opmaak ───────────────────────────────────────────────────────────────
  const getal = (x, d = 0) => (isGetal(x) ? x.toLocaleString(NL, { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const score = x => (isGetal(x) ? Math.round(x).toString() : '–');
  function prijs(p) {
    if (!isGetal(p)) return '–';
    const d = p >= 1000 ? 1 : p >= 10 ? 2 : p >= 1 ? 3 : p >= 0.01 ? 4 : 8;
    return p.toLocaleString(NL, { minimumFractionDigits: Math.min(d, 2), maximumFractionDigits: p < 0.01 ? 0 : d, ...(p < 0.01 ? { maximumSignificantDigits: 4 } : {}) });
  }
  const pct = (x, d = 1) => (isGetal(x) ? (x > 0 ? '+' : '') + getal(x, d) + '%' : '–');
  const pp = x => (isGetal(x) ? (x > 0 ? '+' : '') + getal(x, 0) + ' pp' : '–');
  const pad = n => String(n).padStart(2, '0');
  const utcTijd = t => { const d = new Date(t); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ' UTC'; };
  const DAGEN = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'], MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const utcDatum = t => { const d = new Date(t); return DAGEN[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MAANDEN[d.getUTCMonth()]; };
  const dagSleutel = t => new Date(t).toISOString().slice(0, 10);
  function geleden(t) {
    if (!t) return 'nog niet';
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return s + ' s geleden';
    if (s < 3600) return Math.round(s / 60) + ' min geleden';
    if (s < 86400) return Math.round(s / 3600) + ' uur geleden';
    return Math.round(s / 86400) + ' dagen geleden';
  }
  const LABEL = { sterk: 'STERK', neutraal: 'NEUTRAAL', zwak: 'ZWAK' };
  const pill = l => (LABEL[l] ? `<span class="pill ${l}">${LABEL[l]}</span>` : '<span class="pill">GEEN DATA</span>');
  const kleur = l => (LABEL[l] ? 'k-' + l : '');
  const kleurVar = l => (l === 'sterk' ? 'var(--sterk)' : l === 'zwak' ? 'var(--zwak)' : 'var(--neutraal)');
  const naamC = k => k + ' ' + V.NAMES[k];

  // ── Toestand van de pagina ───────────────────────────────────────────────
  const ui = { tab: 'klimaat', sortTF: '1D', sortRichting: -1, sortRang: false, filter: 'alles', zoek: '', coin: null, dossierTF: '1D',
    wissels: [], wisselsDagen: 7, bijnaAlles: false, laden: true, fout: null, voortgang: null, markt: null, record: null, recordPeriode: '90' };

  const a = (id, tf) => { const x = D.staat.analyses[id]; return x && x[tf] && !x[tf].fout ? x[tf] : null; };
  const labels = id => Object.fromEntries(TFS.map(t => [t.k, a(id, t.k) ? a(id, t.k).label : null]));
  const storm = id => { const l = labels(id); return A.perfectStorm(l['1D'], l['12H'], l['4H']); };
  const coinVan = id => D.staat.perId.get(id);

  // ── Tabs en adres (#klimaat, #scanner, #coin/<id>, #record) ──────────────
  const TABS = ['klimaat', 'scanner', 'coin', 'record'];
  function naarTab(tab, coinId, vanAdres) {
    if (!TABS.includes(tab)) tab = 'klimaat';
    ui.tab = tab;
    if (tab === 'coin' && coinId) ui.coin = coinId;
    for (const t of TABS) {
      $('#tab-' + t).classList.toggle('actief', t === tab);
      const k = $('#knop-' + t); k.setAttribute('aria-selected', String(t === tab)); k.tabIndex = t === tab ? 0 : -1;
    }
    const adres = '#' + tab + (tab === 'coin' && ui.coin ? '/' + encodeURIComponent(ui.coin) : '');
    if (!vanAdres && location.hash !== adres) history.pushState(null, '', adres);
    teken();
    if (!vanAdres) window.scrollTo(0, 0);
    if (tab === 'coin') laadDossier();
    if (tab === 'record' && !ui.record) laadRecord();
  }
  function leesAdres() {
    const h = decodeURIComponent(location.hash.replace(/^#/, ''));
    const [tab, id] = h.split('/');
    naarTab(tab || 'klimaat', id, true);
  }
  window.addEventListener('popstate', leesAdres);
  const openCoin = id => naarTab('coin', id);

  // ── Kop, voettekst ───────────────────────────────────────────────────────
  function tekenTijd() {
    const n = new Date();
    $('#tijd').innerHTML = `<span class="num">${esc(utcDatum(n) + ' ' + n.getUTCFullYear())} · ${esc(utcTijd(n))}</span><br><span class="num">${pad(n.getHours())}:${pad(n.getMinutes())} lokaal</span>`;
  }
  function tekenVoet() {
    const s = D.staat, regels = [];
    if (s.bron) regels.push(`bron: ${esc(s.bron.naam)}${s.bron.id === 'spot' ? ' (futures niet bereikbaar vanaf deze verbinding)' : ''}`);
    for (const tf of TFS) {
      const v = s.versheid.tf[tf.k];
      regels.push(v ? `${tf.k} gesloten ${esc(utcDatum(v.slot + tf.ms))} ${esc(utcTijd(v.slot + tf.ms))} · laatste fetch ${esc(geleden(v.fetch))}${v.uitCache ? ' (uit cache)' : ''}` : `${tf.k}: nog niet geladen`);
    }
    regels.push(`coinlijst (CoinGecko): ${esc(geleden(s.versheid.coingecko))}`);
    regels.push(`live prijzen: ${s.versheid.wsVerbonden ? 'verbonden' : 'niet verbonden'}${s.versheid.ws ? ' · laatste update ' + esc(geleden(s.versheid.ws)) : ''}`);
    $('#bronnen').innerHTML = regels.map(r => `<div>${r}</div>`).join('');
  }
  function tekenStatus() {
    const el = $('#status');
    if (ui.fout) el.innerHTML = `<span class="k-zwak">${esc(ui.fout)}</span>`;
    else if (ui.voortgang) el.textContent = ui.voortgang;
    else el.textContent = '';
  }

  // ── Sparkline en schaal ──────────────────────────────────────────────────
  function sparkline(reeks, label) {
    const r = (reeks || []).filter(x => isGetal(x.score));
    if (r.length < 2) return '';
    const W = 160, H = 34, x = i => (i / (r.length - 1)) * W, y = s => H - 2 - (s / 100) * (H - 4);
    const pts = r.map((p, i) => x(i).toFixed(1) + ',' + y(p.score).toFixed(1)).join(' ');
    const laatste = r[r.length - 1].score;
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Verloop van de score over de laatste ${r.length} candles, nu ${score(laatste)}">
      <line x1="0" x2="${W}" y1="${y(65)}" y2="${y(65)}" stroke="#2bb59f" stroke-opacity=".35" stroke-dasharray="3 3"/>
      <line x1="0" x2="${W}" y1="${y(35)}" y2="${y(35)}" stroke="#f0605d" stroke-opacity=".35" stroke-dasharray="3 3"/>
      <polyline points="${pts}" fill="none" stroke="${kleurVar(label)}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
  }
  const balkje = (s, l) => `<span class="balkje" aria-hidden="true"><i style="width:${isGetal(s) ? Math.max(2, s) : 0}%;background:${kleurVar(l)}"></i></span>`;

  // ══ KLIMAAT ═════════════════════════════════════════════════════════════
  function breadthNu() {
    const rijen = D.staat.coins.filter(c => a(c.id, '1D')).map(c => {
      const x = a(c.id, '1D'), r = x.reeks, terug = r.length >= 8 ? r[r.length - 8].score : NaN;
      return { nu: x.label, terug7: isGetal(terug) ? V.label(terug) : null };
    });
    return A.breadth(rijen);
  }

  function tekenKlimaat() {
    const btc = 'bitcoin', heeftBtc = !!a(btc, '1D');
    $('#btc-vakken').innerHTML = TFS.map(tf => {
      const x = a(btc, tf.k);
      return `<button class="tfvak" type="button" data-coin="${btc}" aria-label="BTC ${tf.k}: score ${x ? score(x.score) : 'onbekend'}, ${x ? x.label : 'geen data'}. Open het dossier.">
        <span class="tf">${tf.k} · ${tf.rol}</span><span class="getal ${x ? kleur(x.label) : ''}">${x ? score(x.score) : '–'}</span>${x ? pill(x.label) : pill(null)}${balkje(x && x.score, x && x.label)}</button>`;
    }).join('');
    const ps = storm(btc);
    $('#btc-extra').innerHTML = heeftBtc
      ? (ps ? `<span class="pill storm ${ps === 'bearish' ? 'bearish' : ''}">PERFECT STORM${ps === 'bearish' ? ' BEARISH' : ''}</span> ` : '') +
        `<span class="klein">Leeftijd 1D-label: <span class="num">${a(btc, '1D').leeftijd ? a(btc, '1D').leeftijd.candles + (a(btc, '1D').leeftijd.minstens ? '+' : '') : '–'}</span> dagen</span>`
      : '<span class="klein">BTC wordt geladen…</span>';

    const b = breadthNu();
    if (b.n) {
      $('#breadth').innerHTML = `
        <div class="breadth-cijfers">
          <div><div class="klein">1D sterk</div><div class="getal k-sterk">${getal(b.sterk)}%</div><div class="klein num">${pp(b.dSterk)} t.o.v. 7 d</div></div>
          <div><div class="klein">1D neutraal</div><div class="getal k-neutraal">${getal(b.neutraal)}%</div><div class="klein num">&nbsp;</div></div>
          <div><div class="klein">1D zwak</div><div class="getal k-zwak">${getal(b.zwak)}%</div><div class="klein num">${pp(b.dZwak)} t.o.v. 7 d</div></div>
        </div>
        <div class="breadth-balk" role="img" aria-label="${getal(b.sterk)}% sterk, ${getal(b.neutraal)}% neutraal, ${getal(b.zwak)}% zwak">
          <i style="width:${b.sterk}%;background:var(--sterk)"></i><i style="width:${b.neutraal}%;background:var(--neutraal);opacity:.55"></i><i style="width:${b.zwak}%;background:var(--zwak)"></i></div>
        <div class="klein">${b.n} coins met een 1D-score. 7 dagen terug: <span class="num">${getal(b.sterk7)}%</span> sterk, <span class="num">${getal(b.zwak7)}%</span> zwak (berekend uit dezelfde dagcandles).</div>`;
    } else $('#breadth').innerHTML = '<p class="klein">Wordt geladen…</p>';

    const btcLabels = Object.fromEntries(TFS.map(t => [t.k, a(btc, t.k) ? { score: a(btc, t.k).score, label: a(btc, t.k).label } : null]));
    if (heeftBtc) {
      const br = A.brief(btcLabels, b.n ? b : null);
      $('#brief').innerHTML = br.zinnen.map(z => `<p>${esc(z)}</p>`).join('') +
        `<details><summary>Waarom, volgens de regel</summary><table class="regels"><tbody>${br.regels.map(r => `<tr><td>${esc(r.regel)}</td><td>${esc(r.uitkomst)}</td></tr>`).join('')}</tbody></table>
        <p class="klein" style="margin-top:8px">De brief wordt elke keer met dezelfde vaste regels opgebouwd uit het BTC-label en de breadth. Er zit geen oordeel of verwachting in.</p></details>`;
    } else $('#brief').innerHTML = '<p class="klein">Wordt geladen…</p>';

    tekenKalender();
    tekenMarkt();
    if (window.VantagePortfolio) window.VantagePortfolio.teken();
  }

  function tekenKalender() {
    const nu = Date.now(), tot = nu + 7 * 864e5, items = [];
    for (const c of D.staat.coins) for (const tf of [TF['1D'], TF['12H']]) {
      const x = a(c.id, tf.k);
      if (x && x.twist && x.twist.t >= nu - tf.ms && x.twist.t <= tot) items.push({ c, tf: tf.k, ...x.twist });
    }
    items.sort((p, q) => p.t - q.t || (p.tf === '1D' ? -1 : 1) || p.c.rang - q.c.rang);
    if (!items.length) { $('#kalender').innerHTML = '<p class="klein">Geen kumo twist op 1D of 12H in de komende 7 dagen (of nog aan het laden).</p>'; return; }
    let html = '', dag = '';
    for (const i of items) {
      const d = utcDatum(i.t);
      if (d !== dag) { if (dag) html += '</ul>'; html += `<div class="dagkop">${esc(d)}</div><ul class="lijst">`; dag = d; }
      html += `<li><span class="pill">${i.tf}</span><button class="coinlink" type="button" data-coin="${esc(i.c.id)}">${esc(i.c.symbool)}</button>
        <span>kumo wordt <span class="${i.naar === 'bullish' ? 'k-sterk' : 'k-zwak'}">${i.naar}</span></span><span class="klein num">${i.tf === '12H' ? esc(utcTijd(i.t)) + ' · ' : ''}over ${i.over} candles</span></li>`;
    }
    $('#kalender').innerHTML = html + '</ul>';
  }

  async function laadMarkt() {
    ui.markt = await D.marktgegevens();
    tekenMarkt();
  }
  function tekenMarkt() {
    const m = ui.markt, el = $('#markt');
    if (!m) { el.innerHTML = '<p class="klein">Wordt geladen…</p>'; return; }
    const groot = x => (isGetal(x) ? '$' + (x >= 1e12 ? getal(x / 1e12, 2) + ' bln' : getal(x / 1e9, 0) + ' mld') : '–');
    const btc = coinVan('bitcoin');
    el.innerHTML = `<div class="markt">
      <div><div class="klein">BTC-prijs</div><div class="getal" data-prijs="bitcoin">${btc ? '$' + prijs(btc.prijs) : '–'}</div></div>
      <div><div class="klein">BTC-dominantie</div><div class="getal">${m.global ? getal(m.global.dominantie, 1) + '%' : '–'}</div></div>
      <div><div class="klein">Totale marktwaarde</div><div class="getal">${m.global ? groot(m.global.marktwaarde) : '–'}</div></div>
      <div><div class="klein">Volume 24 uur</div><div class="getal">${m.global ? groot(m.global.volume) : '–'}</div></div>
      <div><div class="klein">Fear &amp; Greed (alternative.me)</div><div class="getal">${m.fng ? m.fng.waarde + ' <span class="klein">' + esc(m.fng.klasse) + '</span>' : '–'}</div></div>
    </div><p class="klein" style="margin-top:8px">Marktgegevens van CoinGecko en alternative.me, ter informatie. Ze tellen niet mee in de score.</p>`;
  }

  // ══ SCANNER ═════════════════════════════════════════════════════════════
  const filterTF = () => (ui.sortRang ? '1D' : ui.sortTF);
  function zichtbareCoins() {
    const q = ui.zoek.trim().toLowerCase(), tf = filterTF();
    let lijst = D.staat.coins.filter(c => D.markt(c));
    if (q) lijst = lijst.filter(c => c.symbool.toLowerCase().includes(q) || String(c.naam).toLowerCase().includes(q));
    lijst = lijst.filter(c => {
      const x = a(c.id, tf);
      switch (ui.filter) {
        case 'sterk': case 'neutraal': case 'zwak': return x && x.label === ui.filter;
        case 'storm': return !!storm(c.id);
        case 'tegen': return x && x.tegen.length > 0;
        default: return true;
      }
    });
    const waarde = c => { const x = a(c.id, ui.sortTF); return x ? x.score : NaN; };
    return lijst.sort((p, q2) => {
      if (ui.sortRang) return p.rang - q2.rang;
      const wp = waarde(p), wq = waarde(q2);
      if (!isGetal(wp) && !isGetal(wq)) return p.rang - q2.rang;
      if (!isGetal(wp)) return 1; if (!isGetal(wq)) return -1;
      return (wp - wq) * ui.sortRichting || p.rang - q2.rang;
    });
  }

  function cel(c, tf) {
    const x = a(c.id, tf), f = D.staat.analyses[c.id] && D.staat.analyses[c.id][tf];
    if (!x) return `<div class="cel" title="${esc(f && f.fout ? f.fout : 'nog niet geladen')}"><span class="klein">–</span></div>`;
    const lt = x.leeftijd ? x.leeftijd.candles + (x.leeftijd.minstens ? '+' : '') : '';
    return `<div class="cel ${kleur(x.label)}">${score(x.score)}<small>${LABEL[x.label] || ''}${tf === '1D' && lt ? ` <span class="leeftijd">${lt}d</span>` : ''}</small></div>`;
  }

  function coinRij(c) {
    const ps = storm(c.id), x = a(c.id, filterTF());
    const marks = (ps ? `<span class="pill storm ${ps === 'bearish' ? 'bearish' : ''}" title="Perfect Storm${ps === 'bearish' ? ' bearish' : ''}: 1D, 12H en 4H ${ps === 'bearish' ? 'zwak' : 'sterk'}">PS</span>` : '') +
      (x && x.tegen.length ? `<span class="pill let-op" title="Tegenstrijdig op ${filterTF()}">!</span>` : '');
    const lbl = TFS.map(t => `${t.k} ${a(c.id, t.k) ? score(a(c.id, t.k).score) + ' ' + a(c.id, t.k).label : 'geen data'}`).join(', ');
    return `<a class="coinrij" href="#coin/${encodeURIComponent(c.id)}" data-coin="${esc(c.id)}" aria-label="${esc(c.symbool)}: ${esc(lbl)}${ps ? ', Perfect Storm' : ''}">
      <div class="naam"><span class="sym">${esc(c.symbool)}</span><span class="markeringen">${marks}</span>
      <div class="sub"><span class="num" data-prijs="${esc(c.id)}">$${prijs(c.prijs)}</span> <span class="num ${c.d24 > 0 ? 'k-pos' : c.d24 < 0 ? 'k-neg' : ''}" data-d24="${esc(c.id)}">${pct(c.d24)}</span> · #${c.rang}</div></div>
      ${cel(c, '1D')}${cel(c, '12H')}${cel(c, '4H')}</a>`;
  }

  function tekenScanner() {
    // bijna sterk / zwak
    const bijna = [];
    for (const c of D.staat.coins) for (const tf of TFS) {
      const x = a(c.id, tf.k);
      if (!x) continue;
      if (x.bijna.sterk.length) bijna.push({ c, tf: tf.k, x, richting: 'sterk', o: x.bijna.sterk });
      if (x.bijna.zwak.length) bijna.push({ c, tf: tf.k, x, richting: 'zwak', o: x.bijna.zwak });
    }
    const tfVolg = { '1D': 0, '12H': 1, '4H': 2 };
    const afstand = b => (b.richting === 'sterk' ? 65 - b.x.score : b.x.score - 35);
    bijna.sort((p, q) => tfVolg[p.tf] - tfVolg[q.tf] || afstand(p) - afstand(q) || p.c.rang - q.c.rang);
    const toon = ui.bijnaAlles ? bijna : bijna.slice(0, 8);
    $('#bijna').innerHTML = bijna.length
      ? `<ul class="lijst bijna-lijst">${toon.map(b => `<li><span class="pill">${b.tf}</span><button class="coinlink" type="button" data-coin="${esc(b.c.id)}">${esc(b.c.symbool)}</button>
          <span class="num">${score(b.x.score)}</span><span class="pill ${b.richting}">BIJNA ${LABEL[b.richting]}</span>
          <span class="waarom">${esc(naamC(b.o[0].onderdeel))} naar ${b.richting === 'sterk' ? '+1' : '−1'} → <span class="num">${score(b.o[0].nieuweScore)}</span>${b.o.length > 1 ? ` <span class="klein">(of ${b.o.slice(1).map(o => o.onderdeel).join(', ')})</span>` : ''}</span></li>`).join('')}</ul>
        ${bijna.length > 8 ? `<button class="knop klein" type="button" id="bijna-meer">${ui.bijnaAlles ? 'Minder tonen' : 'Alle ' + bijna.length + ' tonen'}</button>` : ''}`
      : '<p class="klein">Geen coins die met één onderdeel van label wisselen (of nog aan het laden).</p>';

    // lijst
    for (const k of ['rang', '1D', '12H', '4H']) {
      const knop = $('#sort-' + k), aan = k === 'rang' ? ui.sortRang : !ui.sortRang && ui.sortTF === k;
      knop.setAttribute('aria-pressed', String(aan));
      knop.textContent = (k === 'rang' ? 'COIN · #' : k) + (aan && k !== 'rang' ? (ui.sortRichting < 0 ? ' ↓' : ' ↑') : '');
    }
    document.querySelectorAll('#filters .chip').forEach(ch => ch.setAttribute('aria-pressed', String(ch.dataset.filter === ui.filter)));
    $('#filter-uitleg').textContent = ['sterk', 'neutraal', 'zwak', 'tegen'].includes(ui.filter) ? `Filter op ${filterTF()} (de sorteerkolom).` : '';
    const lijst = zichtbareCoins();
    $('#coinlijst').innerHTML = lijst.length ? lijst.map(coinRij).join('') : `<div class="leeg">${ui.laden ? 'Scores worden geladen…' : 'Geen coins voor dit filter.'}</div>`;
    const zonder = D.staat.coins.filter(c => !D.markt(c));
    $('#zonder-markt').innerHTML = zonder.length
      ? `<details><summary>${zonder.length} ${zonder.length === 1 ? 'coin' : 'coins'} uit de top 100 ${zonder.length === 1 ? 'heeft' : 'hebben'} geen markt op ${esc(D.staat.bron ? D.staat.bron.naam : 'Binance')}</summary><p class="klein">${zonder.map(c => esc(c.symbool)).join(', ')}</p></details>` : '';
    tekenWissels();
    if (window.VantagePortfolio) window.VantagePortfolio.tekenMeldingen();
  }

  function tekenWissels() {
    const alle = ui.wissels;
    if (!alle.length) { $('#wissels').innerHTML = '<p class="klein">Nog geen labelwissels in de laatste 30 dagen (of nog aan het laden).</p>'; return; }
    const groepen = new Map();
    for (const w of alle) { const d = dagSleutel(w.sluit); if (!groepen.has(d)) groepen.set(d, []); groepen.get(d).push(w); }
    const dagen = [...groepen.keys()].slice(0, ui.wisselsDagen);
    $('#wissels').innerHTML = dagen.map(d => {
      const ws = groepen.get(d);
      return `<div class="dagkop">${esc(utcDatum(Date.parse(d + 'T00:00:00Z')))} · ${ws.length}</div><ul class="lijst">${ws.map(w =>
        `<li><button class="coinlink" type="button" data-coin="${esc(w.id)}">${esc(w.sym)}</button><span class="pill">${w.tf}</span>
          <span><span class="${kleur(w.van)}">${w.van}</span> → <span class="${kleur(w.naar)}">${w.naar}</span></span><span class="klein num">${esc(utcTijd(w.sluit))}</span></li>`).join('')}</ul>`;
    }).join('') + (groepen.size > ui.wisselsDagen ? `<button class="knop klein" type="button" id="wissels-meer">Meer dagen tonen (${groepen.size - ui.wisselsDagen})</button>` : '');
  }

  // ══ COIN-DOSSIER ════════════════════════════════════════════════════════
  const dossier = { id: null, bars: null, breek: {}, bezig: false };

  async function laadDossier() {
    const c = coinVan(ui.coin);
    if (!c || !D.markt(c)) { teken(); return; }
    if (dossier.id === c.id && dossier.bars) return;
    dossier.id = c.id; dossier.bars = null; dossier.breek = {}; dossier.bezig = true;
    tekenDossier();
    const bars = await D.barsVoor(c);
    if (dossier.id !== c.id) return;
    dossier.bars = bars; dossier.bezig = false;
    for (const tf of TFS) dossier.breek[tf.k] = bars[tf.k] ? A.breekniveaus(bars[tf.k], tf.ms) : [];
    tekenDossier();
  }

  function feitenKaart(x, f) {
    const k = x.kumo, w = x.wissel && x.wissel.eerste, t = x.twist;
    return `<div class="feiten">
      <div><b>Kumo</b>${k ? `${k.positie} · ${k.dik ? 'dik' : 'dun'} <span class="klein">(${getal(k.dikteATR, 1)} ATR)</span>` : '–'}</div>
      <div><b>Afstand tot kijun</b>${isGetal(x.punt.kijunAfstandATR) ? (x.punt.kijunAfstandATR > 0 ? '+' : '') + getal(x.punt.kijunAfstandATR, 2) + ' ATR' : '–'} <span class="klein">(info)</span></div>
      <div><b>Volgende wissel</b>${w ? `${w.onderdeel} over ${w.bars} candles` : `geen binnen ${A.WISSEL_VENSTER}`}</div>
      <div><b>Kumo twist</b>${t ? `over ${t.over} candles → ${t.naar}` : 'niet binnen 25'}</div></div>`;
  }

  function tekenDossier() {
    const el = $('#dossier'), c = coinVan(ui.coin);
    if (!c) {
      el.innerHTML = `<div class="kaart"><h2>Coin</h2><p>Kies een coin in de <button class="coinlink" type="button" data-tab="scanner">Scanner</button> of zoek hieronder.</p>
        <label class="sr" for="dossier-zoek">Zoek een coin</label><input type="search" id="dossier-zoek" placeholder="Zoek op symbool of naam" autocomplete="off">
        <div id="dossier-zoekresultaat" class="chips"></div></div>`;
      return;
    }
    const m = D.markt(c);
    if (!m) { el.innerHTML = `<div class="kaart"><h2>${esc(c.symbool)}</h2><p>Geen markt op ${esc(D.staat.bron ? D.staat.bron.naam : 'Binance')}: geen score.</p></div>`; return; }
    const d1 = a(c.id, '1D'), lbls = labels(c.id), ps = storm(c.id);
    const tvSym = 'BINANCE:' + (c.fut ? c.fut.symbool : m.symbool) + (c.fut ? '.P' : '');
    let html = `<div class="dossierkop"><h1>${esc(c.symbool)}</h1><span class="klein">${esc(c.naam)} · #${c.rang}</span>
      <span class="prijs" data-prijs="${esc(c.id)}">$${prijs(c.prijs)}</span><span class="num ${c.d24 > 0 ? 'k-pos' : c.d24 < 0 ? 'k-neg' : ''}" data-d24="${esc(c.id)}">${pct(c.d24)}</span>
      ${ps ? `<span class="pill storm ${ps === 'bearish' ? 'bearish' : ''}">PERFECT STORM${ps === 'bearish' ? ' BEARISH' : ''}</span>` : ''}
      <a href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSym)}" target="_blank" rel="noopener noreferrer" class="klein" style="margin-left:auto">Open in TradingView ↗</a></div>`;

    if (!d1) {
      const f = D.staat.analyses[c.id] && D.staat.analyses[c.id]['1D'];
      html += `<div class="kaart"><p>${dossier.bezig ? 'Wordt geladen…' : esc(f && f.fout ? 'Geen 1D-score: ' + f.fout : 'Nog geen 1D-score.')}</p></div>`;
      el.innerHTML = html; return;
    }
    // uitspraakkaart
    const tegen = d1.tegen;
    html += `<section class="kaart uitspraak ${d1.label}" aria-label="Uitspraak 1D">
      <div class="klein">1D · structuurscore</div>
      <div class="groot"><span class="getal ${kleur(d1.label)}">${score(d1.score)}</span><span class="woord ${kleur(d1.label)}">${esc(d1.label)}</span></div>
      <div class="schaal" role="img" aria-label="Score ${score(d1.score)} op een schaal van 0 tot 100; zwak tot 35, sterk vanaf 65"><span class="markering" style="left:${Math.max(0, Math.min(100, d1.score))}%"></span></div>
      <div class="schaalcijfers" aria-hidden="true"><span style="left:0;transform:none">0</span><span style="left:35%">35</span><span style="left:65%">65</span><span style="left:100%;transform:translateX(-100%)">100</span></div>
      <p class="zin">${esc(A.zin(d1.punt))}</p>${feitenKaart(d1)}
      ${tegen.length ? `<div class="waarschuwing" role="note">Let op: ${esc(tegen.map(t => naamC(t.onderdeel)).join(' en '))} ${tegen.length > 1 ? 'gaan' : 'gaat'} tegen de rest in. De score blijft ${score(d1.score)}.</div>` : ''}
    </section>`;

    // drie lezingen
    html += `<div class="raster twee" style="margin-top:12px"><section class="kaart"><h2>Drie lezingen</h2><div class="lezingen">${TFS.map(tf => {
      const x = a(c.id, tf.k);
      if (!x) return `<div class="lezing-rij"><span class="tf">${tf.k}</span><span class="rol">${tf.rol}: geen data</span><span></span></div>`;
      const lt = x.leeftijd;
      return `<div class="lezing-rij"><span class="tf">${tf.k}</span><div><div class="rol">${tf.rol} · ${pill(x.label)} <span class="num">${lt ? 'sinds ' + lt.candles + (lt.minstens ? '+' : '') + ' candles' : ''}</span>${x.tegen.length ? ' <span class="pill let-op">TEGENSTRIJDIG</span>' : ''}</div>${sparkline(x.reeks, x.label)}</div>
        <span class="getal ${kleur(x.label)}">${score(x.score)}</span></div>`;
    }).join('')}</div><p class="klein">Sparkline: score over de laatste 60 gesloten candles; stippellijnen op 35 en 65.</p></section>`;

    // grafiek
    const tf = TF[ui.dossierTF], x = a(c.id, tf.k), bars = dossier.bars && dossier.bars[tf.k];
    html += `<section class="kaart"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">Ichimoku ${tf.k}</h2>
      <div class="tfkeuze" role="group" aria-label="Timeframe voor grafiek en details">${TFS.map(t => `<button type="button" class="chip" data-dossiertf="${t.k}" aria-pressed="${t.k === tf.k}">${t.k}</button>`).join('')}</div></div>
      ${bars ? grafiek(bars, tf, m.factor || 1, c.symbool) : `<p class="klein" style="margin-top:10px">${dossier.bezig ? 'Grafiek wordt geladen…' : 'Geen candles beschikbaar.'}</p>`}
      <div style="margin-top:8px"><button type="button" class="knop klein" id="tv-laden">TradingView-grafiek laden</button> <span class="klein">laadt een script van tradingview.com</span></div><div id="tv-vak"></div>
    </section></div>`;

    if (x) {
      // vier blokken
      const tb = A.bevestiging(lbls, tf.k), breek = dossier.breek[tf.k], f = m.factor || 1;
      html += `<div class="raster twee" style="margin-top:12px">
        <section class="kaart"><h2>Waarom dit label · ${tf.k}</h2><table class="onderdelen"><tbody>${A.ONDERDELEN.map(k => {
          const v = x.punt[k], p = x.punten[k], w = isGetal(p) ? Math.abs(p) / (50 / 6) * 50 : 0;
          return `<tr><td><b>${k}</b> ${esc(V.NAMES[k])}<div class="klein">${esc(A.onderdeelTekst(k, v))}</div></td>
            <td><div class="bijdrage" role="img" aria-label="bijdrage ${getal(p, 2)} punten"><i style="${p >= 0 ? 'left:50%' : 'right:50%'};width:${w}%;background:${p > 0 ? 'var(--sterk)' : p < 0 ? 'var(--zwak)' : 'var(--neutraal)'}"></i></div></td>
            <td class="pt">${p > 0 ? '+' : ''}${getal(p, 2)}</td></tr>`;
        }).join('')}<tr><td><b>Totaal</b><div class="klein">50 + som van de onderdelen (elk max ±8,33)</div></td><td></td><td class="pt"><b>${getal(x.score, 2)}</b></td></tr></tbody></table></section>
        <section class="kaart"><h2>Wat bevestigt het</h2>${tb.andere.map(o => `<div class="info-rij"><b>${o.tf}</b>${pill(o.label)}<span>${o.gelijk ? 'zelfde label' : 'ander label'}</span></div>`).join('')}
          <p class="uitleg" style="margin-top:8px">${tb.zelfde === tb.totaal ? `Alle drie de timeframes staan op ${esc(x.label)}.` : tb.zelfde ? `${tb.zelfde} van de ${tb.totaal} andere timeframes ${tb.zelfde === 1 ? 'staat' : 'staan'} ook op ${esc(x.label)}.` : `Geen van de andere timeframes staat op ${esc(x.label)}.`}
          ${tf.k === '4H' ? ' Hogere timeframes: 12H en 1D.' : tf.k === '12H' ? ' Hogere timeframe: 1D.' : ''}</p></section>
        <section class="kaart"><h2>Wat maakt het ${x.label === 'zwak' ? 'sterker' : x.label === 'sterk' ? 'zwakker' : 'anders'}</h2>${breekTekst(breek, x, tf, f)}</section>
        <section class="kaart"><h2>Volgende wissel</h2>${wisselTekst(x, tf)}</section>
        <section class="kaart breed"><h2>Losse informatie (telt niet mee)</h2>${infoTekst(x, tf, f)}</section></div>`;
    }
    html += `<p class="klein" style="margin-top:12px">${esc(c.symbool)} ${tf.k}: laatste gesloten candle ${esc(utcDatum(x ? x.t : 0))} ${x ? esc(utcTijd(x.t)) : ''} (open-tijd). Beschrijving van de structuur, geen voorspelling.</p>`;
    html += `<div style="margin-top:8px"><button type="button" class="knop klein" id="volg-coin">${window.VantagePortfolio && window.VantagePortfolio.volgtCoin(c.id) ? 'Melding bij labelwissel: aan' : 'Melding bij labelwissel'}</button></div>`;
    el.innerHTML = html;
  }

  function breekTekst(breek, x, tf, f) {
    if (!breek) return '<p class="klein">Wordt berekend zodra de candles geladen zijn…</p>';
    if (!breek.length) return `<p class="uitleg">Binnen 60% van de huidige prijs is er geen slot dat het ${tf.k}-label op de volgende candle verandert.</p>`;
    return breek.map(b => {
      const om = b.onderdelen.map(naamC).join(', ') || 'geen enkel onderdeel apart';
      if (b.nu) return `<p class="uitleg">Ook bij een slot rond de huidige prijs wordt ${tf.k} op de volgende candle <span class="${kleur(b.naar)}">${b.naar}</span>, omdat ${esc(om)} doorschuift.</p>`;
      return `<p class="uitleg">Een slot ${b.richting === 'omlaag' ? 'onder' : 'boven'} <span class="num">$${prijs(b.prijs / f)}</span>${b.niveau ? ` (≈ ${esc(b.niveau.naam)})` : ''} maakt ${tf.k} <span class="${kleur(b.naar)}">${b.naar}</span>. Dan wisselt: ${esc(om)}.</p>`;
    }).join('') + `<p class="klein">Rekenregel: de volgende ${tf.k}-candle opent op het laatste slot; gezocht is het dichtstbijzijnde slot waarop het label wisselt.</p>`;
  }

  function wisselTekst(x, tf) {
    const w = x.wissel;
    if (!w) return '<p class="klein">Niet genoeg candles.</p>';
    const rij = k => { const p = w.per[k]; return `<div class="info-rij"><b>${k}</b><span>${esc(V.NAMES[k])}</span><span class="num">${p ? `over ${p.bars} candles: ${p.van > 0 ? '+1' : p.van < 0 ? '−1' : '0'} → ${p.naar > 0 ? '+1' : p.naar < 0 ? '−1' : '0'}` : `geen binnen ${A.WISSEL_VENSTER} candles`}</span></div>`; };
    return `${w.eerste ? `<p class="uitleg">Als eerste: <b>${esc(naamC(w.eerste.onderdeel))}</b> over <span class="num">${w.eerste.bars}</span> ${tf.k}-candles.</p>` : `<p class="uitleg">Geen wissel van C2, C3 of C5 binnen ${A.WISSEL_VENSTER} candles.</p>`}
      ${rij('C3')}${rij('C5')}${rij('C2')}
      <div class="info-rij"><b>TK-afstand</b><span class="num">${isGetal(w.tkAfstandATR) ? (w.tkAfstandATR > 0 ? '+' : '') + getal(w.tkAfstandATR, 2) + ' ATR' : '–'}</span><span class="klein">tenkan − kijun</span></div>
      <p class="klein" style="margin-top:6px">Aanname: de prijs blijft gelijk aan het laatste slot. C3 is de chikou-countdown (de chikou haalt de prijs van 25 candles terug in), C5 de toekomstige kumo, C2 tenkan tegen kijun.</p>`;
  }

  function infoTekst(x, tf, f) {
    const r = x.rsiDiv, w = x.walk;
    return `<div class="info-rij"><b>Kumo Walk</b><span>${w && w.richting ? `${w.candles} candles op rij ${w.richting === 'boven' ? 'boven' : 'onder'} de kumo gesloten` : 'prijs staat in de kumo'}</span></div>
      <div class="info-rij"><b>RSI-divergentie</b><span>${r ? `${r.richting}: ${r.richting === 'bullish' ? 'lagere bodem' : 'hogere top'} in prijs ($${prijs(r.s1.prijs / f)} → $${prijs(r.s2.prijs / f)}), RSI ${getal(r.s1.rsi, 0)} → ${getal(r.s2.rsi, 0)}, ${r.geleden} candles geleden` : 'geen (regels van de oude reversal-tab, RSI 14)'}</span></div>
      <div class="info-rij"><b>Kijun</b><span class="num">$${prijs(x.punt.kijun / f)}</span><b style="min-width:0">Tenkan</b><span class="num">$${prijs(x.punt.tenkan / f)}</span></div>
      <div class="info-rij"><b>Kumo nu</b><span class="num">$${prijs(x.punt.kumoOnder / f)} – $${prijs(x.punt.kumoBoven / f)}</span></div>`;
  }

  // Eigen SVG-grafiek: candles, tenkan, kijun, kumo (25 vooruit), chikou. Geen externe scripts.
  function grafiek(bars, tf, f, sym) {
    const N = Math.min(120, bars.length), VOORUIT = 25, n = bars.length, start = n - N;
    const { ten, kij, sa, sb } = V.lines(bars);
    const W = 760, H = 320, links = 6, rechts = 62, boven = 10, onder = 22;
    const tot = N + VOORUIT, bw = (W - links - rechts) / tot;
    const kumoA = j => sa[j - 25], kumoB = j => sb[j - 25];      // kumo getekend op bar j
    let lo = Infinity, hi = -Infinity;
    const neem = v => { if (isGetal(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } };
    for (let j = start; j < n + VOORUIT; j++) {
      if (j < n) { neem(bars[j].h); neem(bars[j].l); neem(ten[j]); neem(kij[j]); }
      neem(kumoA(j)); neem(kumoB(j));
    }
    const pad2 = (hi - lo) * 0.04; lo -= pad2; hi += pad2;
    const y = v => boven + (hi - v) / (hi - lo) * (H - boven - onder), x = j => links + (j - start + 0.5) * bw;
    let kumo = '';
    for (let j = start + 1; j < n + VOORUIT; j++) {
      const a0 = kumoA(j - 1), b0 = kumoB(j - 1), a1 = kumoA(j), b1 = kumoB(j);
      if (![a0, b0, a1, b1].every(isGetal)) continue;
      const kl = a1 >= b1 ? '43,181,159' : '240,96,93';
      kumo += `<polygon points="${x(j - 1)},${y(a0)} ${x(j)},${y(a1)} ${x(j)},${y(b1)} ${x(j - 1)},${y(b0)}" fill="rgba(${kl},.16)"/>`;
    }
    const lijn = (arr, kl, verschuif = 0, eind = n) => {
      const pts = []; for (let j = Math.max(start, start + verschuif); j < eind; j++) { const v = arr(j); if (isGetal(v)) pts.push(x(j).toFixed(1) + ',' + y(v).toFixed(1)); }
      return `<polyline points="${pts.join(' ')}" fill="none" stroke="${kl}" stroke-width="1.3"/>`;
    };
    let candles = '';
    for (let j = start; j < n; j++) {
      const b = bars[j], op = b.c >= b.o, kl = op ? '#2bb59f' : '#f0605d';
      const yo = y(b.o), yc = y(b.c);
      candles += `<line x1="${x(j)}" x2="${x(j)}" y1="${y(b.h)}" y2="${y(b.l)}" stroke="${kl}" stroke-width="1"/><rect x="${x(j) - bw * 0.35}" y="${Math.min(yo, yc)}" width="${bw * 0.7}" height="${Math.max(1, Math.abs(yc - yo))}" fill="${kl}"/>`;
    }
    const assen = [0, 0.25, 0.5, 0.75, 1].map(q => { const v = hi - (hi - lo) * q; return `<text x="${W - rechts + 4}" y="${y(v) + 3}" fill="#7d8696" font-size="10" font-family="monospace">${prijs(v / f)}</text>`; }).join('');
    const nu = `<line x1="${x(n - 1) + bw / 2}" x2="${x(n - 1) + bw / 2}" y1="${boven}" y2="${H - onder}" stroke="#7d8696" stroke-dasharray="2 4"/>`;
    const tijd = `<text x="${links}" y="${H - 6}" fill="#7d8696" font-size="10" font-family="monospace">${esc(utcDatum(bars[start].t))}</text><text x="${x(n - 1) - 40}" y="${H - 6}" fill="#7d8696" font-size="10" font-family="monospace">${esc(utcDatum(bars[n - 1].t))}</text>`;
    return `<svg class="grafiek" viewBox="0 0 ${W} ${H}" role="img" aria-label="Ichimoku-grafiek ${esc(sym)} ${tf.k}: ${N} gesloten candles met tenkan, kijun, kumo en chikou">
      ${kumo}${candles}${lijn(j => ten[j], '#0dd9c4')}${lijn(j => kij[j], '#e6b450')}${lijn(j => (j + 25 < n ? bars[j + 25].c : NaN), '#b48cf2')}${nu}${assen}${tijd}</svg>
      <div class="klein" style="margin-top:4px"><span style="color:#0dd9c4">tenkan</span> · <span style="color:#e6b450">kijun</span> · <span style="color:#b48cf2">chikou</span> · kumo groen/rood, 25 candles vooruit · alleen gesloten candles</div>`;
  }

  function laadTradingView(c) {
    const vak = $('#tv-vak'), m = D.markt(c);
    if (!vak || !m) return;
    const tfMap = { '1D': 'D', '12H': '720', '4H': '240' };
    const sym = 'BINANCE:' + (c.fut ? c.fut.symbool + '.P' : m.symbool);
    vak.innerHTML = '<div id="tv-widget" style="height:420px;margin-top:10px"></div>';
    const maak = () => new window.TradingView.widget({ container_id: 'tv-widget', symbol: sym, interval: tfMap[ui.dossierTF], theme: 'dark', style: '1', locale: 'nl_NL', autosize: true, hide_side_toolbar: true, studies: ['IchimokuCloud@tv-basicstudies'] });
    if (window.TradingView) return maak();
    const s = document.createElement('script');
    s.src = 'https://s3.tradingview.com/tv.js'; s.async = true; s.onload = maak;
    s.onerror = () => { vak.innerHTML = '<p class="klein">TradingView kon niet geladen worden.</p>'; };
    document.head.appendChild(s);
  }

  // ══ RECORD ══════════════════════════════════════════════════════════════
  function csv(tekst) {
    const regels = tekst.trim().split(/\r?\n/), kop = regels.shift().split(',');
    return regels.filter(Boolean).map(r => { const v = r.split(','), o = {}; kop.forEach((k, i) => { o[k] = v[i]; }); return o; });
  }
  async function laadRecord() {
    ui.record = { laden: true };
    tekenRecord();
    try {
      const [s, b] = await Promise.all(['record/scores.csv', 'record/beoordeling.csv'].map(async u => {
        const r = await fetch(u, { cache: 'no-store' });
        if (!r.ok) throw new Error(u + ': HTTP ' + r.status);
        return csv(await r.text());
      }));
      ui.record = { scores: s, beoordeling: b };
    } catch (e) { ui.record = { fout: e.message }; }
    tekenRecord();
  }
  const mediaan = a2 => { if (!a2.length) return NaN; const s = a2.slice().sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const gem = a2 => (a2.length ? a2.reduce((p, q) => p + q, 0) / a2.length : NaN);

  function tekenRecord() {
    const el = $('#record-stats'), r = ui.record;
    document.querySelectorAll('#record-periode .chip').forEach(ch => ch.setAttribute('aria-pressed', String(ch.dataset.periode === ui.recordPeriode)));
    if (!r || r.laden) { el.innerHTML = '<p class="klein">Wordt geladen…</p>'; return; }
    if (r.fout) { el.innerHTML = `<p class="k-zwak">Record niet geladen: ${esc(r.fout)}</p>`; return; }
    const laatste = r.beoordeling.map(x => x.datum).sort().pop();
    const grens = ui.recordPeriode === 'alles' || !laatste ? '' : dagSleutel(Date.parse(laatste + 'T00:00:00Z') - (+ui.recordPeriode - 1) * 864e5);
    const rijen = r.beoordeling.filter(x => !grens || x.datum >= grens);
    const html = ['sterk', 'neutraal', 'zwak'].map(l => {
      const g = rijen.filter(x => x.label === l), ret = g.map(x => +x.rendement_9d * 100), atr = g.map(x => +x.rendement_9d_atr).filter(isGetal);
      const weinig = g.length < 30;
      return `<tr><td>${pill(l)}</td><td class="num">${g.length}</td>${weinig
        ? `<td colspan="4" class="klein">te weinig data (minder dan 30 beoordelingen)</td>`
        : `<td class="num">${pct(gem(ret), 2)}</td><td class="num">${pct(mediaan(ret), 2)}</td><td class="num">${getal(gem(atr), 2)}</td><td class="num">${getal(100 * g.filter(x => +x.rendement_9d > 0).length / g.length, 0)}%</td>`}</tr>`;
    }).join('');
    const bronnen = [...new Set(r.scores.map(x => x.bron))];
    const dagen = new Set(r.scores.map(x => x.datum));
    el.innerHTML = `<div class="tabelscroll"><table class="tabel"><thead><tr><th>Label (1D)</th><th class="num">Aantal</th><th class="num">Gem. 9 d</th><th class="num">Mediaan 9 d</th><th class="num">Gem. in ATR</th><th class="num">Positief</th></tr></thead><tbody>${html}</tbody></table></div>
      <p class="klein" style="margin-top:8px">${rijen.length} beoordelingen in deze periode${laatste ? ` (laatste beoordeelde scoredatum ${esc(laatste)})` : ''}. Vastgelegd: ${r.scores.length} scores over ${dagen.size} ${dagen.size === 1 ? 'dag' : 'dagen'}${dagen.size ? `, ${esc([...dagen].sort()[0])} t/m ${esc([...dagen].sort().pop())}` : ''}. Bron: ${bronnen.map(esc).join(', ') || '–'}.</p>
      ${bronnen.includes('binance-spot-vision') ? '<p class="klein">binance-spot-vision = Binance spot via data-api.binance.vision. De servers van GitHub krijgen van Binance-futures HTTP 451; spot-scores kunnen iets afwijken van de futures-scores in de scanner.</p>' : ''}
      <p class="klein"><a href="record/scores.csv">scores.csv</a> · <a href="record/beoordeling.csv">beoordeling.csv</a></p>`;
  }

  // ══ Alles tekenen ═══════════════════════════════════════════════════════
  let tekenGepland = false;
  function teken() {
    tekenTijd(); tekenStatus(); tekenVoet();
    if (ui.tab === 'klimaat') tekenKlimaat();
    if (ui.tab === 'scanner') tekenScanner();
    if (ui.tab === 'coin') tekenDossier();
    if (ui.tab === 'record') tekenRecord();
  }
  const tekenStraks = () => { if (tekenGepland) return; tekenGepland = true; requestAnimationFrame(() => { tekenGepland = false; teken(); }); };

  // Live prijzen: alleen de getallen bijwerken, niet de hele pagina
  let prijsTimer = null; const prijsWacht = new Set();
  function prijsUpdate(c) {
    prijsWacht.add(c);
    if (prijsTimer) return;
    prijsTimer = setTimeout(() => {
      prijsTimer = null;
      for (const x of prijsWacht) {
        document.querySelectorAll(`[data-prijs="${CSS.escape(x.id)}"]`).forEach(e => { e.textContent = '$' + prijs(x.prijs); });
        document.querySelectorAll(`[data-d24="${CSS.escape(x.id)}"]`).forEach(e => { e.textContent = pct(x.d24); e.className = 'num ' + (x.d24 > 0 ? 'k-pos' : x.d24 < 0 ? 'k-neg' : ''); });
      }
      prijsWacht.clear();
      if (window.VantagePortfolio) window.VantagePortfolio.prijzenBijgewerkt();
    }, 1000);
  }

  // ── Klikken en invoer ────────────────────────────────────────────────────
  document.addEventListener('click', e => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.coin) { e.preventDefault(); openCoin(t.dataset.coin); return; }
    if (t.dataset.tab) { naarTab(t.dataset.tab); return; }
    if (t.dataset.sort) {
      const k = t.dataset.sort;
      if (k === 'rang') ui.sortRang = true;
      else { if (!ui.sortRang && ui.sortTF === k) ui.sortRichting *= -1; else { ui.sortTF = k; ui.sortRichting = -1; } ui.sortRang = false; }
      tekenScanner(); return;
    }
    if (t.dataset.filter) { ui.filter = t.dataset.filter; tekenScanner(); return; }
    if (t.dataset.dossiertf) { ui.dossierTF = t.dataset.dossiertf; tekenDossier(); return; }
    if (t.dataset.periode) { ui.recordPeriode = t.dataset.periode; tekenRecord(); return; }
    if (t.id === 'bijna-meer') { ui.bijnaAlles = !ui.bijnaAlles; tekenScanner(); return; }
    if (t.id === 'wissels-meer') { ui.wisselsDagen += 7; tekenWissels(); return; }
    if (t.id === 'tv-laden') { laadTradingView(coinVan(ui.coin)); return; }
    if (t.id === 'volg-coin' && window.VantagePortfolio) { window.VantagePortfolio.wisselVolg(coinVan(ui.coin)); tekenDossier(); }
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'zoek') { ui.zoek = e.target.value; tekenScannerLijst(); }
    if (e.target.id === 'dossier-zoek') {
      const q = e.target.value.trim().toLowerCase();
      $('#dossier-zoekresultaat').innerHTML = q ? D.staat.coins.filter(c => D.markt(c) && (c.symbool.toLowerCase().includes(q) || String(c.naam).toLowerCase().includes(q))).slice(0, 12)
        .map(c => `<button type="button" class="chip" data-coin="${esc(c.id)}">${esc(c.symbool)}</button>`).join('') : '';
    }
  });
  function tekenScannerLijst() {
    const lijst = zichtbareCoins();
    $('#coinlijst').innerHTML = lijst.length ? lijst.map(coinRij).join('') : '<div class="leeg">Geen coins voor deze zoekopdracht.</div>';
  }
  // pijltjes in de tabbalk (toegankelijk tablist-patroon)
  $('#tabbalk').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const i = TABS.indexOf(ui.tab), j = (i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    naarTab(TABS[j]); $('#knop-' + TABS[j]).focus();
  });

  // ── Bot-link (alleen als de eigenaar hem lokaal heeft ingesteld) ─────────
  (function botLink() {
    let url = null;
    try { url = localStorage.getItem('vantage_bot_url'); } catch (e) { return; }
    if (!url) return;
    try { const u = new URL(url); if (u.protocol !== 'https:' && u.protocol !== 'http:') return; $('#bot-link').href = u.href; $('#bot-link').classList.remove('verborgen'); } catch (e) { /* ongeldige URL: niets tonen */ }
  })();

  // ── Opstarten en verversen ───────────────────────────────────────────────
  function naWissels() {
    const r = D.verwerkWissels();
    ui.wissels = r.alle;
    if (window.VantagePortfolio && r.nieuw.length) window.VantagePortfolio.controleerMeldingen(r.nieuw);
  }

  async function ververs(tfs) {
    for (const tf of tfs) {
      ui.voortgang = `${tf.k} ophalen…`; tekenStatus();
      await D.scanTF(tf, undefined, (k, n) => { ui.voortgang = `${tf.k}: ${k}/${n} coins`; if (k % 10 === 0 || k === n) { tekenStatus(); tekenStraks(); } });
    }
    ui.voortgang = null; ui.laden = false;
    naWissels();
    teken();
  }

  async function start() {
    tekenTijd();
    leesAdres();
    try {
      ui.voortgang = 'Binance controleren…'; tekenStatus();
      await D.kiesBron();
      ui.voortgang = 'Coinlijst laden…'; tekenStatus();
      await D.laadCoins();
      const opnieuw = D.herstelUitCache();
      ui.laden = opnieuw.length > 0;
      naWissels();
      teken();
      D.startLive();
      laadMarkt();
      if (ui.tab === 'coin') laadDossier();
      if (opnieuw.length) await ververs(opnieuw); else { ui.voortgang = null; teken(); }
    } catch (e) {
      ui.fout = e.message; ui.laden = false; teken();
      console.warn('Vantage:', e.message);
    }
    // elke 20 s: nieuwe gesloten candle? Dan alleen die timeframe opnieuw ophalen.
    let bezig = false;
    setInterval(async () => {
      tekenTijd(); tekenVoet();
      if (bezig || !D.staat.bron) return;
      const oud = D.verouderd();
      if (!oud.length) return;
      bezig = true;
      try { await ververs(oud); dossier.id = null; if (ui.tab === 'coin') laadDossier(); } finally { bezig = false; }
    }, 20e3);
  }

  D.op((soort, c) => {
    if (soort === 'prijs') prijsUpdate(c);
    if (soort === 'live') tekenVoet();
  });

  window.VantageApp = { ui, a, labels, coinVan, openCoin, teken, esc, prijs, pill, pct, getal, utcDatum, utcTijd };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
