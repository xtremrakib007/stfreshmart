// Billplz (Malaysian online banking FPX, cards, e-wallets): create a bill
// for an order and check the signed messages Billplz sends back. Settings
// (API key, collection, X Signature key) are in Firestore private/billplz,
// readable by admins and these functions only.
'use strict';

const crypto = require('crypto');

const base = (sandbox) =>
  sandbox ? 'https://www.billplz-sandbox.com/api/v3' : 'https://www.billplz.com/api/v3';

/**
 * Billplz's X Signature: every field except x_signature, as key+value,
 * sorted, joined with "|", HMAC-SHA256 with the X Signature key.
 * Redirect fields arrive as billplz[id] etc.; pass them without the prefix.
 * @param {Object<string, string>} fields
 * @param {string} key
 * @return {string}
 */
function signature(fields, key) {
  const src = Object.keys(fields)
    .filter((k) => k !== 'x_signature')
    .map((k) => `${k}${fields[k] == null ? '' : fields[k]}`)
    .sort()
    .join('|');
  return crypto.createHmac('sha256', String(key)).update(src).digest('hex');
}

/** Whether a callback or redirect is really from Billplz. */
function verify(fields, key) {
  const given = String((fields && fields.x_signature) || '');
  if (!key || !/^[a-f0-9]{64}$/.test(given)) return false;
  const want = signature(fields, key);
  return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(given));
}

/** Settings that are complete enough to take payments. */
function ready(cfg) {
  return !!(
    cfg &&
    cfg.enabled === true &&
    typeof cfg.apiKey === 'string' &&
    cfg.apiKey.length >= 10 &&
    typeof cfg.collectionId === 'string' &&
    cfg.collectionId.length >= 4 &&
    typeof cfg.xSignatureKey === 'string' &&
    cfg.xSignatureKey.length >= 10
  );
}

/**
 * Creates the bill for an order (the customer pays on the URL it returns).
 * @param {object} cfg private/billplz
 * @param {object} p
 * @return {Promise<{id: string, url: string}>}
 */
async function createBill(cfg, {orderId, ref, amount, name, phone, email, siteUrl}) {
  const body = new URLSearchParams({
    collection_id: cfg.collectionId,
    description: `Order ${ref}`.slice(0, 200),
    name: String(name || 'Customer').slice(0, 255),
    amount: String(Math.round(amount * 100)),
    callback_url: `${siteUrl}/api/billplz-callback`,
    redirect_url: `${siteUrl}/pay?order=${encodeURIComponent(ref)}`,
    reference_1_label: 'Order',
    reference_1: ref,
    reference_2_label: 'Id',
    reference_2: orderId,
  });
  const mobile = String(phone || '').replace(/\D/g, '');
  if (email) body.set('email', String(email));
  if (mobile) body.set('mobile', mobile.startsWith('0') ? '6' + mobile : mobile);
  if (!email && !mobile) body.set('email', 'noreply@example.com');
  const res = await fetch(`${base(cfg.sandbox === true)}/bills`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${cfg.apiKey}:`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    signal: AbortSignal.timeout(10000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.id || !json.url)
    throw new Error(`Billplz ${res.status}: ${JSON.stringify(json.error || json).slice(0, 200)}`);
  return {id: String(json.id), url: String(json.url)};
}

module.exports = {base, signature, verify, ready, createBill};
