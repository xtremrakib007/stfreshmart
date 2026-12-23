'use client';
// What the cart and checkout show about delivery: the minimum order (with how
// much more is needed) and the delivery days. Rules: functions/delivery.js.
import {useStore} from '@/lib/store';
import {LOC} from '@/lib/country';
import {dayNames, deliveryConfig, deliveryFee, earliestDelivery, feeConfig} from '@/lib/delivery';

export function useDelivery() {
  const {settings} = useStore();
  const cfg = deliveryConfig(settings);
  const now = new Date();
  const today = LOC.dayStr(now);
  const hour = Number(String(LOC.time(now)).slice(0, 2));
  return {cfg, today, hour, earliest: earliestDelivery(cfg, today, hour)};
}

/** "dd Mon yyyy, Wed" for a 'YYYY-MM-DD' date. */
export function niceDate(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function DeliveryNote({total, postcode = ''}: {total: number; postcode?: string}) {
  const {settings, offerDiscount} = useStore();
  const {cfg, earliest} = useDelivery();
  // The delivery fee and how much more for free delivery (on the goods after offers).
  const goods = Math.max(0, total - (offerDiscount?.amount || 0));
  const fee = deliveryFee(feeConfig(settings), {method: 'standard', goods, postcode});
  const freeOver = feeConfig(settings).freeOver;
  const showFree = fee.base > 0 && freeOver > 0 && !fee.error;
  if (!cfg.minOrder && !cfg.days.length && !showFree) return null;
  const money = (v: number) => `${settings.currency}${v.toFixed(2)}`;
  const short = Math.max(0, cfg.minOrder - total);
  const pct = cfg.minOrder ? Math.min(100, Math.round((total / cfg.minOrder) * 100)) : 100;
  return (
    <div className="space-y-2 rounded-xl border border-line bg-white p-3 text-sm">
      {cfg.minOrder > 0 && (
        <div>
          <p
            className={short > 0 ? 'font-semibold text-amber-800' : 'font-semibold text-green-700'}
          >
            {short > 0
              ? `Add ${money(short)} more for delivery (minimum order ${money(cfg.minOrder)}).`
              : `✓ Minimum order for delivery reached.`}
          </p>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-frost">
            <div
              className={'h-full rounded-full ' + (short > 0 ? 'bg-amber-500' : 'bg-green-600')}
              style={{width: `${pct}%`}}
            />
          </div>
          {short > 0 && <p className="mt-1 text-xs text-ink/60">Pickup has no minimum.</p>}
        </div>
      )}
      {showFree && (
        <div>
          <p className={fee.free ? 'font-semibold text-green-700' : 'font-semibold text-sky-800'}>
            {fee.free
              ? '✓ Free delivery on this order.'
              : `Add ${money(fee.short)} more for free delivery.`}
          </p>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-frost">
            <div
              className={'h-full rounded-full ' + (fee.free ? 'bg-green-600' : 'bg-sky-600')}
              style={{width: `${Math.min(100, Math.round((goods / freeOver) * 100))}%`}}
            />
          </div>
        </div>
      )}
      {cfg.days.length > 0 && (
        <p className="text-ink/70">
          {`🚚 We deliver on ${dayNames(cfg)}. Order by ${String(cfg.cutoffHour).padStart(2, '0')}:00 for the next delivery day.`}{' '}
          <span className="font-semibold text-ink">{`Earliest delivery: ${niceDate(earliest)}`}</span>
        </p>
      )}
    </div>
  );
}
