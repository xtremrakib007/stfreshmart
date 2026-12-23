// Report a problem with an order: from the tracking page (order number and
// the mobile number it was placed with, so guests can report too), once the
// order is delivered. The customer picks the items, why, how many, adds up
// to 3 photos and asks for a credit or replacements.
//
// orderProblems/{id}: { orderId, orderRef, erpOrderId, customer {name, phone},
//   customerUid, lines [{sku, name, unit, qty, pieces, price, reason}],
//   resolution refund | replace, note, photos [{path, url}], value,
//   status new | received | accepted | done | rejected,
//   decisionNote, creditNoteNo, creditAmount, replacementOrderNo,
//   createdAt, updatedAt }
// new: waiting for the ERP to pick it up (every 2 minutes); received: staff
// are checking it; accepted: a credit is waiting for a second ERP admin;
// done: credited (credit note) or replacements on their way.
// Written by the server only. Used by functions/index.js (reportOrderProblem,
// trackOrder, orderProblemPush); tested in tests/order-problems.test.mjs.
'use strict';

const REASONS = {
  damaged: 'Damaged',
  missing: 'Missing',
  wrong: 'Wrong item',
  expired: 'Expired or close to expiry',
  short: 'Fewer than ordered',
  quality: 'Poor quality',
};
const RESOLUTIONS = {refund: 'Credit to my account', replace: 'Send replacements'};
const STATUS = {
  new: 'Sent',
  received: 'Being checked',
  accepted: 'Accepted',
  done: 'Sorted',
  rejected: 'Not accepted',
};
const REPORT_DAYS = 14;
const MAX_PHOTOS = 3;
const MAX_NOTE = 500;
const DAY = 86400000;

const str = (v) => (v == null ? '' : String(v)).trim();
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(num(v) * 100) / 100;
const toMs = (t) =>
  t && typeof t.toMillis === 'function'
    ? t.toMillis()
    : t && typeof t.toDate === 'function'
      ? t.toDate().getTime()
      : Date.parse(t || '') || 0;

/** When the order was delivered, as well as we know (its delivery day, else placed). */
function deliveredMs(order) {
  const d = str(order && order.delivery && order.delivery.date);
  return (
    (/^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(d + 'T23:59:59+08:00') : 0) ||
    toMs(order && order.createdAt)
  );
}

/** Why this order can't take a report now ('' when it can). */
function cannotReport(order, nowMs) {
  if (!order || order.status !== 'Delivered')
    return 'You can report a problem once the order is delivered.';
  const at = deliveredMs(order);
  if (at && nowMs - at > REPORT_DAYS * DAY)
    return `Problems can be reported up to ${REPORT_DAYS} days after delivery. Please call or WhatsApp us.`;
  return '';
}

/** The order's lines, one per product and unit. */
const lineKey = (sku, unit) => `${str(sku)}@${str(unit).toUpperCase() === 'CTN' ? 'CTN' : 'PCS'}`;

/**
 * Checks a report against the order and the reports already made on it (not
 * turned down): at most what was ordered, less what was already reported.
 * @param {object} order shop order
 * @param {object} req {lines [{sku, unit, qty, reason}], resolution, note, photos}
 * @param {object[]} earlier the order's earlier reports
 * @return {{error?: string, lines?: object[], value?: number}}
 */
function check(order, req, earlier = []) {
  req = req || {};
  if (!RESOLUTIONS[req.resolution]) return {error: 'Choose a credit or replacements.'};
  if (str(req.note).length > MAX_NOTE)
    return {error: `Keep the note under ${MAX_NOTE} characters.`};
  if (Array.isArray(req.photos) && req.photos.length > MAX_PHOTOS)
    return {error: `Add at most ${MAX_PHOTOS} photos.`};
  const items = Array.isArray(order.items) ? order.items : [];
  const used = {};
  earlier
    .filter((p) => p && p.status !== 'rejected')
    .forEach((p) =>
      (p.lines || []).forEach((l) => {
        const k = lineKey(l.sku, l.unit);
        used[k] = num(used[k]) + num(l.qty);
      }),
    );
  const want = (Array.isArray(req.lines) ? req.lines : []).filter((l) => num(l && l.qty) > 0);
  if (!want.length) return {error: 'Choose at least one item and how many.'};
  if (want.length > 60) return {error: 'Too many items.'};
  const seen = new Set();
  const lines = [];
  for (const l of want) {
    const k = lineKey(l.sku, l.unit);
    if (seen.has(k)) return {error: 'Each item once, please.'};
    seen.add(k);
    const it = items.find((i) => lineKey(i.sku, i.byCarton ? 'CTN' : 'PCS') === k);
    if (!it) return {error: 'That item is not on this order.'};
    if (!REASONS[l.reason]) return {error: `${it.name || it.sku}: choose what is wrong.`};
    const qty = num(l.qty);
    if (!Number.isInteger(qty)) return {error: `${it.name || it.sku}: whole numbers only.`};
    const left = num(it.qty) - num(used[k]);
    if (qty > left)
      return {
        error:
          left > 0
            ? `${it.name || it.sku}: at most ${left} can still be reported.`
            : `${it.name || it.sku} was already reported.`,
      };
    const ctn = it.byCarton === true;
    lines.push({
      sku: str(it.sku),
      name: str(it.name).slice(0, 200),
      unit: ctn ? 'CTN' : str(it.unit || 'PCS').slice(0, 30),
      byCarton: ctn,
      qty,
      // What the ERP counts: pieces.
      pieces: ctn ? qty * Math.max(1, num(it.ctnSize) || 1) : qty,
      price: r2(it.price),
      reason: l.reason,
    });
  }
  return {lines, value: r2(lines.reduce((s, l) => s + l.qty * l.price, 0))};
}

/** The stored report (status new). */
function problemDoc({order, orderId, lines, value, resolution, note, photos}) {
  const c = order.customer || {};
  return {
    orderId: str(orderId),
    orderRef: str(order.ref).slice(0, 20),
    erpOrderId: str(order.erpOrderId).slice(0, 40),
    customer: {name: str(c.name).slice(0, 120), phone: str(c.phone).slice(0, 30)},
    customerUid: str(order.customerUid),
    lines,
    value,
    resolution,
    note: str(note).slice(0, MAX_NOTE),
    photos: (photos || []).slice(0, MAX_PHOTOS),
    status: 'new',
  };
}

/** A photo the customer uploaded for a report: problems/<random>.<jpg|png|webp>. */
const photoPathOk = (p) => /^problems\/[A-Za-z0-9_-]{10,60}\.(jpg|jpeg|png|webp)$/.test(str(p));

/** What the tracking page shows of a report. */
function customerView(id, p) {
  return {
    id: str(id),
    status: STATUS[p.status] ? p.status : 'new',
    statusLabel: STATUS[p.status] || STATUS.new,
    resolution: p.resolution === 'replace' ? 'replace' : 'refund',
    lines: (p.lines || []).map((l) => ({
      name: str(l.name),
      qty: num(l.qty),
      unit: str(l.unit),
      reason: REASONS[l.reason] || '',
    })),
    note: str(p.decisionNote),
    creditNoteNo: str(p.creditNoteNo),
    creditAmount: p.creditAmount != null ? r2(p.creditAmount) : null,
    replacementOrderNo: str(p.replacementOrderNo),
    at: (() => {
      const ms = toMs(p.createdAt);
      return ms ? new Date(ms).toISOString() : '';
    })(),
  };
}

/** The push a decision sends the customer, or null. */
function decisionPush(ref, before, after) {
  if (!after || before.status === after.status) return null;
  const tag = `problem-${str(ref)}`;
  if (after.status === 'done')
    return {
      title: 'Your problem report is sorted',
      body:
        after.resolution === 'replace'
          ? `Replacements for ${ref} are on the way${after.replacementOrderNo ? ` (${after.replacementOrderNo})` : ''}.`
          : `We credited ${after.creditAmount != null ? r2(after.creditAmount).toFixed(2) : 'your account'} for ${ref}${after.creditNoteNo ? ` (${after.creditNoteNo})` : ''}.`,
      tag,
    };
  if (after.status === 'rejected')
    return {
      title: 'About your problem report',
      body: `${ref}: ${str(after.decisionNote) || 'We could not accept it.'} Reply on WhatsApp if you have questions.`,
      tag,
    };
  if (after.status === 'accepted')
    return {
      title: 'Problem report accepted',
      body: `${ref}: we accepted your report and are sorting it.`,
      tag,
    };
  return null;
}

module.exports = {
  REASONS,
  RESOLUTIONS,
  STATUS,
  REPORT_DAYS,
  MAX_PHOTOS,
  MAX_NOTE,
  cannotReport,
  check,
  problemDoc,
  photoPathOk,
  customerView,
  decisionPush,
  lineKey,
};
