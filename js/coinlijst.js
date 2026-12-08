/*
 * Vantage – coinlijst: welke coins de scanner (en het Record) volgt en welk Binance-symbool erbij hoort.
 * Werkt in de browser (window.VantageCoinlijst) en in Node (require).
 *
 * Lijst = CoinGecko top 100 op marktwaarde zonder stablecoins (zoals de scanner altijd deed).
 * Per coin zoeken we het Binance USDT-M futures-contract (fapi). Sommige coins handelen daar per 1000 of
 * per 1.000.000 stuks (1000PEPEUSDT); `factor` zegt hoeveel coins er in één contract-eenheid zitten.
 * Voor de reserve-bron (Binance spot via data-api.binance.vision) is het symbool gewoon <COIN>USDT.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VantageCoinlijst = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STABLES = new Set([
    'tether', 'usd-coin', 'dai', 'binance-usd', 'trueusd', 'paxos-standard',
    'frax', 'usdd', 'gemini-dollar', 'first-digital-usd', 'paypal-usd',
    'ethena-usde', 'usual-usd', 'tether-gold', 'stasis-eure',
    'susds', 'sdai', 'usds', 'sky-usds', 'eurc', 'usd1', 'usd0',
    'ondo-us-dollar-yield', 'tether-eurt', 'celo-dollar', 'alchemix-usd',
    'liquity-usd', 'mountain-protocol-usdm', 'reserve-rights-token',
    'dola-usd', 'ageur', 'sperax-usd', 'usdx-money',
    'world-liberty-financial-usd', 'usd1-wlfi', 'wlfi-usd',
    'bridged-usd-coin', 'usual-usd+'
  ]);

  // Prijs binnen 5% van $1 en een symbool dat op een dollar-stablecoin lijkt.
  function isStablecoin(c) {
    if (STABLES.has(c.id)) return true;
    const sym = String(c.symbol || '').toLowerCase(), p = c.current_price;
    const patroon = /usd[a-z]?$|^[a-z]?usd$|usdc|usdt|busd|tusd|dai$|frax|lusd|susd|cusd|gusd|husd|eusd|pyusd/i;
    return patroon.test(sym) && p >= 0.95 && p <= 1.05;
  }

  // Alleen waar het CoinGecko-symbool niet het Binance-symbool is.
  const OVERRIDES = { 'bitcoin-cash': 'BCH', 'shiba-inu': 'SHIB', 'the-open-network': 'TON' };

  const VOORVOEGSELS = [['', 1], ['1000', 1000], ['1000000', 1e6], ['1M', 1e6]];

  /** Futures-symbool voor een coin, of null. beschikbaar = Set met fapi-symbolen (status TRADING). */
  function futuresSymbool(coin, beschikbaar) {
    const basis = (OVERRIDES[coin.id] || String(coin.symbol)).toUpperCase();
    for (const [voor, factor] of VOORVOEGSELS) {
      const s = voor + basis + 'USDT';
      if (beschikbaar.has(s)) return { symbool: s, factor, markt: voor + basis };
    }
    return null;
  }

  function spotSymbool(coin, beschikbaar) {
    const basis = (OVERRIDES[coin.id] || String(coin.symbol)).toUpperCase();
    const s = basis + 'USDT';
    return beschikbaar && beschikbaar.has(s) ? { symbool: s, factor: 1, markt: basis } : null;
  }

  /** Uit exchangeInfo (fapi of spot) de set met verhandelde USDT-symbolen. */
  function symbolenUitExchangeInfo(info, futures) {
    const set = new Set();
    for (const s of (info && info.symbols) || []) {
      if (s.status !== 'TRADING' || s.quoteAsset !== 'USDT') continue;
      if (futures && s.contractType && s.contractType !== 'PERPETUAL') continue;
      set.add(s.symbol);
    }
    return set;
  }

  /**
   * Maak de coinlijst. markten = CoinGecko /coins/markets (op marktwaarde), fut/spot = Sets of null.
   * Geeft maximaal `max` coins zonder stablecoins; elk symbool komt één keer voor (hoogste marktwaarde wint).
   */
  function kiesCoins(markten, fut, spot, max = 100) {
    const uit = [], gezien = new Set();
    for (const c of markten || []) {
      if (!c || !c.id || !c.symbol || isStablecoin(c)) continue;
      if (uit.length >= max) break;
      let f = fut ? futuresSymbool(c, fut) : null;
      let s = spot ? spotSymbool(c, spot) : null;
      const sleutel = (f && f.symbool) || (s && s.symbool);
      if (sleutel && gezien.has(sleutel)) { f = null; s = null; }
      if (sleutel) gezien.add(sleutel);
      uit.push({
        id: c.id, symbool: String(c.symbol).toUpperCase(), naam: c.name, rang: uit.length + 1,
        fut: f, spot: s, cgPrijs: c.current_price, cg24h: c.price_change_percentage_24h, mcap: c.market_cap,
        afbeelding: c.image || null
      });
    }
    return uit;
  }

  return { isStablecoin, futuresSymbool, spotSymbool, symbolenUitExchangeInfo, kiesCoins, STABLES };
});
