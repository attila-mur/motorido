# Motoridő

Static, dependency-free site (vanilla HTML/CSS/JS) on Render. UI text is Hungarian; code and docs are English.

- The verdict sentence is the product. It may be nuanced ("Jó terepezni, de mély sárra számíts"), never just yes or no.
- `public/js/verdict.js` holds all thresholds and wording. Each factor needs a present and a future phrase.
- `series.js`, `verdict.js` and `plan.js` stay pure: no DOM, no network, so `npm test` covers them.
- Forecast stays minimal: today, tomorrow, the day after.
- HungaroMet times are UTC and -999 means missing. Rain at hour T is the sum of the hour before T.
- Measurements are optional: the page must work without them.
- `public/data/` is a local copy only; production reads the `data` branch.
- Design: asphalt black, white type, slow race footage behind the verdict. Race-flag colours (green, yellow, orange, red) mark only the verdict's lead words, deciding facts and the day markers.
- No nagging tips: nothing about rain gear or where off-road riding is allowed.
- `public/media/` holds loops cut from Pexels videos 30323472 (road) and 10839348 (trail), free to use without attribution.
