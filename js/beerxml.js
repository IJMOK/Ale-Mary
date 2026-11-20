// BeerXML 1.0 import (Brewfather, BeerSmith, Grainfather, Brewer's Friend all export it).
import { round } from './calc.js';

const txt = (el, tag) => el.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
const num = (el, tag) => parseFloat(txt(el, tag));
const kids = (el, group, item) => [...(el.getElementsByTagName(group)[0]?.getElementsByTagName(item) || [])];

function profileFor(style, ebc) {
  const s = (style || '').toLowerCase();
  if (/stout/.test(s)) return 'stout';
  if (/porter/.test(s)) return 'porter';
  if (/mild|brown/.test(s)) return 'mild';
  if (/amber|best|special|esb|red/.test(s)) return 'amber';
  if (/lager|pils|golden|blonde|kolsch|wheat|weiss/.test(s)) return 'pale';
  if (ebc > 60) return 'porter';
  return 'bitter';
}

export function parseBeerXML(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('That file is not valid BeerXML');
  return [...doc.getElementsByTagName('RECIPE')].map(rx => {
    const ferms = kids(rx, 'FERMENTABLES', 'FERMENTABLE').map(f => {
      const yieldPct = num(f, 'YIELD') || 75;
      const colorL = num(f, 'COLOR') || 2; // Lovibond in BeerXML
      return { name: txt(f, 'NAME'), kg: round(num(f, 'AMOUNT'), 3), potential: round(yieldPct / 100 * 384, 0), ebc: round(colorL > 1 ? (colorL * 1.3546 - 0.76) * 1.97 : colorL * 1.97, 0) };
    });
    const hops = kids(rx, 'HOPS', 'HOP').map(h => {
      const use = txt(h, 'USE').toLowerCase();
      return {
        name: txt(h, 'NAME'), g: round(num(h, 'AMOUNT') * 1000, 0), aa: num(h, 'ALPHA') || 0,
        time: use === 'dry hop' ? round(num(h, 'TIME') / 1440, 0) : round(num(h, 'TIME') || 0, 0),
        use: use === 'dry hop' ? 'dry' : /aroma|whirlpool/.test(use) ? 'whirlpool' : 'boil',
      };
    });
    const y = rx.getElementsByTagName('YEAST')[0];
    const mash = kids(rx, 'MASH_STEPS', 'MASH_STEP').map(m => ({ name: txt(m, 'NAME') || 'Mash', temp: round(num(m, 'STEP_TEMP'), 0), mins: round(num(m, 'STEP_TIME'), 0) }));
    const others = kids(rx, 'MISCS', 'MISC').map(m => ({ name: txt(m, 'NAME'), amount: round(num(m, 'AMOUNT') * (txt(m, 'AMOUNT_IS_WEIGHT') === 'TRUE' ? 1000 : 1), 2), unit: txt(m, 'AMOUNT_IS_WEIGHT') === 'TRUE' ? 'g' : 'item', time: round(num(m, 'TIME') || 0, 0), use: txt(m, 'USE').toLowerCase() === 'boil' ? 'boil' : 'other' }));
    const styleName = txt(rx.getElementsByTagName('STYLE')[0] || rx, 'NAME');
    const fermTemp = num(rx, 'PRIMARY_TEMP'), fermDays = num(rx, 'PRIMARY_AGE');
    const ebcGuess = ferms.reduce((s, f) => s + f.kg * f.ebc, 0) / 20;
    const og = num(rx, 'OG'), fg = num(rx, 'FG');
    return {
      name: txt(rx, 'NAME') || 'Imported recipe',
      style: styleName,
      source: `BeerXML import${txt(rx, 'BREWER') ? ' · ' + txt(rx, 'BREWER') : ''}`,
      description: txt(rx, 'NOTES'),
      batch: { volume: round(num(rx, 'BATCH_SIZE'), 1) || 20, efficiency: round(num(rx, 'EFFICIENCY'), 0) || 75 },
      og: og || null, fg: fg || null, ibu: round(num(rx, 'IBU'), 0) || null, abv: null,
      boilMins: round(num(rx, 'BOIL_TIME'), 0) || 60,
      fermentables: ferms, hops,
      yeast: y ? { name: [txt(y, 'LABORATORY'), txt(y, 'NAME')].filter(Boolean).join(' '), amount: '1 pack', attenuation: num(y, 'ATTENUATION') || null } : { name: '' },
      others, mash: mash.length ? mash : [{ name: 'Main mash', temp: 66, mins: 60 }, { name: 'Mash out', temp: 75, mins: 10 }],
      fermentation: [{ phase: 'Pitch & primary', temp: fermTemp || 19, days: fermDays || 10, notes: '' }],
      carbonation: num(rx, 'CARBONATION') || 2.0,
      water: { profile: profileFor(styleName, ebcGuess) },
      notes: '', tags: [],
    };
  });
}
