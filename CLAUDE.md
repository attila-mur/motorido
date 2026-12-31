# Motoridő

Static, dependency-free site (vanilla HTML/CSS/JS) on Render. UI text is Hungarian; code and docs are English.

- The verdict is the product: a "Körülmények" bar (1 to 10, with a one-word rating) and a short sentence with only the deciding facts ("Hideg van és fúj a szél."). No lead words such as "Mehet" or "Csak lazán". Tone: short, everyday Hungarian between riders.
- Asphalt limits are strict: the riders are fast, so cold, damp or windy already lowers the verdict. Off-road is more relaxed about cold, damp and wind. In both modes 10/10 needs 15 to 20 degrees, light wind and sunshine; penalties grow gradually from there (`graded`).
- European models only. Hungarian data comes first: stations correct the forecast, and AROME gets three votes (`HUNGARIAN_VOTES`).
- `public/js/verdict.js` holds all thresholds and wording. Each factor needs a present and a future phrase.
- `series.js`, `verdict.js` and `plan.js` stay pure: no DOM, no network, so `npm test` covers them.
- Forecast stays minimal: today, tomorrow, the day after.
- HungaroMet times are UTC and -999 means missing. Rain at hour T is the sum of the hour before T.
- `series.js` weighs the models (`applyModels`, `agree`). They are optional too: without them the main forecast decides.
- Measurements are optional: the page must work without them.
- `public/data/` is a local copy only; production reads the `data` branch.
- Design: asphalt black, white type, slow race footage behind the verdict. Race-flag colours (green, yellow, orange, red) mark the bars, the rating word, the logo mark and the cards. Each card is tinted as a whole by its own value (`gradeFacts`), not by the overall verdict.
- The mode switcher sits directly above the verdict; the footage gets the space above both.
- One grid (`.grid`, 2 columns on phones, 4 on desktop) carries place + mode, facts and later days. New blocks use it, with a soft label above a Barlow Condensed value. Bars use slanted segments like the logo mark.
- No advice of any kind: the riders are very experienced.
- `public/media/<mode>-<n>-<wide|tall>` holds slowed clips cut from Pexels videos (free, no attribution needed): road 30398173, 30323501, 30323291, 30384885; trail 10839348, 31990470, 29537674, 31990454. Road clips must show 600/1000 cc class sport bikes, never scooters or small bikes. `film.js` cycles them; bump `CLIPS` when adding more.
