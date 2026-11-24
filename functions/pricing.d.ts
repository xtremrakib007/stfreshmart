// Types for pricing.js, which the website imports (src/lib/pricing.ts).
export type Unit = 'PCS' | 'CTN';
export type Tier = 'visitor' | 'member' | 'wholesale' | 'staff';
export interface Slab {
  unit?: Unit;
  minQty: number;
  price: number;
}
export interface PricedProduct {
  retailPrice: number;
  promoPrice?: number;
  ctnSize?: number;
  ctnPrice?: number;
  priceSlabs?: Slab[];
  /** Sold by the carton only on the website (when it has cartons). */
  cartonOnly?: boolean;
}
/** memberPrices / wholesalePrices doc. */
export interface PriceList {
  price?: number;
  ctnPrice?: number;
  slabs?: Slab[];
}
export interface StaffPrice {
  price: number;
  ctnPrice?: number;
}
export interface PriceArgs {
  product: PricedProduct;
  unit?: Unit;
  qty: number;
  tier: Tier;
  member?: PriceList | null;
  wholesale?: PriceList | null;
  staff?: StaffPrice | null;
  /** customerPrices doc: the customer's own ERP price list. */
  customer?: PriceList | null;
}
export const PCS: 'PCS';
export const CTN: 'CTN';
export const TIERS: Tier[];
export function cartonSize(product: PricedProduct): number;
export function sellsCartons(product: PricedProduct): boolean;
export function sellsPieces(product: PricedProduct): boolean;
export function slabUnit(slab: Slab): Unit;
export function slabsFor(slabs: Slab[] | undefined, unit: Unit): {minQty: number; price: number}[];
export function unitPrice(args: PriceArgs): number;
export function priceBreaks(args: Omit<PriceArgs, 'qty'>): {minQty: number; price: number}[];
export function piecesFor(product: PricedProduct, unit: Unit, qty: number): number;
