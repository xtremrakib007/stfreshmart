// Reading a typed or pasted order ("S001 10", "Chicken wings 5 ctn",
// "3 x Milo can") into products, units and quantities.
import {CTN, PCS, sellsCartons, sellsPieces} from './pricing';
import type {Product} from './types';
import {matcher} from './search';

export type Unit = typeof PCS | typeof CTN;
export type ParsedLine = {
  text: string;
  qty: number;
  wantsCarton: boolean;
  /** Best match first; empty when nothing matches. */
  matches: Product[];
};

const CARTON_WORDS = /^(ctn|ctns|carton|cartons|kotak|box|boxes|case|cases)$/i;
const UNIT_WORDS =
  /^(pcs|pc|piece|pieces|unit|units|btl|bottle|bottles|pkt|pack|packs|kg|tin|tins|can|cans|ea|nos)$/i;

/** Splits one line into what to look for, the quantity and the unit word. */
export function readLine(line: string): {query: string; qty: number; unitWord: string} | null {
  const s = line
    .replace(/[\t;|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;
  // "3 ctn Milo", "3 x Milo"
  let m = s.match(/^(\d+(?:\.\d+)?)\s*([a-z]+)?\s*[x×*]?\s+(.+)$/i);
  if (m && (!m[2] || /^x$/i.test(m[2]) || CARTON_WORDS.test(m[2]) || UNIT_WORDS.test(m[2])))
    return {query: m[3], qty: Number(m[1]), unitWord: /^x$/i.test(m[2] || '') ? '' : m[2] || ''};
  // "Milo 3 ctn", "Milo x3", "S001, 10"
  m = s.match(/^(.+?)[\s,:x×*-]+(\d+(?:\.\d+)?)\s*([a-z]+)?$/i);
  if (m && (!m[3] || CARTON_WORDS.test(m[3]) || UNIT_WORDS.test(m[3])))
    return {query: m[1].replace(/[\s,:x×*-]+$/, ''), qty: Number(m[2]), unitWord: m[3] || ''};
  return {query: s, qty: 1, unitWord: ''};
}

/** Products matching a query: the exact code first, then names with every word. */
export function findProducts(query: string, products: Product[]): Product[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const exact = products.filter((p) => p.id.toLowerCase() === q);
  if (exact.length) return exact;
  const find = matcher(q);
  return (
    products
      .filter(find)
      // In stock first, then the shortest (closest) name.
      .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || a.name.length - b.name.length)
      .slice(0, 6)
  );
}

export function parseOrder(text: string, products: Product[]): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const line of text.split(/\r?\n/).slice(0, 200)) {
    const r = readLine(line);
    if (!r) continue;
    out.push({
      text: line.trim(),
      qty: Math.max(1, Math.floor(r.qty) || 1),
      wantsCarton: CARTON_WORDS.test(r.unitWord),
      matches: findProducts(r.query, products),
    });
  }
  return out;
}

/** The unit to use for a product: cartons when asked for and sold, else what it sells. */
export function unitFor(p: Product, wantsCarton: boolean): Unit {
  if (wantsCarton && sellsCartons(p)) return CTN;
  return sellsPieces(p) ? PCS : CTN;
}

/**
 * "Order again" from the customer's account page (the ERP customer portal,
 * sts functions/customer-portal.js reorderLines): the quick order link's
 * ?lines= in an exact form, one product and unit per line:
 * "CODE<tab>qty<tab>c" (cartons) or "…<tab>p" (pieces). The code is the
 * product id, else its name. Read exactly, so a number code ("123 4") is
 * never taken for a quantity.
 */
export function readReorder(lines: string, products: Product[]): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const line of String(lines || '')
    .split(/\r?\n/)
    .slice(0, 80)) {
    const [code = '', q = '', u = ''] = line.split('\t');
    const c = code.trim().slice(0, 100);
    const qty = Math.floor(Number(q));
    if (!c || !(qty > 0)) continue;
    const exact = products.filter((p) => p.id.toLowerCase() === c.toLowerCase());
    out.push({
      text: `${c} ${Math.min(qty, 99999)}${u === 'c' ? ' ctn' : ''}`,
      qty: Math.min(qty, 99999),
      wantsCarton: u === 'c',
      matches: exact.length ? exact : findProducts(c, products),
    });
  }
  return out;
}
