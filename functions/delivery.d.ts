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
