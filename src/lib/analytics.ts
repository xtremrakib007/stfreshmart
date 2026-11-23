// Google Analytics 4 and Meta Pixel, switched on by putting their IDs in
// Admin → Settings → Marketing (src/app/analytics.tsx loads them). Events
// are sent only when they are loaded.
type Params = Record<string, string | number | undefined>;
type W = Window & {
  gtag?: (...a: unknown[]) => void;
  fbq?: (...a: unknown[]) => void;
};

const META: Record<string, string> = {
  add_to_cart: 'AddToCart',
  begin_checkout: 'InitiateCheckout',
  purchase: 'Purchase',
  sign_up: 'CompleteRegistration',
  search: 'Search',
};

export function track(name: string, params: Params = {}) {
  if (typeof window === 'undefined') return;
  const w = window as W;
  try {
    w.gtag?.('event', name, params);
    const meta = META[name];
    if (meta && w.fbq)
      w.fbq('track', meta, {
        value: params.value,
        currency: params.currency,
        content_ids: params.item_id ? [params.item_id] : undefined,
      });
  } catch {}
}

export const GA_RE = /^G-[A-Z0-9]{4,15}$/;
export const PIXEL_RE = /^\d{8,20}$/;
