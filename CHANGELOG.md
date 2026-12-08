# Changelog

## Branch `vantage-structuurscore` (nog niet op `main`)

### Veranderd
- **Score:** de scanner rekent alleen nog met de Ichimoku-structuurscore uit `js/ichimoku.js`: 50 + 50 × het gemiddelde van C1–C6, op 4H, 12H en 1D, alleen op gesloten candles (minstens 130 per timeframe).
  - Labels: STERK ≥ 65, NEUTRAAL 35–65, ZWAK ≤ 35.
  - De uitkomsten zijn gelijk aan de TradingView-indicator "Vantage structuurscore" (BTC 1D/4H/12H, ETH 1D, SOL 1D/4H; zie de tests).
- **Vier tabbladen** met de tabbalk onderaan, mobiel eerst:
  - **Klimaat:** BTC op 1D/12H/4H; breadth (% sterk en zwak op 1D en de verandering t.o.v. 7 dagen terug); een brief van een paar zinnen met "Waarom, volgens de regel"; de kumo twists van deze week; marktgegevens.
  - **Scanner:** coins die bijna sterk of zwak worden (met het onderdeel dat het verschil maakt); de lijst met drie scores, labels, Perfect Storm en de leeftijd van het 1D-label; sorteren per timeframe, filterchips en zoeken; een feed "Wissels" per dag (bewaard in de browser, maximaal 30 dagen).
  - **Coin:**
    - uitspraakkaart met score, label, balk, zin en vier feiten;
    - waarschuwing bij een tegenstrijdig onderdeel;
    - drie lezingen (1D context · 12H bevestiging · 4H timing) met sparklines;
    - eigen grafiek;
    - de blokken Waarom / Wat bevestigt / Wat maakt het zwak (met prijsniveau) / Volgende wissel;
    - RSI-divergentie en Kumo Walk als losse informatie;
    - een link "Open in TradingView".
  - **Record:** statistiek per label (aantal, gemiddelde, mediaan, % positief) over 30 d, 90 d en alles, met het onderzoek ter vergelijking. Onder 30 beoordelingen staat er "te weinig data".
- **Record-Action** (`.github/workflows/record.yml`): schrijft dagelijks om 00:10 UTC de 1D-score naar `record/scores.csv` en na 9 dagen de beoordeling naar `record/beoordeling.csv`. De Action voegt alleen regels toe; een workflow-stap controleert dat.
  - GitHub-runners krijgen HTTP 451 van Binance futures, dus de Action valt terug op Binance spot (`data-api.binance.vision`). De bron staat in de kolom `bron`.
- **Data:**
  - Binance futures, met spot als reserve;
  - cache per timeframe; opnieuw ophalen gebeurt pas nadat een candle gesloten is;
  - live prijzen via de WebSocket.
- **Uiterlijk:**
  - bijna zwart, zonder schaduwen;
  - cyaan V-logo en Courier New voor logo en koppen; alle cijfers in monospace;
  - kleur alleen met betekenis;
  - versheid per bron in de voettekst, met de zin "Beschrijving van de structuur, geen voorspelling.".
- **Code:**
  - `scanner.html` is nu een korte schil; de code staat in losse bestanden (`css/vantage.css`, `js/afgeleid.js`, `js/coinlijst.js`, `js/data.js`, `js/portfolio.js`, `js/app.js`);
  - er is een Content-Security-Policy die alleen de gebruikte bronnen toestaat.
- **Startpagina:** `index.html` is herschreven in dezelfde stijl en beschrijft de vier tabbladen.
- **Blijft werken:**
  - portfolio (dezelfde opslag `ichimoku_portfolio`);
  - prijsmeldingen (de oude `ichimoku_alerts` worden eenmalig overgenomen; meldingen werken alleen zolang de pagina open is);
  - live prijzen.
- **Bot-tab:** verschijnt alleen als `localStorage['vantage_bot_url']` gezet is. Het is alleen een link, zonder botdata.

### Weggehaald
- **Tabbladen:**
  - Signals (EARLY/CONFIRMED, WEAK/MEDIUM/STRONG);
  - Reversal, met de koersdoelen (de RSI-divergentie staat nu als info op de Coin-pagina);
  - Bubbles;
  - Funding.
- **Oude onderdelen:**
  - de oude checklist, vervangen door de zes onderdelen C1–C6;
  - de krachtscore;
  - Setup Aging (vervangen door de leeftijd van het label).
- **Koppelingen:**
  - de `anthropic`-import (AI-analyse);
  - Google Fonts;
  - de standaard TradingView-grafiek bij het openen van een coin (die laadt nu alleen op een knop).
- **Startpagina:** de vaste "LIVE SIGNALS"-ticker met LONG-badges.

### De branch bekijken vóór het mergen
GitHub Pages serveert alleen `main`, dus de branch is niet live te zien. Lokaal:
```bash
git fetch origin vantage-structuurscore
git checkout vantage-structuurscore
python3 -m http.server 8000
```
Open daarna `http://localhost:8000/scanner.html`, en op de telefoon in hetzelfde netwerk `http://<ip-van-de-computer>:8000/scanner.html`.

De tests staan in `README.md`, onder "Testen". De Record-data (`record/*.csv`) wordt op deze branch geschreven zolang de workflow daar draait. Na het mergen draait de geplande run op `main`.

Haal na het mergen de `push`-trigger voor `vantage-structuurscore` uit `record.yml`; die is alleen voor het testen.
