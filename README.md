# Motoridő

Egy mondatban megmondja, érdemes-e ma motorra ülni, külön aszfaltra és terepre.

A one-sentence answer to "should I ride today?" for motorcyclists in Hungary, with separate logic for road and off-road.

## How it works

- **Open-Meteo** (German ICON), called from the browser: 7 past days and 3 forecast days of hourly temperature, rain, gusts, sunshine, evaporation, snow, soil temperature and moisture, plus sunrise and sunset.
- **AROME**, HungaroMet's own 2.5 km model for the next 48 hours (temperature, road surface temperature, gusts, rain). The GitHub Action cuts it into small map tiles. It has as much say as three other models.
- **Six European forecasts** (German ICON, European Centre, French, British, Danish, Dutch) through Open-Meteo, called from the browser. No American model is used. Temperature, gusts and visibility use the middle value. Rain needs a majority; if fewer see it, it becomes a chance of rain. Thunder, ice, snow and fog count when a third of the models see them.
- **HungaroMet**, collected by a scheduled GitHub Action: measured rain, wind, temperature and visibility from about 275 stations, plus official warnings per county. Measured rain replaces modelled past rain wherever a station is within 30 km, and measured temperature corrects the next hours of the forecast.
- Two small simulations run on that rain: a water film on asphalt that dries in hours, and water in the topsoil that takes days to drain.
- Every factor gets a penalty, different for road and off-road. The worst counts in full, the rest by half, and the total picks one of four levels. The top one or two factors become the sentence.

If the measurements are missing or old, the page falls back to Open-Meteo alone and says so.

| File | Role |
| --- | --- |
| `public/js/series.js` | Merges sources, simulates road and soil |
| `public/js/verdict.js` | Penalties, levels and wording: tune the verdict here |
| `public/js/plan.js` | Now, later today, tomorrow and the day after |
| `scripts/fetch-measurements.mjs` | Collects HungaroMet data into one JSON |

## Development

No dependencies, no build step. Needs Node 22 or newer.

```bash
npm run data   # download current measurements
npm run dev    # http://localhost:5180
npm test
```

## Deploy

`render.yaml` describes a static site on Render. The `data.yml` workflow refreshes `measurements.json` on the `data` branch every two hours. GitHub may pause scheduled workflows in a repo with no activity for 60 days; re-enable it on the Actions tab if that happens.

## Sources

Weather data: [HungaroMet Nonprofit Zrt.](https://odp.met.hu/) and [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). The verdict is an estimate, not safety advice.
