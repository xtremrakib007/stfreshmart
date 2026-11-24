'use strict';
// ═══════════════════════════════════════════════════════════════
// Shop prices: the one rule used by checkout (createOrder) and by the
// website (src/lib/store.tsx imports this file), so the price a customer
// sees is the price they are charged.
//
// Customer types (tiers):
//   visitor    not logged in
//   member     logged-in customer
//   wholesale  logged-in customer whose ERP outlet is in the Wholesale category
//   staff      staff, admins and Sales App reps (staff price)
//
// Price lists:
//   visitor    the public product: retailPrice, promoPrice, ctnPrice,
//              priceSlabs [{unit?, minQty, price}]
//   member     memberPrices/{sku}:    {price, ctnPrice?, slabs?}
//   wholesale  wholesalePrices/{sku}: {price, ctnPrice?, slabs?}
//   staff      staffPrices/{sku}:     {price, ctnPrice?}
//   customer   customerPrices/{outlet}__{sku}: {price, ctnPrice} the
//              customer's own price list in the ERP (logged-in member and
//              wholesale customers; the lowest price wins)
//
// A line is bought by the piece ('PCS', the product's own unit) or by the
// carton ('CTN'). Within a list, the highest slab for that unit that the
// quantity reaches wins, else the list's price for that unit. A customer
// pays the lowest of the lists they qualify for (visitor ⊂ member ⊂
// wholesale), so a better customer type never pays more.
// ═══════════════════════════════════════════════════════════════

const PCS = 'PCS';
const CTN = 'CTN';
const TIERS = ['visitor', 'member', 'wholesale', 'staff'];

const num = (v) => (typeof v === 'number' ? v : Number(v));
const positive = (v) => Number.isFinite(num(v)) && num(v) > 0;
const r2 = (v) => Math.round(v * 100) / 100;

/** Pieces in a carton, or 0 when the product has no carton size. */
function cartonSize(product) {
  const size = Math.floor(num(product && product.ctnSize));
  return Number.isFinite(size) && size >= 2 ? size : 0;
}

/** Cartons are sold online when the product has a carton size and price. */
function sellsCartons(product) {
  return cartonSize(product) > 0 && positive(product.ctnPrice);
}

/**
 * Single pieces are sold unless the product is marked carton-only (set in
 * the ERP, or in Admin → Products) and really is sold by the carton.
 * Carton-only applies to everyone, staff included.
 */
function sellsPieces(product) {
  return !(product && product.cartonOnly === true && sellsCartons(product));
}

/** A slab's unit: 'CTN', or 'PCS' for slabs saved before cartons existed. */
const slabUnit = (slab) => (slab && slab.unit === CTN ? CTN : PCS);

/** Valid slabs for one unit, highest minimum first. */
function slabsFor(slabs, unit) {
  if (!Array.isArray(slabs)) return [];
  return slabs
    .filter((s) => s && slabUnit(s) === unit && positive(s.minQty) && positive(s.price))
    .map((s) => ({minQty: num(s.minQty), price: num(s.price)}))
    .sort((a, b) => b.minQty - a.minQty);
}

/** The slab price the quantity reaches, or NaN. */
function slabPrice(slabs, unit, qty) {
  const s = slabsFor(slabs, unit).find((x) => qty >= x.minQty);
  return s ? s.price : NaN;
}

/** Visitor price: the public product's slabs, else promo (pieces), else list price. */
function visitorPrice(product, unit, qty) {
  const slab = slabPrice(product.priceSlabs, unit, qty);
  if (positive(slab)) return slab;
  if (unit === CTN) return sellsCartons(product) ? num(product.ctnPrice) : NaN;
  if (positive(product.promoPrice)) return num(product.promoPrice);
  return num(product.retailPrice);
}

/** Price on a member or wholesale list, or NaN when the list has none. */
function listPrice(list, unit, qty) {
  if (!list) return NaN;
  const slab = slabPrice(list.slabs, unit, qty);
  if (positive(slab)) return slab;
  const base = unit === CTN ? list.ctnPrice : list.price;
  return positive(base) ? num(base) : NaN;
}

/**
 * The price of one unit (a piece, or a carton) for a cart line.
 * @param {object} a
 * @param {object} a.product public product doc
 * @param {'PCS'|'CTN'} [a.unit]
 * @param {number} a.qty quantity in that unit
 * @param {'visitor'|'member'|'wholesale'|'staff'} a.tier
 * @param {object|null} [a.member] memberPrices doc
 * @param {object|null} [a.wholesale] wholesalePrices doc
 * @param {object|null} [a.staff] staffPrices doc
 * @param {object|null} [a.customer] customerPrices doc (the customer's ERP price list)
 * @return {number} NaN when it cannot be sold this way (e.g. no cartons)
 */
function unitPrice({
  product,
  unit = PCS,
  qty,
  tier,
  member = null,
  wholesale = null,
  staff = null,
  customer = null,
}) {
  if (!product) return NaN;
  if (unit === CTN && !sellsCartons(product)) return NaN;
  if (unit === PCS && !sellsPieces(product)) return NaN;
  if (tier === 'staff' && staff && Number.isFinite(num(staff.price))) {
    if (unit === PCS) return num(staff.price);
    return positive(staff.ctnPrice)
      ? num(staff.ctnPrice)
      : r2(num(staff.price) * cartonSize(product));
  }
  let price = visitorPrice(product, unit, qty);
  const lists =
    tier === 'wholesale'
      ? [member, wholesale, customer]
      : tier === 'member'
        ? [member, customer]
        : [];
  for (const list of lists) {
    const lp = listPrice(list, unit, qty);
    if (positive(lp) && !(lp >= price)) price = lp;
  }
  return price;
}

/**
 * The price at each quantity where it changes, for the slab table on the
 * product page: [{minQty, price}], starting at 1.
 */
function priceBreaks(args) {
  const {product, unit = PCS, tier, member = null, wholesale = null} = args;
  if (!product) return [];
  const lists =
    tier === 'staff'
      ? []
      : [
          product.priceSlabs,
          ...(tier === 'member' || tier === 'wholesale' ? [member && member.slabs] : []),
          ...(tier === 'wholesale' ? [wholesale && wholesale.slabs] : []),
        ];
  const points = new Set([1]);
  for (const slabs of lists) for (const s of slabsFor(slabs, unit)) points.add(s.minQty);
  const out = [];
  for (const q of [...points].sort((a, b) => a - b)) {
    const price = unitPrice({...args, unit, qty: q});
    if (!Number.isFinite(price)) continue;
    if (!out.length || out[out.length - 1].price !== price) out.push({minQty: q, price});
  }
  return out;
}

/** Pieces a line takes from stock. */
function piecesFor(product, unit, qty) {
  return unit === CTN ? qty * cartonSize(product) : qty;
}

module.exports = {
  PCS,
  CTN,
  TIERS,
  cartonSize,
  sellsCartons,
  slabUnit,
  slabsFor,
  unitPrice,
  priceBreaks,
  sellsPieces,
  piecesFor,
};
