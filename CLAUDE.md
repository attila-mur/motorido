# Motoridő

Static, dependency-free site (vanilla HTML/CSS/JS) on Render. UI text is Hungarian; code and docs are English.

- The verdict sentence is the product. It may be nuanced ("Jó terepezni, de mély sárra számíts"), never just yes or no.
- `public/js/verdict.js` holds all thresholds and wording. Each factor needs a present and a future phrase.
- `series.js`, `verdict.js` and `plan.js` stay pure: no DOM, no network, so `npm test` covers them.
- Forecast stays minimal: today, tomorrow, the day after.
- HungaroMet times are UTC and -999 means missing. Rain at hour T is the sum of the hour before T.
- Measurements are optional: the page must work without them.
- `public/data/` is a local copy only; production reads the `data` branch.
- Design: neutral page, and only the verdict plate carries colour. Muted sign colours, never neon. Fact names sit directly above their values.
