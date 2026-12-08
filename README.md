# Vantage – Ichimoku-scanner

Openbare scanner (GitHub Pages): `index.html` is de startpagina en `scanner.html` de app. Puur Ichimoku: de site gebruikt en toont niets van de swingbot. Hij werkt zonder accounts, tracking of API-sleutels en zonder framework of build-stap.

## Structuurscore
- `js/ichimoku.js` is de rekenmodule (browser: `window.VantageIchimoku`, Node: `require`). De definities zijn identiek aan het onderzoek VANTAGE-SCORE-01 en aan de TradingView-indicator `pine/vantage_structuurscore.pine`.
- Per timeframe (4H, 12H, 1D) is er een score van 0–100 = 50 + 50 × het gemiddelde van zes onderdelen, met gelijke gewichten:
  - C1: prijs t.o.v. kumo
  - C2: TK
  - C3: chikou t.o.v. prijs
  - C4: chikou t.o.v. kumo
  - C5: toekomstige kumo
  - C6: kijunhelling
- Labels: sterk ≥ 65 (groen), neutraal 35–65 (grijs), zwak ≤ 35 (rood).
- Alleen gesloten candles van Binance USDT-M futures, minstens 130 per timeframe. Is fapi geblokkeerd, dan gebruikt de site Binance spot (data-api.binance.vision); de voettekst noemt de bron.
- Beschrijvend: de score is geen koopsignaal en geen voorspelling.

## Opbouw
| Bestand | Inhoud |
|---|---|
| `scanner.html` | schil met vier tabbladen: Klimaat · Scanner · Coin · Record (tabbalk onderaan) |
| `css/vantage.css` | uiterlijk: mobiel eerst, donker, geen schaduwen, cijfers in monospace |
| `js/ichimoku.js` | rekenregels (ongewijzigd) |
| `js/afgeleid.js` | afgeleide begrippen: Perfect Storm, bijna sterk/zwak, tegenstrijdig, leeftijd, volgende wissel, kumo twist, breekniveaus, RSI-divergentie, Kumo Walk, breadth, brief |
| `js/coinlijst.js` | top 100 van CoinGecko → Binance-symbolen (zonder stablecoins, met 1000-voorvoegsels) |
| `js/data.js` | ophalen per timeframe met cache (opnieuw pas na het sluiten van een candle), WebSocket-prijzen, wissels-feed |
| `js/portfolio.js` | portfolio en prijsmeldingen (alleen lokaal in de browser) |
| `js/app.js` | de vier tabbladen tekenen, routing via `#klimaat`, `#scanner`, `#coin/<id>`, `#record` |
| `scripts/record.js` + `.github/workflows/record.yml` | dagelijks om 00:10 UTC de 1D-score naar `record/scores.csv`, na 9 dagen de beoordeling naar `record/beoordeling.csv` (alleen toevoegen) |

## Testen
```bash
node test/test_ichimoku.js           # tegen de Python-referentie van het onderzoek (4491 scores)
node test/test_afgeleid.js           # afgeleide begrippen
node test/test_record.js             # Record-script met nagebootste API
node test/test_tradingview.js        # tegen de TradingView-indicator, BINANCE:BTCUSDT.P 1D
node test/test_tradingview_3tf.js    # tegen TradingView: BTC 4H/12H, ETH 1D, SOL 1D/4H
node test/test_scanner_browser.js    # scanner.html offline in Chromium (Playwright), desktop en mobiel
```

## Lokaal bekijken
```bash
python3 -m http.server 8000
```
Open daarna `http://localhost:8000/scanner.html`.

## Bot-tab
Die is alleen zichtbaar als je in je eigen browser `localStorage.setItem('vantage_bot_url', 'https://…')` zet (de Tailscale-URL van het privé botdashboard). Bezoekers zien niets en de site haalt geen botdata op.
