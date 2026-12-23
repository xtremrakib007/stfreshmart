// Types for delivery.js, which the website imports (src/lib/delivery.ts).
export interface DeliveryConfig {
  minOrder: number;
  /** Weekdays with deliveries, 0 = Sunday; empty = every day. */
  days: number[];
  cutoffHour: number;
}
export const WEEKDAYS: string[];
export function deliveryConfig(s: unknown): DeliveryConfig;
export function addDays(ymd: string, n: number): string;
export function earliestDelivery(cfg: DeliveryConfig, today: string, hour: number): string;
export function deliveryDates(
  cfg: DeliveryConfig,
  today: string,
  hour: number,
  count?: number,
): string[];
export function dayNames(cfg: DeliveryConfig): string;
export function isDeliveryDay(cfg: DeliveryConfig, ymd: string): boolean;
export function checkOrder(
  cfg: DeliveryConfig,
  o: {method: string; total: number; date?: string; today: string; hour: number; currency?: string},
): string;

export interface DeliverySlot {
  id: string;
  from: string;
  to: string;
  label: string;
  /** Orders a day (0 = no limit). */
  max: number;
}
export interface DeliverySlotLeft extends DeliverySlot {
  left: number;
  full: boolean;
}
export interface FeeConfig {
  fee: number;
  freeOver: number;
  zones: {name: string; postcodes: string; fee: number}[];
  zonesOnly: boolean;
}
export interface DeliveryFee {
  fee: number;
  base: number;
  zone: string;
  free: boolean;
  short: number;
  error: string;
}
export type Substitute = 'similar' | 'call' | 'refund';
export const SUBSTITUTE: Record<Substitute, string>;
export function slotList(s: unknown): DeliverySlot[];
export function slotsLeft(
  slots: DeliverySlot[],
  counts?: Record<string, number>,
): DeliverySlotLeft[];
export function slotProblem(slots: DeliverySlotLeft[], method: string, slot?: string): string;
export function postcodeIn(list: string, postcode: string): boolean;
export function feeConfig(s: unknown): FeeConfig;
export function deliveryFee(
  fc: FeeConfig,
  o: {method: string; goods: number; postcode?: string},
): DeliveryFee;
export function cleanSubstitutions(raw: unknown, skus: string[]): Record<string, Substitute> | null;
