// Push notifications to shoppers' phones and computers (Firebase Cloud
// Messaging). A device that allows notifications is saved in
// pushDevices/{tokenId} with the chats and orders it follows and whether it
// wants promotions. Only functions read or write it (firestore.rules).
//
// Messages carry data only; the shop's service worker (public/sw.js) shows
// them, so the same code works for the installed app and the browser.
const crypto = require('crypto');

const MAX_CHATS = 20;
const MAX_ORDERS = 30;
const TITLE_MAX = 60;
const BODY_MAX = 180;
const URL_MAX = 200;
// Codes for a token that will never work again: its device is removed.
const DEAD = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

/** An FCM registration token as the browser gives it, or '' when it is not one. */
function cleanToken(t) {
  if (typeof t !== 'string') return '';
  const s = t.trim();
  return s.length >= 20 && s.length <= 4096 && /^[A-Za-z0-9_:.-]+$/.test(s) ? s : '';
}

/** The device's document id: a hash, so the token is not in the path. */
function tokenId(token) {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 40);
}

/** A chat or order id the shop made (random, 20 to 40 letters and digits), or ''. */
function cleanDocId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9]{20,40}$/.test(id) ? id : '';
}

/** Adds `id` to the end of `list`, keeping the newest `max`. */
function follow(list, id, max) {
  const out = (Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x !== id);
  if (id) out.push(id);
  return out.slice(-max);
}

/** A link inside the shop ('/…'), or '' for anything else. */
function cleanPath(u) {
  if (typeof u !== 'string') return '';
  const s = u.trim();
  return s.length <= URL_MAX && /^\/(?!\/)[^\s\\]*$/.test(s) ? s : '';
}

const clip = (s, n) => {
  const t = String(s == null ? '' : s)
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

/**
 * An admin's promotion message, checked: {title, body, url, image} or
 * {error}. `url` is a page of the shop (default the Promotions page);
 * `image` an https picture, or none.
 */
function cleanCampaign(d) {
  const x = d || {};
  const title = clip(x.title, TITLE_MAX + 1);
  const body = clip(x.body, BODY_MAX + 1);
  if (!title) return {error: 'Write a title.'};
  if (title.length > TITLE_MAX) return {error: `The title is at most ${TITLE_MAX} characters.`};
  if (!body) return {error: 'Write the message.'};
  if (body.length > BODY_MAX) return {error: `The message is at most ${BODY_MAX} characters.`};
  const rawUrl = x.url == null || x.url === '' ? '/promotions' : x.url;
  const url = cleanPath(rawUrl);
  if (!url) return {error: 'The link must be a page of this shop, starting with /.'};
  let image = '';
  if (x.image) {
    image = typeof x.image === 'string' ? x.image.trim() : '';
    if (!/^https:\/\/[^\s]+$/.test(image) || image.length > 500)
      return {error: 'The picture must be an https:// link.'};
  }
  return {title, body, url, image};
}

/** The shop's order number for an order id (same as checkout and the ERP). */
function orderRef(id) {
  return 'WEB-' + String(id).slice(0, 10).toUpperCase();
}

const STATUS = {
  Accepted: ['✅ Order accepted', 'We have accepted order {ref} and will prepare it.'],
  Preparing: ['🧺 Preparing your order', 'We are packing order {ref}.'],
  Ready: ['📦 Order ready', 'Order {ref} is ready.'],
  'Out For Delivery': ['🚚 On the way', 'Order {ref} is out for delivery.'],
  Delivered: ['🎉 Delivered', 'Order {ref} has been delivered. Thank you!'],
  Cancelled: ['Order cancelled', 'Order {ref} was cancelled. Contact us if you have questions.'],
};

/** The notification for an order that moved to `status`, or null for none. */
function orderPush(id, status) {
  const s = STATUS[status];
  if (!s) return null;
  const ref = orderRef(id);
  return {
    title: s[0],
    body: s[1].replace('{ref}', ref),
    url: `/track?ref=${encodeURIComponent(ref)}`,
    tag: `order-${id}`,
  };
}

/** The notification for a staff reply in a chat (`summary` is its short text). */
function chatPush(chatId, summary, shopName) {
  return {
    title: `💬 ${clip(shopName || 'The shop', 40)} replied`,
    body: clip(summary || 'New message', BODY_MAX),
    url: '/?chat=1',
    tag: `chat-${chatId}`,
  };
}

/** The FCM message (data only, strings) for `tokens`. */
function message(tokens, n) {
  const data = {title: n.title, body: n.body, url: n.url || '/', tag: n.tag || ''};
  if (n.image) data.image = n.image;
  return {
    tokens,
    data,
    webpush: {headers: {Urgency: 'high', TTL: String(n.ttl || 86400)}},
  };
}

/** Whether a send error means the token is gone for good. */
function deadToken(err) {
  return !!(err && DEAD.has(err.code));
}

module.exports = {
  MAX_CHATS,
  MAX_ORDERS,
  TITLE_MAX,
  BODY_MAX,
  cleanToken,
  tokenId,
  cleanDocId,
  follow,
  cleanPath,
  cleanCampaign,
  orderRef,
  orderPush,
  chatPush,
  message,
  deadToken,
};
