'use strict';
// ═══════════════════════════════════════════════════════════════
// Shop offers, set in the ERP (ERP → Shop offers; approved by a director
// when the Head of Sales sets one) and copied here as offers/{id}:
//
//   { name, kind: 'single' | 'mix', skus: [shop product ids],
//     unit: 'CTN' | 'PCS', steps: [{minQty, pct} | {minQty, off}],
//     tiers: [] (everyone but staff) or ['visitor','member','wholesale'],
//     startDate, endDate ('YYYY-MM-DD', empty = open), active }
//
// single  one product: buy 5 CTN, RM5 off; 10 CTN, 2 % off …
// mix     mix and match: any of the products together, e.g. any 10 CTN of
//         these frozen items, 3 % off.
//
// Cartons count for a CTN offer (carton lines only); pieces for a PCS
// offer (piece lines, and cartons as the pieces they hold). The highest
// step reached gives its % off the value of those lines, or a fixed
// amount off (never more than their value). A line counts for one offer
// only: the offer worth most is taken first.
//
// The one rule used by checkout (createOrder) and by the website (the cart,
// checkout, the product page and the "add more" hints), like pricing.js.
// Tests: tests/offers.test.mjs.
// ═══════════════════════════════════════════════════════════════

const UNITS = ['CTN', 'PCS'];
const TIERS = ['visitor', 'member', 'wholesale'];
const MAX_PCT = 50;
const num = (v) => (typeof v === 'number' ? v : Number(v));
const r2 = (v) => Math.round(v * 100) / 100;
const fin = (v) => Number.isFinite(num(v));

/** Valid steps, smallest quantity first (a step has a % or an amount off). */
function cleanSteps(steps) {
  if (!Array.isArray(steps)) return [];
  const seen = new Set();
  const out = [];
  for (const s of steps) {
    if (!s) continue;
    const minQty = num(s.minQty);
    if (!Number.isSafeInteger(minQty) || minQty < 1 || minQty > 100000 || seen.has(minQty))
      continue;
    const pct = fin(s.pct) ? r2(num(s.pct)) : 0;
    const off = fin(s.off) ? r2(num(s.off)) : 0;
    if (pct > 0 && pct <= MAX_PCT) out.push({minQty, pct});
    else if (!(pct > 0) && off > 0 && off <= 100000) out.push({minQty, off});
    else continue;
    seen.add(minQty);
  }
  return out.sort((a, b) => a.minQty - b.minQty);
}

/** The offer runs today for this customer type. */
function isLive(o, ctx) {
  ctx = ctx || {};
  if (!o || o.active !== true || !UNITS.includes(o.unit)) return false;
  if (!Array.isArray(o.skus) || !o.skus.length || !cleanSteps(o.steps).length) return false;
  if (ctx.tier === 'staff') return false;
  const tiers = Array.isArray(o.tiers) ? o.tiers.filter((t) => TIERS.includes(t)) : [];
  if (tiers.length && !tiers.includes(ctx.tier || 'visitor')) return false;
  const d = ctx.date || '';
  if (d && o.startDate && d < o.startDate) return false;
  if (d && o.endDate && d > o.endDate) return false;
  return true;
}

/** "2% off" / "RM5.00 off". */
function reward(step, currency) {
  if (!step) return '';
  return step.pct ? `${step.pct}% off` : `${currency || 'RM'}${num(step.off).toFixed(2)} off`;
}

/**
 * How much of the offer the lines reach.
 * lines: [{sku, unit: 'PCS'|'CTN', qty, price, pieces?}]
 * @return {{count: number, value: number, keys: number[]}} count in the
 *   offer's unit, value of the lines that count, and their indexes.
 */
function measure(o, lines, skip) {
  const skus = new Set(o.skus);
  let count = 0;
  let value = 0;
  const keys = [];
  (lines || []).forEach((l, i) => {
    if (!l || !skus.has(l.sku) || (skip && skip.has(i))) return;
    const qty = Math.max(0, Math.floor(num(l.qty) || 0));
    if (!qty) return;
    if (o.unit === 'CTN') {
      if (l.unit !== 'CTN') return;
      count += qty;
    } else {
      count += l.unit === 'CTN' ? Math.max(0, Math.floor(num(l.pieces) || 0)) : qty;
    }
    value += qty * (num(l.price) || 0);
    keys.push(i);
  });
  return {count, value: r2(value), keys};
}

/** The step reached at this count, or null. */
function stepAt(steps, count) {
  let best = null;
  for (const s of steps) if (count >= s.minQty) best = s;
  return best;
}

const amountFor = (step, value) =>
  !step || !(value > 0) ? 0 : r2(Math.min(value, step.pct ? (value * step.pct) / 100 : step.off));

/**
 * The offers on these cart lines.
 * @param {object[]} offers offer docs with their id
 * @param {object[]} lines cart lines
 * @param {{tier?: string, date?: string, currency?: string}} ctx
 * @return {{amount: number, applied: {id: string, name: string, label: string, amount: number}[]}}
 */
function apply(offers, lines, ctx) {
  ctx = ctx || {};
  const live = (offers || []).filter((o) => isLive(o, ctx));
  const used = new Set();
  const applied = [];
  // Take the offer worth most, then the best of the rest on the lines left.
  for (;;) {
    let best = null;
    for (const o of live) {
      if (applied.some((a) => a.id === o.id)) continue;
      const m = measure(o, lines, used);
      const step = stepAt(cleanSteps(o.steps), m.count);
      const amount = amountFor(step, m.value);
      if (amount > 0 && (!best || amount > best.amount)) best = {o, m, step, amount};
    }
    if (!best) break;
    best.m.keys.forEach((k) => used.add(k));
    applied.push({
      id: String(best.o.id || ''),
      name: String(best.o.name || '').slice(0, 80),
      label: reward(best.step, ctx.currency),
      amount: best.amount,
    });
  }
  return {amount: r2(applied.reduce((s, a) => s + a.amount, 0)), applied};
}

/**
 * "Add N more" hints: for each live offer touching the cart (or, with
 * ctx.sku, that product), the next step and how many more it needs.
 * @return {{id: string, name: string, kind: 'single' | 'mix', unit: string, need: number, next: object, label: string, reached: string, skus: string[]}[]}
 */
function hints(offers, lines, ctx) {
  ctx = ctx || {};
  const out = [];
  for (const o of offers || []) {
    if (!isLive(o, ctx)) continue;
    if (ctx.sku && !o.skus.includes(ctx.sku)) continue;
    const steps = cleanSteps(o.steps);
    const m = measure(o, lines);
    if (!ctx.sku && !m.count) continue;
    const next = steps.find((s) => s.minQty > m.count);
    if (!next) continue;
    const now = stepAt(steps, m.count);
    out.push({
      id: String(o.id || ''),
      name: String(o.name || ''),
      kind: /** @type {'single' | 'mix'} */ (o.kind === 'mix' ? 'mix' : 'single'),
      unit: o.unit,
      need: next.minQty - m.count,
      next,
      label: reward(next, ctx.currency),
      reached: now ? reward(now, ctx.currency) : '',
      skus: [...o.skus],
    });
  }
  return out.sort((a, b) => a.need - b.need);
}

/** The offers a product is in (live ones), for the product page. */
function forProduct(offers, sku, ctx) {
  return (offers || []).filter((o) => isLive(o, ctx) && o.skus.includes(sku));
}

module.exports = {
  UNITS,
  TIERS,
  MAX_PCT,
  cleanSteps,
  isLive,
  reward,
  measure,
  apply,
  hints,
  forProduct,
};
