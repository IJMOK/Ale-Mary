// Brewing maths. Metric throughout: kg, g, L, °C, SG.

export const DEFAULT_EQUIPMENT = {
  name: 'Grainfather G30',
  efficiency: 85,          // % mash efficiency into the kettle (pre-boil)
  boilOffPerHr: 3.5,       // L/hr
  grainAbsorption: 0.8,    // L/kg retained by spent grain
  mashThickness: 3.0,      // L/kg
  mashDeadspace: 3.5,      // L under the false bottom
  kettleLoss: 2.0,         // L trub/chiller loss post-boil -> fermenter
  fermenterMax: 23,        // L max fill of the keg fermenter
  defaultBatch: 21,        // L into fermenter
  strikeOffset: 7,         // °C above first mash rest
  spargeTemp: 75,
  spargeMethod: 'cooler',  // 'cooler' | 'heater'
  sourceAlkalinity: 205,   // ppm CaCO3
  crsFactor: 185,          // ppm alkalinity removed per 1 ml/L CRS/AMS
  dwbPerL: 0.5,            // g/L of total liquor
  campdenLitresPerTablet: 64,
  wcf: 1.04,               // refractometer wort correction factor
};

// Residual alkalinity targets (ppm CaCO3) by water profile.
export const WATER_PROFILES = {
  pale:   { label: 'Pale / Golden / Lager', alk: 30 },
  bitter: { label: 'Bitter / Pale Ale',     alk: 35 },
  amber:  { label: 'Amber / Best Bitter',   alk: 60 },
  mild:   { label: 'Mild / Brown',          alk: 100 },
  porter: { label: 'Porter',                alk: 110 },
  stout:  { label: 'Stout',                 alk: 130 },
  none:   { label: 'No acid (dark/soft)',   alk: null },
};

// Common UK malts: potential (SG points per kg per L at 100%), EBC.
export const MALTS = [
  ['Pale Ale Malt', 308, 6], ['Maris Otter', 317, 6], ['Golden Promise', 308, 5],
  ['Extra Pale Malt', 308, 4], ['Pilsner Malt', 308, 3.5], ['Vienna Malt', 300, 8],
  ['Munich Malt', 300, 20], ['Wheat Malt', 308, 4], ['Flaked Barley', 267, 3],
  ['Flaked Oats', 275, 2], ['Crystal Malt 150', 284, 150], ['Crystal Malt 240', 284, 240],
  ['Dark Crystal', 284, 350], ['Amber Malt', 267, 60], ['Brown Malt', 267, 150],
  ['Chocolate Malt', 234, 900], ['Roasted Barley', 209, 1300], ['Black Malt', 209, 1400],
  ['Torrified Wheat', 300, 4], ['Invert Sugar No.2', 300, 60], ['Dextrose', 384, 0],
  ['Carapils', 275, 4],
];
export const HOPS = [
  ['East Kent Goldings', 5.5], ['Styrian Goldings', 4.0], ['Styrian Goldings Celeia', 4.0],
  ['Fuggles', 4.5], ['Challenger', 7.5], ['Target', 10.5], ['Northdown', 8.0],
  ['First Gold', 7.5], ['Bramling Cross', 6.0], ['Progress', 6.0], ['Admiral', 14.5],
  ['Cascade', 6.5], ['Citra', 12.5], ['Mosaic', 12.0], ['Saaz', 3.5], ['Hallertau Mittelfrüh', 4.0],
];

const r = (n, dp = 1) => Number.isFinite(n) ? Math.round(n * 10 ** dp) / 10 ** dp : 0;
export const round = r;

// ---------- Gravity / refractometer ----------
export const sgToBrix = sg => r(((182.4601 * sg - 775.6821) * sg + 1262.7794) * sg - 669.5622, 1);
export const brixToSG = (brix, wcf = 1.04) => {
  const b = brix / wcf;
  return r(1 + b / (258.6 - (b / 258.2) * 227.1), 3);
};
// Terrill cubic: corrected FG from original & current Brix readings.
export const refracFG = (ob, fb, wcf = 1.04) => {
  const o = ob / wcf, f = fb / wcf;
  return r(1 - 0.0044993 * o + 0.011774 * f + 0.00027581 * o * o - 0.0012717 * f * f
    - 0.0000072800 * o ** 3 + 0.000063293 * f ** 3, 3);
};
// Accept "1.042" or "10.5" (Brix). Returns SG or null.
export function parseGravity(v, wcf = 1.04) {
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return null;
  if (n > 0.98 && n < 1.2) return n;
  if (n >= 1.2 && n < 40) return brixToSG(n, wcf);
  return null;
}
export const abv = (og, fg) => r((og - fg) * 131.25, 1);
export const attenuation = (og, fg) => r(((og - fg) / (og - 1)) * 100, 0);
export const pts = sg => (sg - 1) * 1000;

// ---------- Recipe maths ----------
export const potentialPoints = ferms => ferms.reduce((s, f) => s + (+f.kg || 0) * (+f.potential || 300), 0);
export const og = (ferms, volL, eff) => volL > 0 ? r(1 + potentialPoints(ferms) * (eff / 100) / volL / 1000, 3) : 1;
export const grainKg = ferms => r(ferms.filter(f => !/sugar|dextrose|syrup|honey/i.test(f.name)).reduce((s, f) => s + (+f.kg || 0), 0), 2);

export function ebc(ferms, volL) {
  const gal = volL / 3.78541;
  const mcu = ferms.reduce((s, f) => s + (+f.kg || 0) * 2.20462 * ((+f.ebc || 0) / 1.97), 0) / (gal || 1);
  return r(1.4922 * mcu ** 0.6859 * 1.97, 0);
}
export function ebcToHex(e) {
  const srm = e / 1.97;
  const stops = [[2,'#f8e08e'],[4,'#f3c344'],[6,'#e8a023'],[9,'#d4801a'],[13,'#b45a12'],[18,'#8e3d0c'],[25,'#5f2208'],[35,'#3a1406'],[50,'#1e0b04'],[80,'#0d0502']];
  for (const [s, c] of stops) if (srm <= s) return c;
  return '#0d0502';
}

// Tinseth IBU
export function ibu(hops, ogSG, postBoilL) {
  const big = 1.65 * 0.000125 ** (ogSG - 1);
  return r(hops.reduce((s, h) => {
    if (h.use === 'dry') return s;
    const t = h.use === 'whirlpool' ? Math.min(+h.time || 15, 20) * 0.5 : +h.time || 0; // whirlpool ~ half utilisation
    const u = big * (1 - Math.exp(-0.04 * t)) / 4.15;
    return s + u * ((+h.aa || 0) / 100) * (+h.g || 0) * 1000 / postBoilL;
  }, 0), 0);
}

export function volumes(eq, grain, intoFerm, boilMins = 60) {
  const postBoil = intoFerm + eq.kettleLoss;
  const preBoil = postBoil + eq.boilOffPerHr * boilMins / 60;
  const total = preBoil + grain * eq.grainAbsorption;
  const mash = grain * eq.mashThickness + eq.mashDeadspace;
  const sparge = Math.max(0, total - mash);
  return { intoFerm: r(intoFerm), postBoil: r(postBoil), preBoil: r(preBoil), total: r(total), mash: r(mash), sparge: r(sparge) };
}

export function water(eq, totalL, targetAlk, alkOverride) {
  const src = alkOverride ?? eq.sourceAlkalinity;
  const crsPerL = targetAlk == null ? 0 : Math.max(0, (src - targetAlk) / eq.crsFactor);
  const tabs = Math.max(0.25, Math.ceil((totalL / eq.campdenLitresPerTablet) * 4) / 4);
  return {
    source: src,
    target: targetAlk,
    crsPerL: r(crsPerL, 2),
    crsMl: r(crsPerL * totalL, 1),
    residual: targetAlk == null ? src : r(src - crsPerL * eq.crsFactor, 0),
    dwbG: r(eq.dwbPerL * totalL, 1),
    campden: tabs,
  };
}

export const fraction = n => {
  const w = Math.floor(n), f = n - w;
  const map = { 0.25: '¼', 0.5: '½', 0.75: '¾' };
  const fr = map[r(f, 2)] || (f ? r(f, 2).toString().slice(1) : '');
  return (w ? w : '') + fr || '0';
};

// Full plan for a recipe at a given batch size on the given equipment.
export function plan(recipe, eq, opts = {}) {
  const intoFerm = +opts.volume || +recipe.planVolume || eq.defaultBatch;
  const eff = +opts.efficiency || eq.efficiency;
  const recVol = +recipe.batch?.volume || intoFerm;
  const recEff = +recipe.batch?.efficiency || eff;
  // Scale the grist to hit the recipe's published OG on *your* kit; fall back to
  // volume x efficiency ratio when the recipe has no OG.
  const vScale = intoFerm / recVol;
  const postBoilL = intoFerm + eq.kettleLoss;
  const pot0 = potentialPoints(recipe.fermentables || []);
  const gScale = (recipe.og && pot0 && opts.mode !== 'ratio')
    ? (pts(+recipe.og) * postBoilL) / (pot0 * eff / 100)
    : vScale * (recEff / eff);
  const scaleFerms = opts.scale !== false;
  const ferms = (recipe.fermentables || []).map(f => ({ ...f, kg: r((+f.kg || 0) * (scaleFerms ? gScale : 1), 3) }));
  const hops = (recipe.hops || []).map(h => {
    const aaAdj = h.aaActual && h.aa ? h.aa / h.aaActual : 1;
    return { ...h, g: r((+h.g || 0) * vScale * aaAdj, 0), aa: h.aaActual || h.aa };
  });
  const others = (recipe.others || []).map(o => ({ ...o, amount: o.scale === false ? o.amount : r((+o.amount || 0) * vScale, 2) }));
  const grain = grainKg(ferms);
  const vol = volumes(eq, grain, intoFerm, +recipe.boilMins || 60);
  const ogPost = og(ferms, vol.postBoil, eff);
  const preBoilSG = og(ferms, vol.preBoil, eff);
  const prof = WATER_PROFILES[recipe.water?.profile] || WATER_PROFILES.bitter;
  const target = recipe.water?.targetAlk ?? prof.alk;
  const w = water(eq, vol.total, target, opts.alkalinity);
  if (recipe.water?.dwbPerL != null) w.dwbG = r(recipe.water.dwbPerL * vol.total, 1);
  const att = +recipe.yeast?.attenuation || (recipe.og && recipe.fg ? attenuation(recipe.og, recipe.fg) : 75);
  const fg = r(1 + (ogPost - 1) * (1 - att / 100), 3);
  const firstMash = recipe.mash?.[0]?.temp || 66;
  return {
    volume: intoFerm, efficiency: eff, gScale: r(gScale, 3),
    fermentables: ferms, hops, others, grain, vol, water: w,
    preBoilSG, og: ogPost, fg, abv: abv(ogPost, fg), ibu: ibu(hops, ogPost, vol.postBoil),
    ebc: ebc(ferms, vol.postBoil), strike: r(firstMash + eq.strikeOffset, 1),
    overfill: intoFerm > eq.fermenterMax,
  };
}

// What a finished brew log tells us about the kit.
export function learnFromLog(log, eq) {
  const p = log.plan, rd = log.readings || {};
  if (!p) return {};
  const out = {};
  const pot = potentialPoints(p.fermentables);
  const pre = parseGravity(rd.preBoilSG, eq.wcf), preV = +rd.preBoilVol;
  if (pre && preV) out.efficiency = r(pts(pre) * preV / pot * 100, 0);
  const postV = +rd.postBoilVol;
  if (preV && postV) out.boilOffPerHr = r((preV - postV) / ((+log.recipe?.boilMins || 60) / 60), 1);
  const tot = +rd.totalWater || p.vol.total;
  if (preV && p.grain) out.grainAbsorption = r((tot - preV) / p.grain, 2);
  const fermV = +rd.intoFermVol;
  if (postV && fermV) out.kettleLoss = r(postV - fermV, 1);
  const o = parseGravity(rd.og, eq.wcf);
  const f = rd.fgBrix && rd.ogBrix ? refracFG(+rd.ogBrix, +rd.fgBrix, eq.wcf) : parseGravity(rd.fg, eq.wcf);
  if (o) out.og = o;
  if (f && f < 1.05) out.fg = f;
  if (o && f) { out.abv = abv(o, f); out.attenuation = attenuation(o, f); }
  return out;
}

export function suggestions(log, eq) {
  const L = learnFromLog(log, eq), p = log.plan, rd = log.readings || {}, s = [];
  if (!p) return s;
  if (L.efficiency && Math.abs(L.efficiency - p.efficiency) >= 3)
    s.push(`Mash efficiency was ${L.efficiency}% against ${p.efficiency}% planned. ${L.efficiency > p.efficiency ? 'Use less grain or brew longer next time.' : 'Check crush, mash pH and sparge; or plan at a lower efficiency.'}`);
  if (rd.preBoilVol && Math.abs(rd.preBoilVol - p.vol.preBoil) >= 1)
    s.push(`Pre-boil volume ${rd.preBoilVol} L vs ${p.vol.preBoil} L planned; grain absorption looks like ${L.grainAbsorption} L/kg.`);
  if (L.boilOffPerHr && Math.abs(L.boilOffPerHr - eq.boilOffPerHr) >= 0.5)
    s.push(`Boil-off was ${L.boilOffPerHr} L/hr (profile says ${eq.boilOffPerHr}).`);
  if (L.og && Math.abs(pts(L.og) - pts(p.og)) >= 3)
    s.push(`OG landed at ${L.og.toFixed(3)} vs ${p.og.toFixed(3)} target.`);
  if (L.fg && Math.abs(pts(L.fg) - pts(p.fg)) >= 3)
    s.push(`FG ${L.fg.toFixed(3)} vs ${p.fg.toFixed(3)} expected (${L.attenuation}% attenuation). ${L.fg > p.fg ? 'Mash cooler, pitch more yeast or warm up earlier.' : 'Mash a touch warmer for more body.'}`);
  return s;
}
