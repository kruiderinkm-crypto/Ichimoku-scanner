# Vantage – Ichimoku-scanner

Openbare scanner (GitHub Pages): `index.html` (startpagina) en `scanner.html` (de app). Puur Ichimoku; gebruikt of toont niets van de swingbot.

## Structuurscore
- `js/ichimoku.js`: rekenmodule (browser: `window.VantageIchimoku`, Node: `require`). Definities identiek aan het onderzoek VANTAGE-SCORE-01 en aan de TradingView-indicator `pine/vantage_structuurscore.pine`.
- Per timeframe (4H, 12H, 1D) een score 0–100 = 50 + 50 × gemiddelde van zes onderdelen (C1 prijs t.o.v. kumo, C2 TK, C3 chikou t.o.v. prijs, C4 chikou t.o.v. kumo, C5 toekomstige kumo, C6 kijunhelling), gelijke gewichten.
- Labels: sterk ≥ 65 (groen), neutraal 35–65 (grijs), zwak ≤ 35 (rood). Alleen gesloten candles van Binance USDT-M futures, minstens 130 per timeframe.
- Beschrijvend, geen koopsignaal. Afstand tot kijun (in ATR) is losse informatie zonder punten.

## Testen
```bash
node test/test_ichimoku.js          # tegen de Python-referentie van het onderzoek (4491 scores)
node test/test_tradingview.js       # tegen de TradingView-indicator, BINANCE:BTCUSDT.P 1D
node test/test_scanner_browser.js   # scanner.html offline in Chromium (Playwright), nagebootste API's
```

## Bot-tab
Alleen zichtbaar als je in je eigen browser `localStorage.setItem('vantage_bot_url', 'https://…')` zet (de Tailscale-URL van het privé botdashboard). Bezoekers zien niets.
