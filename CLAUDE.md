# Motoridő

Static, dependency-free site (vanilla HTML/CSS/JS) on Render. UI text is Hungarian; code and docs are English.

- The verdict sentence is the product. It may be nuanced ("Mehet, de mély a sár"), never just yes or no. Tone: short, everyday Hungarian between riders. Leads: Tökéletes / Mehet / Csak lazán / Nem éri meg / Felejtős. No formal phrases, no forced slang.
- Asphalt limits are strict: the riders are fast, so cold, damp or windy already lowers the verdict. Off-road stays relaxed.
- European models only. Hungarian data comes first: stations correct the forecast, and AROME gets three votes (`HUNGARIAN_VOTES`).
- `public/js/verdict.js` holds all thresholds and wording. Each factor needs a present and a future phrase.
- `series.js`, `verdict.js` and `plan.js` stay pure: no DOM, no network, so `npm test` covers them.
- Forecast stays minimal: today, tomorrow, the day after.
- HungaroMet times are UTC and -999 means missing. Rain at hour T is the sum of the hour before T.
- `series.js` weighs the models (`applyModels`, `agree`). They are optional too: without them the main forecast decides.
- Measurements are optional: the page must work without them.
- `public/data/` is a local copy only; production reads the `data` branch.
- Design: asphalt black, white type, slow race footage behind the verdict. Race-flag colours (green, yellow, orange, red) mark only the verdict's lead words (as coloured text, no block, no capitals), deciding facts and the day markers.
- The mode switcher sits directly above the verdict; the footage gets the space above both.
- One grid (`.grid`, 2 columns on phones, 4 on desktop) carries place + mode, facts and later days. New blocks use it, with a soft label above a Barlow Condensed value. The slanted flag marks a verdict colour: name, day cells.
- No nagging tips: nothing about rain gear or where off-road riding is allowed.
- `public/media/<mode>-<n>-<wide|tall>` holds slowed clips cut from Pexels videos (free, no attribution needed): road 30398173, 30323501, 30323291, 30384885; trail 10839348, 31990470, 29537674, 31990454. Road clips must show 600/1000 cc class sport bikes, never scooters or small bikes. `film.js` cycles them; bump `CLIPS` when adding more.
