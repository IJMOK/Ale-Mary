# 🍺 Ale Mary

A home-brew companion for the **Grainfather G30** and a keg fermenter, running on GitHub Pages.

**Plan** → **Brew** → **Ferment** → **Learn**

- **Library of brews**: recipes stored as JSON in `data/recipes/`, importable from BeerXML (Brewfather, BeerSmith, Grainfather app, Brewer's Friend).
- **Planner**: scales any recipe to your into-keg volume and efficiency, aiming for the published OG. Works out full-volume water, mash/sparge split, Campden, AMS/CRS and DWB doses, strike temp, pre-boil gravity, OG/FG/ABV, Tinseth IBU and colour.
- **Printable brewsheet**: the same layout as the old paper sheets, with boxes for actual readings. Can also print a sheet filled in from a finished log.
- **Brew-day mode**: step-by-step checklist that keeps the screen awake, with mash, boil and whirlpool timers and a beep + buzz (plus a notification if allowed) at each hop addition. Takes readings in SG or Brix, and recalculates the AMS dose from the alkalinity you measure that day.
- **Fermentation**: a dated schedule, gravity/temp readings with refractometer correction, a chart, and CSV import from iSpindel / GravityMon / BrewPiLess logs.
- **Tasting & lessons**: star ratings, notes and "next time" lessons that show up on the recipe and on future brew days.
- **Insights**: compares your equipment profile (efficiency, boil-off, grain absorption, losses) with what your logs measured, and updates it in one tap.

## Saving

Everything is plain JSON in this repo. Without a token the app reads the data published on Pages. To save, add a **fine-grained personal access token** in *Settings*, scoped to **this repo only** with **Contents: read & write**. Each change is then committed to `data/`. Edits made offline queue up and are pushed when you're back online.

## Install on your phone

Open the Pages URL in Safari/Chrome → Share → **Add to Home Screen**. It works offline after the first visit.

## Files

```
index.html, css/, js/        the app (plain ES modules, no build step)
data/equipment.json          G30 profile
data/recipes/*.json          recipe library (+ index.json)
data/logs/*.json             brew logs (+ index.json)
legacy/                      the original static brewsheets
```

Water maths follows The Homebrew Forum's CRS/AMS + DWB approach: CRS removes about 185 ppm of alkalinity per 1 ml/L. Re-check your own alkalinity with a Salifert kit and adjust the factor in Settings if needed.
