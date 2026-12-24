const {setGlobalOptions} = require('firebase-functions/v2');
// Every function is its own Cloud Run service. With a whole CPU each, a
// deploy (new copies start beside the old ones) went over the project's CPU
// quota for the region ("Quota exceeded for total allowable CPU per project
// per region") and functions were left half made. The 1st gen share of a CPU
// for their memory (1/6 at 256 MB, one request at a time) is plenty for the
// shop, and at most 10 copies of each keeps the total bounded.
setGlobalOptions({region: 'asia-southeast1', cpu: 'gcf_gen1', maxInstances: 10});
const {onCall, onRequest, HttpsError} = require('firebase-functions/v2/https');
const {onSchedule} = require('firebase-functions/v2/scheduler');
const {
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentWritten,
} = require('firebase-functions/v2/firestore');
const admin = require('firebase-admin');
const {FieldValue, Timestamp} = require('firebase-admin/firestore');
const crypto = require('crypto');
const pricing = require('./pricing.js');
const shopOffers = require('./offers.js');
const {LOC} = require('./countries.js'); // exact copy of src/lib/countries.js
const localPay = require('./local-pay.js');
const QR_NAME = localPay.qrName(LOC.code);
admin.initializeApp();
const opt = {region: 'asia-southeast1'};
const staffRoles = require('./staff-roles.js');
// The Terms & Conditions and Privacy Notice in force (src/app/terms/page.tsx, TERMS_VERSION).
const TERMS_VERSION = '2026-11-23';
const db = admin.firestore();

async function guard(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in first.');
  const s = await db.doc(`users/${req.auth.uid}`).get();
  if (!s.exists || s.data().role !== 'admin' || !s.data().active)
    throw new HttpsError('permission-denied', 'Admins only.');
}
exports.createStaff = onCall(opt, async (req) => {
  await guard(req);
  const {name, email, phone = '', role, staffRole = staffRoles.DEFAULT_STAFF_ROLE} = req.data || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100)
    throw new HttpsError('invalid-argument', 'Name must be 1–100 characters.');
  if (
    typeof email !== 'string' ||
    email.trim().length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  )
    throw new HttpsError('invalid-argument', 'A valid email address is required.');
  if (typeof phone !== 'string' || phone.length > 30)
    throw new HttpsError('invalid-argument', 'Phone must be a text value up to 30 characters.');
  if (!['staff', 'admin'].includes(role))
    throw new HttpsError('invalid-argument', 'A valid staff role is required.');
  if (role === 'staff' && !Object.keys(staffRoles.STAFF_ROLES).includes(staffRole))
    throw new HttpsError('invalid-argument', 'Choose a job role for this staff member.');
  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();
  const cleanPhone = phone.trim();
  let u;
  try {
    u = await admin.auth().createUser({
      email: cleanEmail,
      displayName: cleanName,
      password: crypto.randomBytes(32).toString('base64url'),
    });
    await db.doc(`users/${u.uid}`).create({
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      role,
      ...(role === 'staff' ? {staffRole} : {}),
      active: true,
      createdAt: FieldValue.serverTimestamp(),
    });
    const link = await admin.auth().generatePasswordResetLink(cleanEmail);
    return {uid: u.uid, link};
  } catch (e) {
    if (u) {
      try {
        await db.doc(`users/${u.uid}`).delete();
      } catch (cleanupError) {
        console.error('Failed to clean up staff profile after creation failure.', cleanupError);
      }
      try {
        await admin.auth().deleteUser(u.uid);
      } catch (cleanupError) {
        console.error('Failed to clean up Auth account after creation failure.', cleanupError);
      }
    }
    if (e instanceof HttpsError) throw e;
    if (e.code === 'auth/email-already-exists')
      throw new HttpsError('already-exists', 'An account with this email already exists.');
    console.error('Staff account creation failed.', e);
    throw new HttpsError('internal', 'Could not create the staff account. Please retry.');
  }
});
// An admin sets a staff member's job role (what they see and may do in the
// shop's admin; functions/staff-roles.js).
exports.setStaffRole = onCall(opt, async (req) => {
  await guard(req);
  const {uid, staffRole} = req.data || {};
  if (typeof uid !== 'string' || !uid.trim() || uid.length > 128)
    throw new HttpsError('invalid-argument', 'A valid staff user ID is required.');
  if (!Object.keys(staffRoles.STAFF_ROLES).includes(staffRole))
    throw new HttpsError('invalid-argument', 'Choose a job role.');
  const ref = db.doc(`users/${uid.trim()}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().role !== 'staff')
    throw new HttpsError('not-found', 'Staff account not found (admins have every role).');
  await ref.update({staffRole});
  return {ok: true};
});

exports.setStaffActive = onCall(opt, async (req) => {
  await guard(req);
  const {uid, active} = req.data || {};
  if (typeof uid !== 'string' || !uid.trim() || uid.length > 128)
    throw new HttpsError('invalid-argument', 'A valid staff user ID is required.');
  if (typeof active !== 'boolean')
    throw new HttpsError('invalid-argument', 'Active status must be true or false.');
  const targetUid = uid.trim();
  if (targetUid === req.auth.uid)
    throw new HttpsError('failed-precondition', 'You cannot change your own account status.');
  const userRef = db.doc(`users/${targetUid}`);
  // Every staff-status change writes this coordination document. Firestore transaction
  // retries serialize concurrent admin deactivations before the active-admin count is trusted.
  const adminAccessLockRef = db.doc('settings/adminAccessLock');
  let previousActive;
  await db.runTransaction(async (tx) => {
    const target = await tx.get(userRef);
    if (!target.exists || !['staff', 'admin', 'catalogue'].includes(target.data().role))
      throw new HttpsError('not-found', 'Staff account not found.');
    previousActive = target.data().active === true;
    if (!active && target.data().role === 'admin' && previousActive) {
      const admins = await tx.get(
        db.collection('users').where('role', '==', 'admin').where('active', '==', true),
      );
      if (admins.size <= 1)
        throw new HttpsError(
          'failed-precondition',
          'The last active admin cannot be deactivated. Add or activate another admin first.',
        );
    }
    tx.set(adminAccessLockRef, {updatedAt: FieldValue.serverTimestamp()}, {merge: true});
    tx.update(userRef, {active});
  });
  let authUser;
  try {
    authUser = await admin.auth().getUser(targetUid);
  } catch (e) {
    // Restore the profile state if Auth lookup fails after the Firestore transaction.
    try {
      await userRef.update({active: previousActive});
    } catch (rollbackError) {
      console.error('Failed to restore staff profile after Auth lookup failure.', rollbackError);
    }
    if (e.code === 'auth/user-not-found')
      throw new HttpsError('not-found', 'Staff authentication account not found.');
    throw e;
  }
  const previousDisabled = authUser.disabled === true;
  try {
    await admin.auth().updateUser(targetUid, {disabled: !active});
  } catch (e) {
    try {
      await userRef.update({active: previousActive});
    } catch (rollbackError) {
      console.error(
        'Failed to restore staff profile after Auth status update failure.',
        rollbackError,
      );
    }
    throw new HttpsError(
      'internal',
      'Could not update staff status. Please retry or verify the account status.',
    );
  }
  return {ok: true};
});
exports.resetStaffPassword = onCall(opt, async (req) => {
  await guard(req);
  const data = req.data || {};
  if (typeof data.uid !== 'string' || !data.uid.trim() || data.uid.trim().length > 128)
    throw new HttpsError('invalid-argument', 'A valid staff user ID is required.');
  const uid = data.uid.trim();
  const profile = await db.doc(`users/${uid}`).get();
  if (!profile.exists || !['staff', 'admin'].includes(profile.data().role))
    throw new HttpsError('not-found', 'Staff account not found.');
  let user;
  try {
    user = await admin.auth().getUser(uid);
  } catch (e) {
    if (e.code === 'auth/user-not-found')
      throw new HttpsError('not-found', 'Staff authentication account not found.');
    throw e;
  }
  if (!user.email)
    throw new HttpsError(
      'failed-precondition',
      'This staff account has no email address for password recovery.',
    );
  try {
    return {link: await admin.auth().generatePasswordResetLink(user.email)};
  } catch (e) {
    console.error('Staff password reset link generation failed.', e);
    throw new HttpsError('internal', 'Could not generate a password reset link.');
  }
});
// Guest checkout limits: GUEST_ORDERS_PER_HOUR per phone number and
// GUEST_ORDERS_PER_IP per connection (hashed; the address is not kept).
const GUEST_ORDERS_PER_HOUR = 3,
  GUEST_ORDERS_PER_IP = 6;
async function guestCheckoutLimit(phone, raw) {
  const now = Date.now(),
    hour = 3600e3;
  const digits =
    String(phone || '')
      .replace(/\D/g, '')
      .replace(/^0/, LOC.dial) || 'none';
  const ip =
    String((raw && ((raw.headers && raw.headers['x-forwarded-for']) || raw.ip)) || '')
      .split(',')[0]
      .trim() || 'unknown';
  const keys = [['phone_' + digits.slice(0, 20), GUEST_ORDERS_PER_HOUR]];
  // Requests always come from the internet; loopback is only the local test emulator.
  if (!['unknown', '127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip))
    keys.push([
      'ip_' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32),
      GUEST_ORDERS_PER_IP,
    ]);
  await db.runTransaction(async (tx) => {
    const refs = keys.map(([k]) => db.doc(`checkoutLimits/${k}`));
    const snaps = await Promise.all(refs.map((r) => tx.get(r)));
    const recent = snaps.map((s) =>
      (s.exists && Array.isArray(s.data().at) ? s.data().at : []).filter((t) => now - t < hour),
    );
    keys.forEach(([, max], i) => {
      if (recent[i].length >= max)
        throw new HttpsError(
          'resource-exhausted',
          'Too many orders from this phone or connection in the last hour. Please try again later, log in, or call the shop.',
        );
    });
    refs.forEach((r, i) =>
      tx.set(r, {at: [...recent[i], now], updatedAt: FieldValue.serverTimestamp()}),
    );
  });
}

// All customer order prices are recalculated here. The browser submits only product IDs and quantities.
// Enforcement is explicitly opt-in until the production web app is attested and verified.
const checkoutAppCheckEnforced = process.env.ENFORCE_CHECKOUT_APP_CHECK === 'true';
exports.createOrder = onCall({...opt, enforceAppCheck: checkoutAppCheckEnforced}, async (req) => {
  const data = req.data || {};
  const requestId = data.requestId;
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(requestId))
    throw new HttpsError('invalid-argument', 'A valid checkout request ID is required.');
  const customer = data.customer || {};
  const method = data.method;
  const delivery = data.delivery || {};
  // Quantities by SKU: items are bought by the piece (the product's unit),
  // cartons by the carton. Older clients send items only.
  const requested = data.items == null ? {} : data.items;
  const requestedCtn = data.cartons == null ? {} : data.cartons;
  if (!['STANDARD DELIVERY', 'URGENT DELIVERY', 'SELF PICKUP'].includes(method))
    throw new HttpsError('invalid-argument', 'Invalid delivery method.');
  if (
    typeof customer.name !== 'string' ||
    !customer.name.trim() ||
    customer.name.trim().length > 120 ||
    typeof customer.phone !== 'string' ||
    !customer.phone.trim() ||
    customer.phone.trim().length > 40 ||
    typeof (customer.company || '') !== 'string' ||
    (customer.company || '').length > 160
  )
    throw new HttpsError('invalid-argument', 'Valid customer name and phone are required.');
  if (
    !requested ||
    typeof requested !== 'object' ||
    Array.isArray(requested) ||
    !requestedCtn ||
    typeof requestedCtn !== 'object' ||
    Array.isArray(requestedCtn) ||
    Object.keys(requested).length + Object.keys(requestedCtn).length < 1 ||
    Object.keys(requested).length + Object.keys(requestedCtn).length > 100
  )
    throw new HttpsError('invalid-argument', 'Choose between 1 and 100 products.');
  for (const key of [
    'address',
    'city',
    'state',
    'postcode',
    'date',
    'time',
    'collector',
    'collectorPhone',
    'vehicle',
    'instructions',
    'notes',
    'reason',
    'slot',
  ]) {
    if (
      delivery[key] !== undefined &&
      (typeof delivery[key] !== 'string' || delivery[key].length > 500)
    )
      throw new HttpsError('invalid-argument', 'Invalid delivery details.');
  }
  if (method === 'SELF PICKUP' && (!delivery.date || !delivery.time || !delivery.collector))
    throw new HttpsError('invalid-argument', 'Pickup date, time and collector are required.');
  if (
    method !== 'SELF PICKUP' &&
    (!delivery.address || !delivery.city || !delivery.state || !delivery.postcode)
  )
    throw new HttpsError('invalid-argument', 'Delivery address details are required.');
  if (delivery.slot !== undefined && !/^\d{4}-\d{4}$/.test(delivery.slot))
    throw new HttpsError('invalid-argument', 'Invalid delivery time.');
  if (method === 'STANDARD DELIVERY' && !delivery.date)
    throw new HttpsError('invalid-argument', 'Delivery date is required.');
  if (method === 'URGENT DELIVERY' && (!delivery.date || !delivery.time || !delivery.reason))
    throw new HttpsError('invalid-argument', 'Urgent date, time and reason are required.');

  // Validate request shape and resolve idempotency before checking live stock/prices.
  // A legitimate retry must still return the original order after stock or catalog changes.
  const requestedLines = [];
  for (const [byUnit, unit] of [
    [requested, pricing.PCS],
    [requestedCtn, pricing.CTN],
  ]) {
    const normalizedSkus = new Set();
    for (const [sku, qty] of Object.entries(byUnit)) {
      if (typeof sku !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(sku))
        throw new HttpsError('invalid-argument', 'Invalid product SKU.');
      const normalized = sku.toUpperCase();
      if (normalizedSkus.has(normalized))
        throw new HttpsError('invalid-argument', 'Duplicate product SKU keys are not allowed.');
      normalizedSkus.add(normalized);
      if (typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty < 1 || qty > 100000)
        throw new HttpsError('invalid-argument', `Invalid quantity for ${sku}.`);
      requestedLines.push({sku: normalized, unit, qty});
    }
  }
  // What to do when an item is out of stock: {SKU: similar | call | refund}.
  const subs = deliveryRules.cleanSubstitutions(
    data.substitutions,
    requestedLines.map((l) => l.sku),
  );
  if (!subs) throw new HttpsError('invalid-argument', 'Invalid out-of-stock choices.');
  const cleanDelivery = {};
  for (const key of [
    'name',
    'phone',
    'company',
    'address',
    'city',
    'state',
    'postcode',
    'date',
    'time',
    'collector',
    'collectorPhone',
    'vehicle',
    'instructions',
    'notes',
    'reason',
    'slot',
  ])
    if (typeof delivery[key] === 'string') cleanDelivery[key] = delivery[key].trim().slice(0, 500);
  const normalizedCustomer = {
    name: customer.name.trim(),
    phone: customer.phone.trim(),
    company: (customer.company || '').trim(),
  };
  const requestScope = req.auth ? req.auth.uid : 'guest';
  const requestKey = crypto
    .createHash('sha256')
    .update(requestScope + '\\0' + requestId)
    .digest('hex');
  // How the customer pays: cash on delivery / pickup, or DuitNow QR (with the
  // reference from their banking app and, if they added one, the receipt photo).
  const pay = data.payment && typeof data.payment === 'object' ? data.payment : {};
  const payment = {method: pay.method === 'qr' ? 'qr' : pay.method === 'online' ? 'online' : 'cod'};
  // Online banking (Billplz): only when Admin → Settings → Online payment is set up.
  let billCfg = null;
  if (payment.method === 'online') {
    if (!localPay.onlineBanking(LOC.code))
      throw new HttpsError(
        'failed-precondition',
        'Online banking is not offered here. Choose another way to pay.',
      );
    const snap = await db.doc('private/billplz').get();
    billCfg = snap.exists ? snap.data() : null;
    if (!billplz.ready(billCfg))
      throw new HttpsError(
        'failed-precondition',
        `Online payment is not available right now. Choose cash on delivery or ${QR_NAME}.`,
      );
    payment.status = 'awaiting';
  }
  if (payment.method === 'qr') {
    const ref = typeof pay.ref === 'string' ? pay.ref.trim().slice(0, 60) : '';
    if (ref.length < 4)
      throw new HttpsError(
        'invalid-argument',
        'Enter the payment reference from your banking app (at least 4 characters).',
      );
    payment.ref = ref;
    payment.status = 'to check';
    if (
      typeof pay.receiptPath === 'string' &&
      /^receipts\/[A-Za-z0-9_-]{10,60}\.(jpg|jpeg|png|webp)$/.test(pay.receiptPath)
    )
      payment.receiptPath = pay.receiptPath;
  }
  // Pay with account credit (customerCredit, functions/store-credit.js): taken
  // off in the transaction, for business customers with an ERP account.
  const useCredit = data.useCredit === true;
  // Spend loyalty points (functions/loyalty.js): worked out in the transaction.
  const usePoints = data.usePoints === true;
  // A buyer's order over their limit: the owner's approval (functions/buyers.js).
  const approvalId = /^[A-Za-z0-9]{10,40}$/.test(String(data.approvalId || ''))
    ? String(data.approvalId)
    : '';
  // A voucher code (Admin → Vouchers), checked and applied in the transaction.
  const voucherCode = vouchers.cleanCode(data.voucher);
  if (data.voucher && !voucherCode)
    throw new HttpsError('invalid-argument', 'This voucher code is not valid.');
  const fingerprint = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        ...(voucherCode ? {voucher: voucherCode} : {}),
        ...(useCredit ? {credit: true} : {}),
        ...(usePoints ? {points: true} : {}),
        ...(approvalId ? {approval: approvalId} : {}),
        customer: normalizedCustomer,
        method,
        delivery: cleanDelivery,
        items: Object.entries(requested)
          .map(([sku, qty]) => ({sku: sku.toUpperCase(), qty}))
          .sort((a, b) => a.sku.localeCompare(b.sku)),
        // Only when cartons are ordered, so earlier fingerprints stay the same.
        ...(Object.keys(requestedCtn).length
          ? {
              cartons: Object.entries(requestedCtn)
                .map(([sku, qty]) => ({sku: sku.toUpperCase(), qty}))
                .sort((a, b) => a.sku.localeCompare(b.sku)),
            }
          : {}),
        // Only when chosen, so earlier fingerprints stay the same.
        ...(Object.keys(subs).length
          ? {subs: Object.entries(subs).sort((a, b) => a[0].localeCompare(b[0]))}
          : {}),
      }),
    )
    .digest('hex');
  const requestRef = db.doc(`checkoutRequests/${requestKey}`);
  const priorRequest = await requestRef.get();
  if (priorRequest.exists) {
    const saved = priorRequest.data();
    if (saved.fingerprint !== fingerprint)
      throw new HttpsError(
        'failed-precondition',
        'This checkout request ID was already used with different order details. Start a new checkout attempt.',
      );
    const priorOrder = await db.doc(`orders/${saved.orderId}`).get();
    if (!priorOrder.exists)
      throw new HttpsError(
        'failed-precondition',
        'The original order record is unavailable. Contact support before retrying.',
      );
    const existing = priorOrder.data();
    return {
      orderId: saved.orderId,
      lines: existing.items,
      total: existing.total,
      currency: existing.currency || LOC.symbol,
      message: existing.message,
    };
  }

  // Guests (not logged in) are limited, so a script cannot fill the shop and
  // the ERP with fake orders that hold stock: per phone number and per
  // connection, a few orders an hour. Retries of one order are not counted
  // (they returned above).
  if (!req.auth) await guestCheckoutLimit(normalizedCustomer.phone, req.rawRequest);

  let role = 'customer';
  // Registered (logged-in) customers pay the member price when it is lower,
  // and wholesale customers (set by the ERP from their outlet's category)
  // the wholesale price when lower still. See pricing.js.
  let memberUid = null;
  let tier = 'visitor';
  // The customer's ERP outlet: its own price list (customerPrices) when it has one.
  let outletId = '';
  // A buyer of a business account (functions/buyers.js): its limit and owner.
  let buyer = null;
  if (req.auth) {
    const userSnap = await db.doc(`users/${req.auth.uid}`).get();
    const u = userSnap.exists ? userSnap.data() : null;
    if (u && u.active === true && ['staff', 'admin', 'catalogue'].includes(u.role)) {
      role = u.role;
      tier = 'staff';
    } else if (u && u.active === true && u.role === 'customer') {
      // Accounts made from ERP outlets are charged to the outlet: nothing can
      // be ordered until the customer has set their own password with a
      // WhatsApp login code (verifyLoginCode).
      if (u.mustChangePassword === true)
        throw new HttpsError(
          'failed-precondition',
          'Set your own password first: open Log in → “First time or forgot password”.',
        );
      memberUid = req.auth.uid;
      // A business that signed up on the shop pays visitor prices until staff
      // approve it (the ERP then links the account to its new outlet).
      tier =
        u.signupPending === true ? 'visitor' : u.priceTier === 'wholesale' ? 'wholesale' : 'member';
      if (tier !== 'visitor') outletId = String(u.erpOutletId || '');
      if (u.buyerOf)
        buyer = {
          uid: req.auth.uid,
          buyerOf: String(u.buyerOf),
          orderLimit: u.orderLimit == null ? null : Number(u.orderLimit),
          name: String(u.name || '').slice(0, 80),
          phone: String(u.phone || ''),
          businessName: String(u.businessName || '').slice(0, 120),
        };
    }
  }
  const lines = [];
  const piecesBySku = new Map();
  for (const {sku, unit, qty} of requestedLines) {
    const productSnap = await db.doc(`products/${sku}`).get();
    if (!productSnap.exists)
      throw new HttpsError('failed-precondition', `Product ${sku} is unavailable.`);
    const p = productSnap.data();
    if ((role === 'customer' || role === 'catalogue') && p.status !== 'active')
      throw new HttpsError('failed-precondition', `Product ${sku} is unavailable.`);
    const byCarton = unit === pricing.CTN;
    if (byCarton && !pricing.sellsCartons(p))
      throw new HttpsError('failed-precondition', `${p.name || sku} is not sold by the carton.`);
    if (!byCarton && !pricing.sellsPieces(p))
      throw new HttpsError('failed-precondition', `${p.name || sku} is sold by the carton only.`);
    // Stock is counted in pieces, across the piece and carton lines of a product.
    const pieces = pricing.piecesFor(p, unit, qty);
    const combinedPieces = (piecesBySku.get(sku) || 0) + pieces;
    if (!Number.isSafeInteger(combinedPieces) || combinedPieces > 100000)
      throw new HttpsError('invalid-argument', `Invalid quantity for ${sku}.`);
    piecesBySku.set(sku, combinedPieces);
    const stock = Number(p.stock);
    if (!Number.isFinite(stock) || stock < combinedPieces)
      throw new HttpsError('failed-precondition', `Insufficient stock for ${p.name || sku}.`);
    const lists = await priceLists((ref) => ref.get(), sku, tier, outletId);
    const unitPrice = pricing.unitPrice({product: p, unit, qty, tier, ...lists});
    if (!Number.isFinite(unitPrice) || unitPrice < 0)
      throw new HttpsError('failed-precondition', `Price is not configured for ${p.name || sku}.`);
    lines.push({
      sku: productSnap.id,
      name: String(p.name || sku).slice(0, 200),
      unit: byCarton ? pricing.CTN : String(p.unit || 'PCS').slice(0, 30),
      qty,
      price: unitPrice,
      // Carton lines: what one carton holds and the pieces the line takes.
      ...(byCarton ? {byCarton: true, ctnSize: pricing.cartonSize(p), pieces} : {}),
    });
  }
  for (const line of lines) if (subs[line.sku]) line.substitute = subs[line.sku];
  // Each product's minimum order (Admin → Products), in pieces; cartons count
  // as the pieces they hold. Staff and the Sales App catalogue are not limited.
  if (role === 'customer' || role === 'catalogue') {
    for (const [sku, pieces] of piecesBySku) {
      const p = (await db.doc(`products/${sku}`).get()).data() || {};
      const min = Math.floor(Number(p.minQty) || 0);
      if (min > 1 && pieces < min)
        throw new HttpsError(
          'failed-precondition',
          `The minimum order for ${p.name || sku} is ${min} ${String(p.unit || 'PCS')}.`,
        );
    }
  }
  const total = lines.reduce((sum, line) => sum + line.qty * line.price, 0);
  if (!Number.isFinite(total) || total > 10000000)
    throw new HttpsError('failed-precondition', 'Order total is outside the allowed range.');
  const currencySnap = await db.doc('settings/main').get();
  const currency =
    currencySnap.exists && typeof currencySnap.data().currency === 'string'
      ? currencySnap.data().currency
      : LOC.symbol;
  // Delivery rules (Admin → Settings): minimum order, delivery days, cut-off.
  {
    const now = new Date();
    const problem = deliveryRules.checkOrder(
      deliveryRules.deliveryConfig(currencySnap.exists ? currencySnap.data() : {}),
      {
        method,
        total,
        date: cleanDelivery.date,
        today: LOC.dayStr(now),
        hour: Number(String(LOC.time(now)).slice(0, 2)),
        currency,
      },
    );
    if (problem) throw new HttpsError('failed-precondition', problem);
  }
  // Shop offers (ERP → Shop offers: mix and match, quantity steps), worked
  // out on the verified lines by the same rule the website shows.
  const offerSnap = await db.collection('offers').where('active', '==', true).get();
  const offerResult = shopOffers.apply(
    offerSnap.docs.map((d) => ({...d.data(), id: d.id})),
    lines.map((l) => ({
      sku: l.sku,
      unit: l.byCarton ? pricing.CTN : pricing.PCS,
      qty: l.qty,
      price: l.price,
      pieces: l.byCarton ? l.pieces : l.qty,
    })),
    {tier, date: LOC.dayStr(new Date()), currency},
  );
  const afterOffers = Math.round((total - offerResult.amount) * 100) / 100;
  // Delivery fee by postcode area, free above an amount; delivery time slots
  // (Admin → Settings → Delivery). Slot places are counted in the transaction.
  const shopSettings = currencySnap.exists ? currencySnap.data() : {};
  const fee = deliveryRules.deliveryFee(deliveryRules.feeConfig(shopSettings), {
    method,
    goods: afterOffers,
    postcode: cleanDelivery.postcode,
  });
  if (fee.error) throw new HttpsError('failed-precondition', fee.error);
  const slots = deliveryRules.slotList(shopSettings);
  const useSlot = method === 'STANDARD DELIVERY' && slots.length > 0;
  {
    const problem = deliveryRules.slotProblem(
      deliveryRules.slotsLeft(slots, {}),
      method,
      cleanDelivery.slot,
    );
    if (problem) throw new HttpsError('failed-precondition', problem);
    if (useSlot && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDelivery.date || ''))
      throw new HttpsError('invalid-argument', 'Delivery date is required.');
  }
  const slot = useSlot ? slots.find((x) => x.id === cleanDelivery.slot) : null;
  const orderDelivery = slot ? {...cleanDelivery, time: slot.label} : {...cleanDelivery};
  if (!useSlot) delete orderDelivery.slot;
  const withFee = (v) => Math.round((v + fee.fee) * 100) / 100;
  const message = [
    method === 'URGENT DELIVERY' ? 'URGENT ORDER' : 'NEW ORDER REQUEST',
    `Customer: ${customer.name.trim()}`,
    `Phone: ${customer.phone.trim()}`,
    customer.company ? `Company: ${customer.company.trim()}` : '',
    `Delivery: ${method}`,
    method === 'SELF PICKUP'
      ? `Collector: ${cleanDelivery.collector || ''}`
      : `Address: ${[cleanDelivery.address, cleanDelivery.city, cleanDelivery.state, cleanDelivery.postcode].filter(Boolean).join(', ')}`,
    `When: ${[orderDelivery.date, orderDelivery.time].filter(Boolean).join(' ')}`,
    payment.method === 'qr'
      ? `Payment: ${QR_NAME}, ref ${payment.ref}`
      : payment.method === 'online'
        ? 'Payment: online banking (Billplz), waiting for payment'
        : 'Payment: cash on delivery',
    'Items:',
    ...lines.map(
      (l) =>
        `${l.name} x ${l.qty} ${l.unit} @ ${currency}${l.price.toFixed(2)}` +
        (l.substitute ? ` [if out of stock: ${deliveryRules.SUBSTITUTE[l.substitute]}]` : ''),
    ),
    `Verified total: ${currency}${total.toFixed(2)}`,
    ...offerResult.applied.map(
      (o) => `Offer ${o.name} (${o.label}): -${currency}${o.amount.toFixed(2)}`,
    ),
    offerResult.amount > 0 ? `After offers: ${currency}${afterOffers.toFixed(2)}` : '',
    fee.base > 0
      ? fee.free
        ? 'Delivery: free'
        : `Delivery fee${fee.zone ? ` (${fee.zone})` : ''}: ${currency}${fee.fee.toFixed(2)}`
      : '',
    fee.fee > 0 && !voucherCode
      ? `Total to pay: ${currency}${withFee(afterOffers).toFixed(2)}`
      : '',
    cleanDelivery.instructions || cleanDelivery.notes || '',
  ]
    .filter(Boolean)
    .join('\n');
  const order = {
    customer: normalizedCustomer,
    method,
    delivery: orderDelivery,
    payment,
    ...(data.acceptTerms === true ? {termsAccepted: TERMS_VERSION} : {}),
    items: lines,
    total: withFee(afterOffers),
    ...(fee.base > 0
      ? {deliveryFee: {amount: fee.fee, ...(fee.zone ? {zone: fee.zone} : {}), free: fee.free}}
      : {}),
    ...(offerResult.amount > 0
      ? {subtotal: total, offers: {amount: offerResult.amount, applied: offerResult.applied}}
      : {}),
    currency,
    status: 'Pending',
    placedBy: memberUid ? 'member' : role,
    ...(memberUid ? {customerUid: memberUid} : {}),
    message,
    stockReserved: true,
    stockDeducted: false,
    // Stock is held 1 hour for the ERP to take the order; 3 hours when paying
    // online, as the ERP waits up to 2 hours for the payment.
    reservationExpiresAt: Timestamp.fromMillis(
      Date.now() + (payment.method === 'online' ? 3 : 1) * 60 * 60 * 1000,
    ),
    createdAt: FieldValue.serverTimestamp(),
  };
  // A stable request ID makes client retries safe. Scope keys to the authenticated user
  // (or the guest namespace) and bind each key to the validated request payload.
  const ref = db.collection('orders').doc();
  const voucherWho =
    memberUid ||
    'p' +
      String(normalizedCustomer.phone || '')
        .replace(/\D/g, '')
        .slice(-7);
  const firstOrder = voucherCode ? await isFirstOrder(memberUid, normalizedCustomer.phone) : true;
  // The order number the customer sees (WEB-…) and their phone's last
  // digits, so they can track it without logging in (trackOrder).
  order.ref = orderRef(ref.id);
  order.phoneTail = String(normalizedCustomer.phone || '')
    .replace(/\D/g, '')
    .slice(-7);
  const result = await db.runTransaction(async (tx) => {
    const prior = await tx.get(requestRef);
    if (prior.exists) {
      const saved = prior.data();
      if (saved.fingerprint !== fingerprint)
        throw new HttpsError(
          'failed-precondition',
          'This checkout request ID was already used with different order details. Start a new checkout attempt.',
        );
      const priorOrder = await tx.get(db.doc(`orders/${saved.orderId}`));
      if (!priorOrder.exists)
        throw new HttpsError(
          'failed-precondition',
          'The original order record is unavailable. Contact support before retrying.',
        );
      const existing = priorOrder.data();
      return {
        orderId: saved.orderId,
        lines: existing.items,
        total: existing.total,
        currency: existing.currency || currency,
        message: existing.message,
        ...(existing.payment && existing.payment.url && existing.payment.status !== 'paid'
          ? {paymentUrl: existing.payment.url}
          : {}),
        ...(existing.creditApplied > 0
          ? {creditApplied: existing.creditApplied, toPay: existing.toPay}
          : {}),
        ...(existing.points ? {points: existing.points} : {}),
      };
    }
    // Re-read every product inside the idempotency transaction, then reserve stock
    // before creating the order. Concurrent checkouts contend on the same product docs.
    const skus = [...new Set(lines.map((line) => line.sku))];
    const reservationRefs = skus.map((sku) => db.doc(`products/${sku}`));
    const reservationSnaps = await Promise.all(
      reservationRefs.map((productRef) => tx.get(productRef)),
    );
    // Price lists are also transaction reads: a concurrent catalog or price-list edit
    // causes Firestore to retry this transaction, then the price check below rejects stale quotes.
    const listsBySku = new Map(
      await Promise.all(
        skus.map(async (sku) => [sku, await priceLists((r) => tx.get(r), sku, tier, outletId)]),
      ),
    );
    const productBySku = new Map(skus.map((sku, i) => [sku, reservationSnaps[i]]));
    for (const line of lines) {
      const productSnap = productBySku.get(line.sku);
      if (!productSnap.exists)
        throw new HttpsError('failed-precondition', `Product ${line.sku} is unavailable.`);
      const current = productSnap.data();
      if ((role === 'customer' || role === 'catalogue') && current.status !== 'active')
        throw new HttpsError('failed-precondition', `Product ${line.sku} is unavailable.`);
      const unit = line.byCarton ? pricing.CTN : pricing.PCS;
      const currentPrice = pricing.unitPrice({
        product: current,
        unit,
        qty: line.qty,
        tier,
        ...listsBySku.get(line.sku),
      });
      if (
        !Number.isFinite(currentPrice) ||
        currentPrice < 0 ||
        currentPrice !== line.price ||
        (line.byCarton && pricing.piecesFor(current, unit, line.qty) !== line.pieces)
      )
        throw new HttpsError(
          'failed-precondition',
          'A product price changed during checkout. Refresh the product prices and try again.',
        );
    }
    const reservations = [];
    for (let i = 0; i < reservationSnaps.length; i++) {
      const productSnap = reservationSnaps[i],
        sku = skus[i];
      const current = productSnap.data(),
        stock = Number(current.stock);
      const pieces = lines
        .filter((line) => line.sku === sku)
        .reduce((sum, line) => sum + linePieces(line), 0);
      if (!Number.isSafeInteger(stock) || stock < 0 || stock < pieces)
        throw new HttpsError(
          'failed-precondition',
          `Insufficient stock for ${current.name || sku}.`,
        );
      reservations.push({
        ref: productSnap.ref,
        sku,
        from: stock,
        to: stock - pieces,
        qty: pieces,
      });
    }
    // The delivery slot: still a place on that day (read before any write).
    let slotRef = null;
    if (slot && slot.max) {
      slotRef = db.doc(`deliverySlots/${orderDelivery.date}`);
      const slotSnap = await tx.get(slotRef);
      const counts = (slotSnap.exists && slotSnap.data().counts) || {};
      const problem = deliveryRules.slotProblem(
        deliveryRules.slotsLeft([slot], counts),
        method,
        slot.id,
      );
      if (problem) throw new HttpsError('failed-precondition', problem);
    } else if (slot) slotRef = db.doc(`deliverySlots/${orderDelivery.date}`);
    // The voucher: read before any write, then counted with the order.
    let voucherWrite = null;
    if (voucherCode) {
      const vRef = db.doc(`vouchers/${voucherCode}`);
      const useRef = db.doc(`voucherUses/${voucherCode}_${voucherWho}`);
      const [vSnap, useSnap] = await Promise.all([tx.get(vRef), tx.get(useRef)]);
      const d = vouchers.voucherDiscount(vSnap.exists ? vSnap.data() : null, {
        subtotal: afterOffers,
        now: Date.now(),
        firstOrder,
        usedBefore: useSnap.exists,
        currency,
      });
      if (d.error) throw new HttpsError('failed-precondition', d.error);
      order.subtotal = total;
      order.discount = {code: voucherCode, amount: d.amount, label: d.label};
      order.total = withFee(Math.round((afterOffers - d.amount) * 100) / 100);
      order.message += `\nVoucher ${voucherCode} (${d.label}): -${currency}${d.amount.toFixed(2)}\nTotal to pay: ${currency}${order.total.toFixed(2)}`;
      voucherWrite = {vRef, useRef};
    }
    // Loyalty points: all the customer can spend (up to the share of the
    // goods set in Admin), held for this order until it is delivered.
    let pointsRef = null;
    if (usePoints && memberUid) {
      const lcfg = loyalty.config(shopSettings);
      if (lcfg.enabled) {
        pointsRef = db.doc(`loyalty/${memberUid}`);
        const pSnap = await tx.get(pointsRef);
        const r = loyalty.redeem(
          lcfg,
          pSnap.exists ? pSnap.data() : null,
          Math.round((order.total - fee.fee) * 100) / 100,
        );
        if (r.points > 0) {
          order.points = {used: r.points, value: r.value};
          if (order.subtotal == null) order.subtotal = total;
          order.total = Math.round((order.total - r.value) * 100) / 100;
          order.message += `\n${loyalty.pointsLine(r.points, r.value, currency)}\nTotal to pay: ${currency}${order.total.toFixed(2)}`;
        } else pointsRef = null;
      }
    }
    // Account credit: what is in hand, less credit held for other orders not
    // yet in the ERP; it is held for this order until the ERP has it.
    let creditRef = null;
    // Buyers do not spend the business's credit (only the owner does).
    if (useCredit && memberUid && !buyer && /^[A-Za-z0-9_-]{1,100}$/.test(outletId)) {
      creditRef = db.doc(`customerCredit/${outletId}`);
      const creditSnap = await tx.get(creditRef);
      const c = storeCredit.applyCredit(creditSnap.exists ? creditSnap.data() : null, order.total);
      if (c.credit > 0) {
        order.creditApplied = c.credit;
        order.toPay = c.toPay;
        order.message += '\n' + storeCredit.creditLine(c.credit, c.toPay, currency);
        if (c.toPay === 0) order.payment = {...storeCredit.PAID_BY_CREDIT};
      } else creditRef = null;
    }
    // Cash on delivery only while the ERP account allows it (functions/pay-guard.js).
    if (memberUid && order.payment.method === 'cod' && /^[A-Za-z0-9_-]{1,100}$/.test(outletId)) {
      const accSnap = await tx.get(db.doc(`customerCredit/${outletId}`));
      const g = payGuard.codAllowed(
        accSnap.exists ? accSnap.data().account : null,
        order.creditApplied > 0 ? order.toPay : order.total,
        currency,
      );
      if (!g.ok) throw new HttpsError('failed-precondition', g.message);
    }
    // A buyer's order over their limit needs the owner's approval, used once.
    let approvalRef = null;
    if (buyer) {
      order.buyer = {uid: buyer.uid, name: buyer.name, phone: buyer.phone, ownerUid: buyer.buyerOf};
      order.message += `\nOrdered by: ${buyer.name || buyer.phone} (buyer)`;
      if (buyers.needsApproval(buyer, order.total)) {
        const over = `Orders over ${currency}${Number(buyer.orderLimit).toFixed(2)} need approval from ${
          buyer.businessName || 'the business owner'
        }. Use “Ask for approval” at checkout.`;
        if (!approvalId) throw new HttpsError('failed-precondition', over);
        approvalRef = db.doc(`orderApprovals/${approvalId}`);
        const aSnap = await tx.get(approvalRef);
        if (
          !buyers.approvalCovers(
            aSnap.exists ? aSnap.data() : null,
            buyer.uid,
            order.total,
            Date.now(),
          )
        )
          throw new HttpsError(
            'failed-precondition',
            `This order is more than was approved, or the approval has expired. ${over}`,
          );
        order.approvalId = approvalId;
      }
    }
    if (approvalRef)
      tx.update(approvalRef, {
        status: 'used',
        usedBy: ref.id,
        usedAt: FieldValue.serverTimestamp(),
      });
    if (creditRef)
      tx.set(
        creditRef,
        {pending: {[ref.id]: order.creditApplied}, updatedAt: FieldValue.serverTimestamp()},
        {merge: true},
      );
    if (pointsRef)
      tx.set(
        pointsRef,
        {held: {[ref.id]: order.points.used}, updatedAt: FieldValue.serverTimestamp()},
        {merge: true},
      );
    if (voucherWrite) {
      tx.update(voucherWrite.vRef, {
        uses: FieldValue.increment(1),
        lastUsedAt: FieldValue.serverTimestamp(),
      });
      tx.set(voucherWrite.useRef, {
        code: voucherCode,
        orderId: ref.id,
        at: FieldValue.serverTimestamp(),
      });
    }
    if (slotRef)
      tx.set(
        slotRef,
        {counts: {[slot.id]: FieldValue.increment(1)}, updatedAt: FieldValue.serverTimestamp()},
        {merge: true},
      );
    for (const reservation of reservations) {
      tx.update(reservation.ref, {stock: reservation.to});
      tx.set(db.collection('inventoryHistory').doc(), {
        sku: reservation.sku,
        from: reservation.from,
        to: reservation.to,
        reason: `order reservation ${ref.id}`,
        type: 'order_reservation',
        orderId: ref.id,
        quantity: reservation.qty,
        at: FieldValue.serverTimestamp(),
        changedBy: req.auth ? req.auth.uid : 'guest',
      });
    }
    tx.create(ref, order);
    tx.create(requestRef, {fingerprint, orderId: ref.id, createdAt: FieldValue.serverTimestamp()});
    return {
      orderId: ref.id,
      lines,
      total: order.total,
      currency,
      message: order.message,
      ...(order.discount ? {discount: order.discount, subtotal: order.subtotal} : {}),
      ...(order.offers ? {offers: order.offers, subtotal: order.subtotal} : {}),
      ...(order.deliveryFee ? {deliveryFee: order.deliveryFee} : {}),
      ...(order.creditApplied > 0 ? {creditApplied: order.creditApplied, toPay: order.toPay} : {}),
      ...(order.points ? {points: order.points} : {}),
    };
  });
  await pingErp();
  // "Buy again": what this customer orders, for the home page (best effort).
  if (memberUid) await rememberPurchase(memberUid, result.lines);
  await countSales(result.lines);
  // Online payment: the bill for this order, and where the customer pays it.
  // (Paid in full from account credit: nothing to pay online.)
  if (
    payment.method === 'online' &&
    !(result.creditApplied > 0 && result.toPay === 0) &&
    !result.paymentUrl &&
    result.orderId
  ) {
    const orderRef = db.doc(`orders/${result.orderId}`);
    try {
      const bill = await billplz.createBill(billCfg, {
        orderId: result.orderId,
        ref: orderRef_(result.orderId),
        amount: result.creditApplied > 0 ? result.toPay : result.total,
        name: normalizedCustomer.name,
        phone: normalizedCustomer.phone,
        siteUrl: String(billCfg.siteUrl || 'https://sairahtrading.my').replace(/\/$/, ''),
      });
      await orderRef.update({'payment.billId': bill.id, 'payment.url': bill.url});
      result.paymentUrl = bill.url;
    } catch (e) {
      console.error('[billplz] create bill', result.orderId, e.message);
      // The order stands; it is paid on delivery instead.
      await orderRef
        .update({payment: {method: 'cod', note: 'online payment could not start'}})
        .catch(() => {});
      result.paymentError =
        'Online payment could not open, so your order is set to cash on delivery. You can call us to pay another way.';
    }
  }
  return result;
});

/** Best sellers: pieces sold per product, productStats/{sku} (best effort). */
async function countSales(lines) {
  try {
    const batch = db.batch();
    for (const l of lines || []) {
      const pieces = l.byCarton ? Number(l.pieces) || 0 : Number(l.qty) || 0;
      if (pieces > 0)
        batch.set(
          db.doc(`productStats/${l.sku}`),
          {
            sold: FieldValue.increment(pieces),
            orders: FieldValue.increment(1),
            lastSoldAt: FieldValue.serverTimestamp(),
          },
          {merge: true},
        );
    }
    await batch.commit();
  } catch (e) {
    console.warn('[best sellers]', e.message);
  }
}

/** Adds an order's lines to buyAgain/{uid}: how often each item was bought and the last order. */
async function rememberPurchase(uid, lines) {
  // The cart became an order: no reminder about it (functions/repeat-orders.js).
  await db
    .doc(`carts/${uid}`)
    .set(
      {count: 0, remindAfter: FieldValue.delete(), orderedAt: FieldValue.serverTimestamp()},
      {merge: true},
    )
    .catch((e) => console.warn('[cart]', e.message));
  try {
    const items = {};
    for (const l of lines || []) {
      const key = `${l.sku}@${l.byCarton ? 'CTN' : 'PCS'}`;
      items[key.replace(/[.~*/[\]]/g, '_')] = {
        sku: l.sku,
        unit: l.byCarton ? 'CTN' : 'PCS',
        qty: Number(l.qty) || 1,
        n: FieldValue.increment(1),
        at: FieldValue.serverTimestamp(),
      };
    }
    await db.doc(`buyAgain/${uid}`).set(
      {
        items,
        last: (lines || []).map((l) => ({
          sku: l.sku,
          unit: l.byCarton ? 'CTN' : 'PCS',
          qty: Number(l.qty) || 1,
        })),
        updatedAt: FieldValue.serverTimestamp(),
      },
      {merge: true},
    );
  } catch (e) {
    console.warn('[buy again]', e.message);
  }
  // Reorder reminders (functions/reorder.js): this order, and when the next is due.
  try {
    const wRef = db.doc(`reorderWatch/${uid}`);
    const w = await wRef.get();
    const orders = reorder.addOrder(w.exists ? w.data().orders : [], Date.now());
    const gap = reorder.usualGap(orders);
    await wRef.set(
      {
        orders,
        gap: gap || null,
        dueAt: reorder.dueAt(orders, gap),
        last: (lines || []).slice(0, 80).map((l) => ({
          sku: l.sku,
          unit: l.byCarton ? 'CTN' : 'PCS',
          qty: Number(l.qty) || 1,
        })),
        updatedAt: FieldValue.serverTimestamp(),
      },
      {merge: true},
    );
  } catch (e) {
    console.warn('[reorder]', e.message);
  }
}

// Once a day at 10 am: businesses that are late for their usual order get one
// reminder (push, and WhatsApp through the ERP when switched on).
exports.reorderReminders = onSchedule(
  {
    schedule: 'every day 10:00',
    timeZone: LOC.timeZone,
    region: 'asia-southeast1',
    maxInstances: 1,
  },
  async () => {
    const sSnap = await db.doc('settings/main').get();
    const cfg = reorder.config(sSnap.exists ? sSnap.data() : {});
    if (!cfg.enabled) return;
    const now = Date.now();
    const due = await db.collection('reorderWatch').where('dueAt', '<=', now).limit(300).get();
    for (const d of due.docs) {
      const w = d.data();
      const last = (w.orders || [])[(w.orders || []).length - 1] || 0;
      try {
        // Long past due (more than three of their gaps): they stopped ordering; no reminder.
        const stale = now > last + Number(w.gap || 0) * 3 * reorder.DAY;
        const u = await db.doc(`users/${d.id}`).get();
        const ok =
          !stale &&
          w.off !== true &&
          w.remindedFor !== last &&
          u.exists &&
          u.data().role === 'customer' &&
          u.data().active === true;
        if (ok) {
          const path = reorder.reorderPath(w.last);
          const devices = await devicesOf(d.id);
          if (devices.length) await sendToDevices(devices, reorder.reorderPush(w.gap, path));
          if (cfg.whatsapp && u.data().phone)
            await db
              .doc(`reorderNudges/${d.id}_${last}`)
              .create({
                uid: d.id,
                phone: String(u.data().phone),
                name: String(u.data().name || ''),
                path,
                days: Math.round(Number(w.gap) || 0),
                status: 'new',
                createdAt: FieldValue.serverTimestamp(),
              })
              .catch((e) => {
                if (e.code !== 6) throw e;
              });
        }
        await d.ref.update({
          dueAt: null,
          ...(ok ? {remindedFor: last, remindedAt: FieldValue.serverTimestamp()} : {}),
        });
      } catch (e) {
        console.warn('[reorder reminder]', d.id, e.message);
      }
    }
  },
);

// My account → Reorder reminders: the customer turns them off or on.
exports.setReorderReminders = onCall(opt, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in first.');
  const on = req.data?.on === true;
  await db
    .doc(`reorderWatch/${req.auth.uid}`)
    .set({off: !on, updatedAt: FieldValue.serverTimestamp()}, {merge: true});
  return {on};
});

// The price lists a customer type may use for a SKU (see pricing.js).
// `get` is ref.get() outside a transaction and tx.get(ref) inside one.
// `outletId`: the customer's ERP outlet, whose own price list the ERP
// writes to customerPrices/{outlet}__{sku}.
async function priceLists(get, sku, tier, outletId = '') {
  const listed = outletId && (tier === 'member' || tier === 'wholesale');
  const [staff, member, wholesale, customer] = await Promise.all([
    tier === 'staff' ? get(db.doc(`staffPrices/${sku}`)) : null,
    tier === 'member' || tier === 'wholesale' ? get(db.doc(`memberPrices/${sku}`)) : null,
    tier === 'wholesale' ? get(db.doc(`wholesalePrices/${sku}`)) : null,
    listed ? get(db.doc(`customerPrices/${customerPriceId(outletId, sku)}`)) : null,
  ]);
  const data = (snap) => (snap && snap.exists ? snap.data() : null);
  const c = data(customer);
  return {
    staff: data(staff),
    member: data(member),
    wholesale: data(wholesale),
    // Only the doc made for this outlet counts.
    customer: c && String(c.outletId) === String(outletId) ? c : null,
  };
}
/** customerPrices doc id, the same as the ERP writes it. */
function customerPriceId(outletId, sku) {
  return `${String(outletId).replace(/[^A-Za-z0-9_-]/g, '_')}__${sku}`.slice(0, 1400);
}

/** Pieces an order line took from stock (carton lines record them). */
function linePieces(item) {
  return item && item.byCarton === true ? Number(item.pieces) : Number(item && item.qty);
}

// Tells the STSB ERP (project stfm-sales) a new order is waiting, so it is
// imported in seconds instead of on the ERP's 2-minute pull. Best effort:
// a failed or slow ping never fails the checkout (the pull still runs).
const ERP_ORDER_PING_URL =
  process.env.STSB_ORDER_PING_URL || 'https://stfm-sales.web.app/api/shop-order-ping';
async function pingErp() {
  if (!ERP_ORDER_PING_URL || process.env.FUNCTIONS_EMULATOR === 'true') return;
  try {
    await fetch(ERP_ORDER_PING_URL, {method: 'POST', signal: AbortSignal.timeout(3000)});
  } catch (e) {
    console.warn('[erp ping]', e.message);
  }
}

// Admin-only migration preview and execution for legacy private product pricing.
// Preview is read-only; execute only after an operator has backed up Firestore.
exports.migratePrivateProductFields = onCall(opt, async (req) => {
  await guard(req);
  const dryRun = req.data?.dryRun === true;
  const snap = await db.collection('products').get();
  let migrated = 0,
    staffPricesMigrated = 0,
    privateFieldsFound = 0,
    legacyStaffPricesFound = 0;
  let existingPrivateDocs = 0,
    existingStaffPriceDocs = 0;
  for (let start = 0; start < snap.docs.length; start += 150) {
    const docs = snap.docs.slice(start, start + 150);
    const staffRefs = docs.map((product) => db.doc(`staffPrices/${product.id}`));
    const privateRefs = docs.map((product) => db.doc(`productPrivate/${product.id}`));
    const [existingStaffPrices, existingPrivatePrices] = await Promise.all([
      db.getAll(...staffRefs),
      db.getAll(...privateRefs),
    ]);
    const batch = db.batch();
    let batchHasWrites = false;
    for (let i = 0; i < docs.length; i++) {
      const product = docs[i],
        p = product.data();
      const privateData = {};
      for (const key of ['purchasePrice', 'minPricePcs', 'minPriceCtn']) {
        if (Object.prototype.hasOwnProperty.call(p, key) && p[key] !== undefined)
          privateData[key] = p[key];
      }
      const remove = {};
      for (const key of Object.keys(privateData)) remove[key] = FieldValue.delete();
      if (Object.keys(privateData).length) {
        privateFieldsFound += Object.keys(privateData).length;
        if (!dryRun) {
          batch.set(privateRefs[i], privateData, {merge: true});
          batchHasWrites = true;
        }
      }
      if (existingPrivatePrices[i].exists) existingPrivateDocs++;
      if (Object.prototype.hasOwnProperty.call(p, 'staffPrice')) {
        const legacyPrice = Number(p.staffPrice);
        legacyStaffPricesFound++;
        if (!existingStaffPrices[i].exists && Number.isFinite(legacyPrice) && legacyPrice >= 0) {
          staffPricesMigrated++;
          if (!dryRun) {
            batch.set(staffRefs[i], {price: legacyPrice});
            batchHasWrites = true;
          }
        }
        remove.staffPrice = FieldValue.delete();
      }
      if (existingStaffPrices[i].exists) existingStaffPriceDocs++;
      if (Object.keys(remove).length) {
        migrated++;
        if (!dryRun) {
          batch.update(product.ref, remove);
          batchHasWrites = true;
        }
      }
    }
    if (!dryRun && batchHasWrites) await batch.commit();
  }
  return {
    dryRun,
    scanned: snap.size,
    migrated,
    staffPricesMigrated,
    privateFieldsFound,
    legacyStaffPricesFound,
    existingPrivateDocs,
    existingStaffPriceDocs,
    message: dryRun
      ? 'Read-only preview completed. No documents were changed.'
      : 'Private product pricing fields migrated and removed from public product documents.',
  };
});

// Admin-only stock adjustment. The stock mutation and audit record commit atomically.
exports.adjustStock = onCall(opt, async (req) => {
  await guard(req);
  const data = req.data || {};
  if (typeof data.sku !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(data.sku.trim()))
    throw new HttpsError('invalid-argument', 'A valid product SKU is required.');
  if (
    typeof data.delta !== 'number' ||
    !Number.isSafeInteger(data.delta) ||
    data.delta === 0 ||
    Math.abs(data.delta) > 100000
  )
    throw new HttpsError(
      'invalid-argument',
      'Stock change must be a non-zero whole number within 100000 units.',
    );
  if (typeof data.reason !== 'string' || !data.reason.trim() || data.reason.trim().length > 200)
    throw new HttpsError('invalid-argument', 'A reason of 1–200 characters is required.');
  const sku = data.sku.trim().toUpperCase();
  const productRef = db.doc(`products/${sku}`);
  let result;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(productRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Product not found.');
    // Linked to the ERP (stfm-sales): its stock is synced from there.
    if (snap.data().erpManaged === true)
      throw new HttpsError(
        'failed-precondition',
        "This product's stock comes from the ERP. Change it in the ERP.",
      );
    const current = Number(snap.data().stock);
    const next = current + data.delta;
    if (!Number.isSafeInteger(current) || current < 0 || !Number.isSafeInteger(next) || next < 0)
      throw new HttpsError(
        'failed-precondition',
        'This adjustment would create invalid or negative stock.',
      );
    tx.update(productRef, {stock: next});
    tx.set(db.collection('inventoryHistory').doc(), {
      sku,
      from: current,
      to: next,
      reason: `adjustment: ${data.reason.trim()}`,
      at: FieldValue.serverTimestamp(),
      changedBy: req.auth.uid,
    });
    result = {sku, from: current, to: next};
  });
  return result;
});

// Record a supplier delivery with a required reference and atomic stock/audit update.
exports.receiveStock = onCall(opt, async (req) => {
  await guard(req);
  const data = req.data || {};
  if (typeof data.sku !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(data.sku.trim()))
    throw new HttpsError('invalid-argument', 'A valid product SKU is required.');
  if (
    typeof data.quantity !== 'number' ||
    !Number.isSafeInteger(data.quantity) ||
    data.quantity < 1 ||
    data.quantity > 100000
  )
    throw new HttpsError(
      'invalid-argument',
      'Received quantity must be a whole number from 1 to 100000.',
    );
  if (
    typeof data.supplier !== 'string' ||
    !data.supplier.trim() ||
    data.supplier.trim().length > 120
  )
    throw new HttpsError('invalid-argument', 'Supplier name is required (up to 120 characters).');
  if (
    typeof data.reference !== 'string' ||
    !data.reference.trim() ||
    data.reference.trim().length > 80
  )
    throw new HttpsError(
      'invalid-argument',
      'Delivery note or invoice reference is required (up to 80 characters).',
    );
  const sku = data.sku.trim().toUpperCase();
  const supplier = data.supplier.trim(),
    reference = data.reference.trim();
  const productRef = db.doc(`products/${sku}`);
  let result;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(productRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Product not found.');
    // Linked to the ERP (stfm-sales): its stock is synced from there.
    if (snap.data().erpManaged === true)
      throw new HttpsError(
        'failed-precondition',
        "This product's stock comes from the ERP. Change it in the ERP.",
      );
    const current = Number(snap.data().stock),
      next = current + data.quantity;
    if (
      !Number.isSafeInteger(current) ||
      current < 0 ||
      !Number.isSafeInteger(next) ||
      next < 0 ||
      next > Number.MAX_SAFE_INTEGER
    )
      throw new HttpsError(
        'failed-precondition',
        'Received stock would create an invalid stock balance.',
      );
    tx.update(productRef, {stock: next});
    tx.set(db.collection('inventoryHistory').doc(), {
      sku,
      from: current,
      to: next,
      reason: `receipt: ${supplier} | reference: ${reference} | quantity: ${data.quantity}`,
      type: 'supplier_receipt',
      supplier,
      reference,
      quantity: data.quantity,
      at: FieldValue.serverTimestamp(),
      changedBy: req.auth.uid,
    });
    result = {sku, from: current, to: next, quantity: data.quantity, supplier, reference};
  });
  return result;
});

// Reconcile a physical stock count only if the system balance has not changed since it was observed.
exports.reconcileStockCount = onCall(opt, async (req) => {
  await guard(req);
  const data = req.data || {};
  if (typeof data.sku !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(data.sku.trim()))
    throw new HttpsError('invalid-argument', 'A valid product SKU is required.');
  if (
    typeof data.expectedStock !== 'number' ||
    !Number.isSafeInteger(data.expectedStock) ||
    data.expectedStock < 0
  )
    throw new HttpsError('invalid-argument', 'Expected stock must be a non-negative whole number.');
  if (
    typeof data.countedStock !== 'number' ||
    !Number.isSafeInteger(data.countedStock) ||
    data.countedStock < 0 ||
    data.countedStock > Number.MAX_SAFE_INTEGER
  )
    throw new HttpsError('invalid-argument', 'Counted stock must be a non-negative whole number.');
  if (typeof data.reason !== 'string' || !data.reason.trim() || data.reason.trim().length > 200)
    throw new HttpsError('invalid-argument', 'A reason of 1–200 characters is required.');
  const sku = data.sku.trim().toUpperCase(),
    reason = data.reason.trim();
  const productRef = db.doc(`products/${sku}`);
  let result;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(productRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Product not found.');
    // Linked to the ERP (stfm-sales): its stock is synced from there.
    if (snap.data().erpManaged === true)
      throw new HttpsError(
        'failed-precondition',
        "This product's stock comes from the ERP. Change it in the ERP.",
      );
    const current = Number(snap.data().stock);
    if (!Number.isSafeInteger(current) || current < 0)
      throw new HttpsError('failed-precondition', 'Current system stock is invalid.');
    if (current !== data.expectedStock)
      throw new HttpsError(
        'failed-precondition',
        'Stock changed since this count was started. Refresh the product list and count again.',
      );
    const variance = data.countedStock - current;
    tx.update(productRef, {stock: data.countedStock});
    tx.set(db.collection('inventoryHistory').doc(), {
      sku,
      from: current,
      to: data.countedStock,
      variance,
      reason: `stock_count: ${reason}`,
      type: 'stock_count',
      expectedStock: current,
      countedStock: data.countedStock,
      at: FieldValue.serverTimestamp(),
      changedBy: req.auth.uid,
    });
    result = {sku, from: current, to: data.countedStock, variance};
  });
  return result;
});

// Trusted order workflow: clients cannot change order status or stock flags directly.
exports.updateOrderStatus = onCall(opt, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in first.');
  const userSnap = await db.doc(`users/${req.auth.uid}`).get();
  if (
    !userSnap.exists ||
    userSnap.data().active !== true ||
    !['staff', 'admin'].includes(userSnap.data().role)
  )
    throw new HttpsError('permission-denied', 'Active staff access required.');
  const {orderId, to} = req.data || {};
  if (
    typeof orderId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(orderId) ||
    typeof to !== 'string'
  )
    throw new HttpsError('invalid-argument', 'A valid order ID and target status are required.');
  // What this person's job role may do (functions/staff-roles.js).
  if (!staffRoles.canMoveOrder(userSnap.data(), to))
    throw new HttpsError(
      'permission-denied',
      `Your job role cannot mark orders as ${to}. Ask an office admin or the admin.`,
    );
  const allowed = {
    Pending: ['Accepted', 'Cancelled'],
    Accepted: ['Preparing', 'Cancelled'],
    Preparing: ['Ready', 'Cancelled'],
    Ready: ['Out For Delivery', 'Cancelled'],
    'Out For Delivery': ['Delivered', 'Cancelled'],
  };
  const orderRef = db.doc(`orders/${orderId}`);
  await db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) throw new HttpsError('not-found', 'Order not found.');
    const order = orderSnap.data();
    // Orders sent to the ERP are prepared, delivered and cancelled there;
    // the ERP sends their status back here.
    if (order.erpOrderId)
      throw new HttpsError(
        'failed-precondition',
        `This order is handled in the ERP (${order.erpOrderId}). Update it there.`,
      );
    if (!(allowed[order.status] || []).includes(to))
      throw new HttpsError('failed-precondition', 'This status transition is not allowed.');
    // New orders reserve stock at checkout. Acceptance consumes that reservation
    // without a second deduction; cancellation restores either reserved or consumed stock.
    const consumeReservation =
      to === 'Accepted' && order.stockReserved === true && !order.stockDeducted;
    const deduct = to === 'Accepted' && !order.stockDeducted && order.stockReserved !== true;
    const restore =
      to === 'Cancelled' && (order.stockReserved === true || order.stockDeducted === true);
    const items = Array.isArray(order.items) ? order.items : [];
    if ((deduct || restore) && (!items.length || items.length > 100))
      throw new HttpsError('failed-precondition', 'Order items are invalid.');
    // Aggregate by SKU so duplicate lines cannot overwrite each other's stock updates.
    const quantities = new Map();
    if (deduct || restore) {
      for (const item of items) {
        if (
          !item ||
          typeof item.sku !== 'string' ||
          !/^[A-Za-z0-9._-]{1,100}$/.test(item.sku.trim())
        )
          throw new HttpsError('failed-precondition', 'Order contains an invalid product SKU.');
        const sku = item.sku.trim().toUpperCase(),
          qty = linePieces(item);
        if (!Number.isInteger(qty) || qty < 1 || qty > 100000)
          throw new HttpsError('failed-precondition', 'Order contains an invalid quantity.');
        const combined = (quantities.get(sku) || 0) + qty;
        if (!Number.isSafeInteger(combined) || combined > 100000)
          throw new HttpsError('failed-precondition', 'Combined product quantity is invalid.');
        quantities.set(sku, combined);
      }
    }
    const entries = [...quantities.entries()];
    const refs = entries.map(([sku]) => db.doc(`products/${sku}`));
    const snaps = deduct || restore ? await Promise.all(refs.map((ref) => tx.get(ref))) : [];
    const changes = [];
    if (deduct || restore) {
      for (let i = 0; i < snaps.length; i++) {
        const snap = snaps[i],
          [sku, qty] = entries[i];
        if (!snap.exists)
          throw new HttpsError('failed-precondition', `Order product ${sku} no longer exists.`);
        const stock = Number(snap.data().stock);
        const nextStock = stock + (deduct ? -qty : qty);
        if (
          !Number.isFinite(stock) ||
          stock < 0 ||
          (deduct && stock < qty) ||
          !Number.isFinite(nextStock) ||
          nextStock < 0
        )
          throw new HttpsError(
            'failed-precondition',
            `Insufficient or invalid stock for ${snap.data().name || sku}.`,
          );
        changes.push({ref: snap.ref, sku, from: stock, to: nextStock});
      }
    }
    for (const c of changes) {
      tx.update(c.ref, {stock: c.to});
      tx.set(db.collection('inventoryHistory').doc(), {
        sku: c.sku,
        from: c.from,
        to: c.to,
        reason: deduct ? `order ${orderId}` : `cancel ${orderId}`,
        at: FieldValue.serverTimestamp(),
        changedBy: req.auth.uid,
      });
    }
    tx.update(orderRef, {
      status: to,
      ...(deduct || consumeReservation
        ? {stockDeducted: true, stockReserved: false, reservationExpiresAt: FieldValue.delete()}
        : {}),
      ...(restore
        ? {stockDeducted: false, stockReserved: false, reservationExpiresAt: FieldValue.delete()}
        : {}),
    });
    // Preserve an append-only status audit in the same transaction as the order/stock change.
    tx.set(db.collection('orderStatusHistory').doc(), {
      orderId,
      from: order.status,
      to,
      changedBy: req.auth.uid,
      actorRole: userSnap.data().role,
      at: FieldValue.serverTimestamp(),
    });
  });
  return {ok: true, status: to};
});

// Release abandoned checkout reservations. The query is intentionally bounded; each
// candidate is rechecked transactionally so acceptance/cancellation cannot race expiry.
exports.expireStockReservations = onSchedule(
  {
    schedule: 'every 10 minutes',
    timeZone: LOC.timeZone,
    region: 'asia-southeast1',
    maxInstances: 1,
  },
  async () => {
    const now = Timestamp.now();
    let cursor = null;
    while (true) {
      let query = db
        .collection('orders')
        .where('reservationExpiresAt', '<=', now)
        .orderBy('reservationExpiresAt')
        .limit(100);
      if (cursor) query = query.startAfter(cursor);
      const expired = await query.get();
      if (expired.empty) break;
      // Move past failed records too, so one malformed reservation cannot starve later pages.
      for (const candidate of expired.docs) {
        const orderRef = candidate.ref;
        try {
          await db.runTransaction(async (tx) => {
            const snap = await tx.get(orderRef);
            if (!snap.exists) return;
            const order = snap.data();
            if (
              order.status !== 'Pending' ||
              order.stockReserved !== true ||
              !order.reservationExpiresAt ||
              order.reservationExpiresAt.toMillis() > now.toMillis()
            )
              return;
            const items = Array.isArray(order.items) ? order.items : [];
            if (!items.length || items.length > 100)
              throw new Error('Invalid items on expired reservation.');
            const quantities = new Map();
            for (const item of items) {
              if (
                !item ||
                typeof item.sku !== 'string' ||
                !/^[A-Za-z0-9._-]{1,100}$/.test(item.sku.trim())
              )
                throw new Error('Invalid SKU on expired reservation.');
              const sku = item.sku.trim().toUpperCase(),
                qty = linePieces(item);
              if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100000)
                throw new Error('Invalid quantity on expired reservation.');
              const combined = (quantities.get(sku) || 0) + qty;
              if (!Number.isSafeInteger(combined) || combined > 100000)
                throw new Error('Invalid combined quantity on expired reservation.');
              quantities.set(sku, combined);
            }
            const entries = [...quantities.entries()];
            const refs = entries.map(([sku]) => db.doc(`products/${sku}`));
            const products = await Promise.all(refs.map((productRef) => tx.get(productRef)));
            const changes = [];
            for (let i = 0; i < products.length; i++) {
              const product = products[i],
                [sku, qty] = entries[i];
              if (!product.exists)
                throw new Error(`Missing product ${sku} while releasing reservation.`);
              const stock = Number(product.data().stock),
                next = stock + qty;
              if (
                !Number.isSafeInteger(stock) ||
                stock < 0 ||
                !Number.isSafeInteger(next) ||
                next < 0
              )
                throw new Error(`Invalid stock while releasing reservation for ${sku}.`);
              changes.push({ref: product.ref, sku, from: stock, to: next, qty});
            }
            for (const c of changes) {
              tx.update(c.ref, {stock: c.to});
              tx.set(db.collection('inventoryHistory').doc(), {
                sku: c.sku,
                from: c.from,
                to: c.to,
                reason: `expired order reservation ${orderRef.id}`,
                type: 'reservation_release',
                orderId: orderRef.id,
                quantity: c.qty,
                at: FieldValue.serverTimestamp(),
                changedBy: 'system',
              });
            }
            tx.update(orderRef, {
              status: 'Cancelled',
              stockReserved: false,
              stockDeducted: false,
              reservationExpiresAt: FieldValue.delete(),
              cancellationReason: 'Reservation expired',
            });
            tx.set(db.collection('orderStatusHistory').doc(), {
              orderId: orderRef.id,
              from: order.status,
              to: 'Cancelled',
              changedBy: 'system',
              actorRole: 'system',
              reason: 'reservation_expired',
              at: FieldValue.serverTimestamp(),
            });
          });
        } catch (error) {
          console.error('Failed to release expired stock reservation.', {
            orderId: orderRef.id,
            error,
          });
        }
      }
      cursor = expired.docs[expired.docs.length - 1];
      if (expired.size < 100) break;
    }
  },
);

// Supplier directory writes are server-validated; supplier records are never public.
exports.saveSupplier = onCall(opt, async (req) => {
  await guard(req);
  const data = req.data || {};
  const fields = ['name', 'contactName', 'phone', 'email', 'address', 'notes'];
  const limits = {name: 160, contactName: 120, phone: 40, email: 254, address: 500, notes: 2000};
  const clean = {};
  for (const field of fields) {
    const value = data[field] === undefined ? '' : data[field];
    if (typeof value !== 'string' || value.length > limits[field])
      throw new HttpsError(
        'invalid-argument',
        `Supplier ${field} must be text up to ${limits[field]} characters.`,
      );
    clean[field] = value.trim();
  }
  if (!clean.name) throw new HttpsError('invalid-argument', 'Supplier name is required.');
  if (clean.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email))
    throw new HttpsError('invalid-argument', 'Enter a valid supplier email address.');
  if (data.active !== undefined && typeof data.active !== 'boolean')
    throw new HttpsError('invalid-argument', 'Supplier active status must be true or false.');
  const supplierId = data.supplierId === undefined ? '' : data.supplierId;
  if (
    supplierId !== '' &&
    (typeof supplierId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(supplierId))
  )
    throw new HttpsError('invalid-argument', 'Supplier ID is invalid.');
  const ref = supplierId ? db.doc(`suppliers/${supplierId}`) : db.collection('suppliers').doc();
  const previous = supplierId ? await ref.get() : null;
  if (supplierId && !previous.exists) throw new HttpsError('not-found', 'Supplier not found.');
  const active =
    data.active === undefined ? (previous ? previous.data().active !== false : true) : data.active;
  const record = {
    ...clean,
    active,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: req.auth.uid,
  };
  if (!previous) record.createdAt = FieldValue.serverTimestamp();
  await ref.set(record, {merge: true});
  return {supplierId: ref.id, ok: true};
});

// ── STSB Sales App auto-login (Catalogue) ──
// The STSB backend (project stfm-sales, which may already write to this
// Firestore for the product sync) puts a one-time ticket in
// ssoTickets/{ticket}: { stsbUid, name, email, stsbRole, expiresAtMs }.
// Browsers can never read that collection (no rule matches it). The shop
// page swaps the ticket for a login as shop staff: users/stsb_<uid>, made
// on first use. A shop admin can switch that account off like any staff
// member, and a switched-off account is not logged in again.
exports.redeemSsoTicket = onCall(opt, async (req) => {
  const ticket = String(req.data?.ticket || '');
  if (!/^[a-f0-9]{64}$/.test(ticket))
    throw new HttpsError('invalid-argument', 'This login link is not valid.');
  const ref = db.doc(`ssoTickets/${ticket}`);
  // Read and delete in one step, so a ticket works only once.
  const t = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    tx.delete(ref);
    return s.data();
  });
  if (!t || !(Number(t.expiresAtMs) > Date.now()))
    throw new HttpsError('not-found', 'This login link has expired. Open the catalogue again.');
  const stsbUid = String(t.stsbUid || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!stsbUid) throw new HttpsError('invalid-argument', 'This login link is not valid.');
  const uid = ('stsb_' + stsbUid).slice(0, 128);
  const name =
    String(t.name || 'STSB staff')
      .trim()
      .slice(0, 120) || 'STSB staff';
  const stsbRole = String(t.stsbRole || '');
  // Sales reps and sub admins browse and order (staff prices) as 'catalogue':
  // they cannot read other customers' orders or change order status. STSB
  // admins are shop staff. A shop admin can still raise anyone by hand.
  const ssoRole = ['admin', 'super_admin'].includes(stsbRole) ? 'staff' : 'catalogue';
  const pref = db.doc(`users/${uid}`);
  const p = await pref.get();
  if (p.exists) {
    const d = p.data();
    if (d.active !== true)
      throw new HttpsError(
        'permission-denied',
        'Your shop access has been switched off. Ask the shop admin.',
      );
    if (!['staff', 'admin', 'catalogue'].includes(d.role))
      throw new HttpsError('permission-denied', 'This account is not a staff account.');
    // Accounts made before the catalogue role were all 'staff': bring them in
    // line with the person's STSB role at each login (a shop admin stays admin).
    const role = d.role === 'admin' ? 'admin' : ssoRole;
    await pref.update({name, stsbRole, role, lastLoginAt: FieldValue.serverTimestamp()});
  } else {
    await pref.create({
      name,
      email: String(t.email || '').slice(0, 200),
      phone: '',
      role: ssoRole,
      active: true,
      source: 'stsb',
      stsbUid,
      stsbRole,
      createdAt: FieldValue.serverTimestamp(),
      lastLoginAt: FieldValue.serverTimestamp(),
    });
  }
  // The login itself has no email or password: it is reached only this way.
  try {
    await admin.auth().getUser(uid);
  } catch (e) {
    if (e.code !== 'auth/user-not-found') throw e;
    await admin.auth().createUser({uid, displayName: name});
  }
  return {token: await admin.auth().createCustomToken(uid, {stsb: true})};
});

// ── Customer login codes by WhatsApp ──
// Customer accounts (made by the ERP link from each outlet's mobile number)
// have no password anybody knows. On the login page the customer asks for a
// code: the STSB backend (project stfm-sales) checks the number, stores a
// salted hash of a 6-digit code in loginCodes/{digits} (no rule matches it,
// so browsers can never read it) and sends the code on WhatsApp. Here the
// code is checked, the customer's own password is set, and they are logged
// in. A code works for 10 minutes and for 5 tries; each try is counted.
const LOGIN_CODE_TRIES = 5;
const normalizePhone = (phone) => LOC.phone(phone);
const hashLoginCode = (salt, digits, code) =>
  crypto.createHash('sha256').update(`${salt}:${digits}:${code}`).digest('hex');
exports.verifyLoginCode = onCall(opt, async (req) => {
  const digits = normalizePhone(req.data?.phone);
  const code = String(req.data?.code || '').trim();
  const password = req.data?.password;
  if (!digits) throw new HttpsError('invalid-argument', "Enter your shop's mobile number.");
  if (!/^\d{6}$/.test(code))
    throw new HttpsError('invalid-argument', 'Enter the 6-digit code from WhatsApp.');
  if (typeof password !== 'string' || password.length < 8 || password.length > 128)
    throw new HttpsError('invalid-argument', 'Choose a password of at least 8 characters.');
  if (
    normalizePhone(password) === digits ||
    password.replace(/\D/g, '') === digits ||
    /^(.)\1+$/.test(password)
  )
    throw new HttpsError(
      'invalid-argument',
      'Choose a password that is not your phone number or one repeated character.',
    );
  const ref = db.doc(`loginCodes/${digits}`);
  const ok = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return 'none';
    const c = s.data();
    if (!(Number(c.expiresAtMs) > Date.now()) || Number(c.attempts || 0) >= LOGIN_CODE_TRIES)
      return 'none';
    const want = Buffer.from(String(c.hash || ''), 'hex'),
      got = Buffer.from(hashLoginCode(c.salt, digits, code), 'hex');
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) {
      tx.update(ref, {attempts: FieldValue.increment(1)});
      return 'wrong';
    }
    tx.delete(ref); // a code works once
    return 'ok';
  });
  if (ok === 'none')
    throw new HttpsError(
      'failed-precondition',
      'This code has expired or was used up. Ask for a new code.',
    );
  if (ok === 'wrong')
    throw new HttpsError(
      'permission-denied',
      'That code is not right. Check the WhatsApp message and try again.',
    );
  const uid = 'm' + digits;
  const prof = await db.doc(`users/${uid}`).get();
  if (!prof.exists || prof.data().role !== 'customer' || prof.data().active !== true)
    throw new HttpsError(
      'permission-denied',
      'This number has no active shop account. Please contact the shop.',
    );
  await admin.auth().updateUser(uid, {password});
  await prof.ref.update({mustChangePassword: false, passwordSetAt: FieldValue.serverTimestamp()});
  return {token: await admin.auth().createCustomToken(uid)};
});

// ── Chat with us ──────────────────────────────────────────────
// Customers write messages to chats/{chatId}/messages (rules check the
// shape); staff answer in the shop's admin or in the ERP (which copies its
// replies here with the same message id). The chat's summary (last message,
// who has something unread) is kept here, and a customer's message asks the
// ERP to fetch it at once.
const {chatSummary} = require('./chat-summary.js');
exports.chatMessageCreated = onDocumentCreated(
  {...opt, document: 'chats/{chatId}/messages/{msgId}'},
  async (event) => {
    const m = event.data && event.data.data();
    if (!m) return;
    const fromCustomer = m.from === 'customer';
    await db.doc(`chats/${event.params.chatId}`).set(
      {
        lastAt: FieldValue.serverTimestamp(),
        lastText: chatSummary(m),
        lastFrom: fromCustomer ? 'customer' : 'staff',
        staffUnread: fromCustomer,
        customerUnread: !fromCustomer,
        ...(fromCustomer ? {status: 'open'} : {}),
      },
      {merge: true},
    );
    if (fromCustomer) await pingErp();
    else await pushChatReply(event.params.chatId, m);
  },
);

// Stock changes for ERP products, asked for in the shop's admin: the ERP
// fetches them at once and posts them in its stock ledger. (Named
// erpStockRequestOnCreate: an older HTTPS function in the project kept the
// name erpStockRequestCreated, and Firebase cannot turn one into a trigger.)
exports.erpStockRequestOnCreate = onDocumentCreated(
  {...opt, document: 'erpStockRequests/{id}'},
  async () => pingErp(),
);

// ── New business sign-up ──────────────────────────────────────
// A business fills in its company details on /signup. Its account (the
// mobile number, like the ERP's outlet accounts) sees visitor prices until
// staff approve it in the Sales App, which makes it an outlet; the customer
// sets their own password with a WhatsApp login code, which proves the number.
const CUSTOMER_EMAIL_DOMAIN = 'customer.stfreshmart.my'; // same as the ERP's shop-sync.js
const SIGNUPS_PER_DAY = 100;
const {cleanSignup} = require('./signup.js');
const {photoForErp} = require('./photo.js');
const deliveryRules = require('./delivery.js');
const vouchers = require('./vouchers.js');
const storeCredit = require('./store-credit.js');
const loyalty = require('./loyalty.js');
const referrals = require('./referrals.js');
const reorder = require('./reorder.js');
const listOrders = require('./list-orders.js');
const buyers = require('./buyers.js');
const payGuard = require('./pay-guard.js');
const billplz = require('./billplz.js');
const urgentDelivery = require('./urgent.js');
exports.registerBusiness = onCall(
  {...opt, enforceAppCheck: checkoutAppCheckEnforced},
  async (req) => {
    const {error, signup} = cleanSignup(req.data || {});
    if (error) throw new HttpsError('invalid-argument', error);
    if (!req.data || req.data.acceptTerms !== true)
      throw new HttpsError(
        'invalid-argument',
        'Tick the box to agree to our Terms & Conditions and Privacy Notice.',
      );
    const terms = {version: TERMS_VERSION, at: FieldValue.serverTimestamp()};
    const uid = 'm' + signup.phone;
    const userRef = db.doc(`users/${uid}`);
    if ((await userRef.get()).exists)
      throw new HttpsError(
        'already-exists',
        'This mobile number already has a shop account. Log in with it (first time: “First time or forgot password”).',
      );
    const day = new Date().toISOString().slice(0, 10);
    const capRef = db.doc('config/signupsPerDay');
    const under = await db.runTransaction(async (tx) => {
      const c = await tx.get(capRef);
      const n = c.exists && c.data().day === day ? Number(c.data().count || 0) : 0;
      if (n >= SIGNUPS_PER_DAY) return false;
      tx.set(capRef, {day, count: n + 1});
      return true;
    });
    if (!under)
      throw new HttpsError(
        'resource-exhausted',
        'Too many sign-ups today. Please call or WhatsApp the shop.',
      );
    try {
      await admin.auth().createUser({
        uid,
        email: `${signup.phone}@${CUSTOMER_EMAIL_DOMAIN}`,
        password: crypto.randomBytes(24).toString('base64url'),
        displayName: signup.company,
      });
    } catch (e) {
      if (e.code === 'auth/uid-already-exists' || e.code === 'auth/email-already-exists')
        throw new HttpsError(
          'already-exists',
          'This mobile number already has a shop account. Log in with it.',
        );
      throw e;
    }
    // Signed up with a customer's link (/signup?ref=CODE): remembered, and
    // both get points when this business's first order is delivered.
    let referrer = null;
    const refCode = referrals.cleanCode(req.data.ref);
    if (refCode) {
      const c = await db.doc(`referralCodes/${refCode}`).get();
      const rUid = c.exists ? String(c.data().uid || '') : '';
      const r = rUid ? await db.doc(`users/${rUid}`).get() : null;
      if (r && r.exists && referrals.canRefer(r.data(), rUid, uid))
        referrer = {uid: rUid, name: String(r.data().name || '').slice(0, 120)};
    }
    // Signing up again after closing the account: the ERP may link it again.
    await db.doc(`deletedAccounts/${uid}`).delete();
    const batch = db.batch();
    if (referrer)
      batch.set(db.doc(`referrals/${uid}`), {
        referrer: referrer.uid,
        referrerName: referrer.name,
        company: signup.company,
        code: refCode,
        status: 'signed_up',
        createdAt: FieldValue.serverTimestamp(),
      });
    batch.create(userRef, {
      role: 'customer',
      active: true,
      signupPending: true,
      mustChangePassword: true,
      name: signup.company,
      phone: signup.phone,
      termsAccepted: terms,
      ...(referrer ? {referredBy: referrer.uid} : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.create(db.doc(`signups/${uid}`), {
      ...signup,
      uid,
      ...(referrer ? {referredByName: referrer.name} : {}),
      termsAccepted: terms,
      status: 'new',
      createdAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    await pingErp();
    return {ok: true, phone: signup.phone};
  },
);

/** True when this customer (account, else phone) has no earlier order. */
async function isFirstOrder(uid, phone) {
  const tail = String(phone || '')
    .replace(/\D/g, '')
    .slice(-7);
  const checks = [
    uid ? db.collection('orders').where('customerUid', '==', uid).limit(1).get() : null,
    tail.length === 7
      ? db.collection('orders').where('phoneTail', '==', tail).limit(1).get()
      : null,
  ].filter(Boolean);
  const res = await Promise.all(checks);
  return res.every((q) => q.empty);
}

// Checkout's "Apply" for a voucher code: the discount on this cart's value,
// or why it does not apply. createOrder checks it again when ordering.
exports.checkVoucher = onCall({...opt, enforceAppCheck: checkoutAppCheckEnforced}, async (req) => {
  const d = req.data || {};
  const code = vouchers.cleanCode(d.code);
  if (!code) throw new HttpsError('invalid-argument', 'This voucher code is not valid.');
  const subtotal = Number(d.subtotal);
  if (!Number.isFinite(subtotal) || subtotal < 0 || subtotal > 10000000)
    throw new HttpsError('invalid-argument', 'Invalid order value.');
  let uid = null;
  if (req.auth) {
    const u = await db.doc(`users/${req.auth.uid}`).get();
    if (u.exists && u.data().role === 'customer' && u.data().active === true) uid = req.auth.uid;
  }
  const who =
    uid ||
    'p' +
      String(d.phone || '')
        .replace(/\D/g, '')
        .slice(-7);
  const [v, used, settings, first] = await Promise.all([
    db.doc(`vouchers/${code}`).get(),
    db.doc(`voucherUses/${code}_${who}`).get(),
    db.doc('settings/main').get(),
    isFirstOrder(uid, d.phone),
  ]);
  const currency = (settings.exists && settings.data().currency) || LOC.symbol;
  const r = vouchers.voucherDiscount(v.exists ? v.data() : null, {
    subtotal,
    now: Date.now(),
    firstOrder: first,
    usedBefore: used.exists,
    currency,
  });
  if (r.error) throw new HttpsError('failed-precondition', r.error);
  return {code, amount: r.amount, label: r.label};
});

/** The order number customers see (the same as the ERP's WEB- number). */
const orderRef_ = (id) => orderRef(id);
function orderRef(id) {
  return 'WEB-' + String(id).slice(0, 10).toUpperCase();
}

// Billplz tells us a bill was paid (server to server, signed with the
// X Signature key). The order is marked paid only when the signature, the
// bill and the amount all match. Hosting rewrite /api/billplz-callback.
exports.billplzCallback = onRequest({...opt, invoker: 'public'}, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).send('Method not allowed');
    return;
  }
  try {
    const fields = Object.fromEntries(
      Object.entries(req.body || {}).map(([k, v]) => [k, String(v == null ? '' : v)]),
    );
    const snap = await db.doc('private/billplz').get();
    const cfg = snap.exists ? snap.data() : null;
    if (!cfg || !billplz.verify(fields, cfg.xSignatureKey)) {
      res.status(403).send('Bad signature');
      return;
    }
    const q = await db.collection('orders').where('payment.billId', '==', fields.id).limit(1).get();
    if (q.empty) {
      res.status(200).send('OK');
      return;
    }
    const doc = q.docs[0];
    const o = doc.data();
    const paid = fields.paid === 'true';
    const amountOk =
      Number(fields.paid_amount || fields.amount) ===
      // With account credit used, the bill is for what was left to pay.
      Math.round(Number(Number(o.creditApplied) > 0 ? o.toPay : o.total) * 100);
    if (paid && amountOk && o.payment && o.payment.status !== 'paid')
      await doc.ref.update({
        'payment.status': 'paid',
        'payment.paidAt': String(fields.paid_at || new Date().toISOString()),
        'payment.transactionId': String(fields.transaction_id || '').slice(0, 80),
      });
    else if (paid && !amountOk)
      console.error(
        '[billplz] amount does not match order',
        doc.id,
        fields.paid_amount || fields.amount,
      );
    res.status(200).send('OK');
  } catch (e) {
    console.error('[billplz] callback', e);
    res.status(500).send('Error');
  }
});

// Track an order without logging in: the order number from checkout (or
// the WhatsApp update) and the phone it was placed with. Only that order's
// progress and contents come back, never another customer's.
const TRACK_STEPS = ['Pending', 'Accepted', 'Preparing', 'Ready', 'Out For Delivery', 'Delivered'];
exports.trackOrder = onCall({...opt, enforceAppCheck: checkoutAppCheckEnforced}, async (req) => {
  const d = req.data || {};
  const ref = String(d.ref || '')
    .trim()
    .toUpperCase()
    .replace(/^(WEB)?-?/, 'WEB-');
  const tail = String(d.phone || '')
    .replace(/\D/g, '')
    .slice(-7);
  if (!/^WEB-[A-Z0-9]{10}$/.test(ref) || tail.length < 7)
    throw new HttpsError(
      'invalid-argument',
      'Enter your order number (WEB-…) and the mobile number you ordered with.',
    );
  const doc = await _trackedOrder(ref, tail);
  const o = doc.data();
  // Delivered: which products were already reviewed (product reviews).
  const reviewed = new Set();
  if (o.status === 'Delivered') {
    const ids = (Array.isArray(o.items) ? o.items : [])
      .slice(0, 60)
      .map((i) => PR.reviewId(doc.id, i.sku));
    const snaps = ids.length
      ? await db.getAll(...ids.map((id) => db.doc(`productReviews/${id}`)))
      : [];
    snaps.forEach((x) => {
      if (x.exists) reviewed.add(x.data().productId);
    });
  }
  const iso = (t) => (t && typeof t.toDate === 'function' ? t.toDate().toISOString() : '');
  // Problems reported on it (functions/order-problems.js).
  const probs = await db.collection('orderProblems').where('orderId', '==', doc.id).limit(20).get();
  return {
    ref,
    problems: probs.docs
      .map((x) => OP.customerView(x.id, x.data()))
      .sort((a, b) => (a.at < b.at ? 1 : -1)),
    canReport: !OP.cannotReport(o, Date.now()),
    status: String(o.status || 'Pending'),
    step: o.status === 'Cancelled' ? -1 : Math.max(0, TRACK_STEPS.indexOf(o.status)),
    pickup: o.method === 'SELF PICKUP',
    method: String(o.method || ''),
    date: String((o.delivery && o.delivery.date) || ''),
    placedAt: iso(o.createdAt),
    // An agreed urgent delivery charge is part of what they pay.
    total: urgentDelivery.totalWithUrgent(o),
    urgent: urgentDelivery.urgentView(o),
    currency: String(o.currency || ''),
    note: String(o.erpNote || o.cancellationReason || ''),
    payment: o.payment ? {method: o.payment.method, status: o.payment.status || ''} : null,
    // Loyalty points used on it, and earned once delivered.
    ...(o.points && o.points.used > 0
      ? {points: {used: Number(o.points.used), value: Number(o.points.value)}}
      : {}),
    ...(Number(o.loyaltyEarned) > 0 ? {pointsEarned: Number(o.loyaltyEarned)} : {}),
    // Paid from account credit, and what was left to pay.
    ...(Number(o.creditApplied) > 0
      ? {creditApplied: Number(o.creditApplied), toPay: Number(o.toPay) || 0}
      : {}),
    items: (Array.isArray(o.items) ? o.items : []).slice(0, 60).map((i) => ({
      name: String(i.name || i.sku || ''),
      qty: Number(i.qty) || 0,
      unit: String(i.unit || ''),
      sku: String(i.sku || ''),
      byCarton: i.byCarton === true,
      reviewed: reviewed.has(String(i.sku || '')),
    })),
  };
});

// The order for a tracking number and the last 7 digits of its mobile number.
async function _trackedOrder(ref, tail) {
  const q = await db.collection('orders').where('ref', '==', ref).limit(3).get();
  const doc = q.docs.find((x) => x.data().phoneTail === tail);
  if (!doc)
    throw new HttpsError(
      'not-found',
      'No order with this number and mobile number. Check both and try again.',
    );
  return doc;
}

// ── Product reviews (functions/product-reviews.js) ──
// From the tracking page once delivered: one review per product per order,
// waiting for approval in Admin → Reviews.
const PR = require('./product-reviews.js');
exports.reviewProduct = onCall({...opt, enforceAppCheck: checkoutAppCheckEnforced}, async (req) => {
  const d = req.data || {};
  const ref = String(d.ref || '')
    .trim()
    .toUpperCase()
    .replace(/^(WEB)?-?/, 'WEB-');
  const tail = String(d.phone || '')
    .replace(/\D/g, '')
    .slice(-7);
  if (!/^WEB-[A-Z0-9]{10}$/.test(ref) || tail.length < 7)
    throw new HttpsError(
      'invalid-argument',
      'Enter your order number (WEB-…) and the mobile number you ordered with.',
    );
  const r = {rating: Number(d.rating), text: d.text, name: d.name};
  const bad = PR.problem(r);
  if (bad) throw new HttpsError('invalid-argument', bad);
  const doc = await _trackedOrder(ref, tail);
  const o = doc.data();
  if (!PR.canReview(o, d.sku))
    throw new HttpsError(
      'failed-precondition',
      'You can review products from this order once it is delivered.',
    );
  await db
    .doc(`productReviews/${PR.reviewId(doc.id, d.sku)}`)
    .create({
      ...PR.reviewDoc({order: o, orderId: doc.id, productId: d.sku, ...r}),
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch((e) => {
      if (e.code === 6)
        throw new HttpsError(
          'already-exists',
          'You already reviewed this product for this order. Thank you!',
        );
      throw e;
    });
  return {ok: true};
});

// ── Report a problem with an order (functions/order-problems.js) ──
// From the tracking page once delivered: which items, what is wrong, how
// many, photos (uploaded first to problems/), credit or replacements. The
// ERP picks it up within 2 minutes; its decision comes back here.
const OP = require('./order-problems.js');
const {getDownloadURL} = require('firebase-admin/storage');
exports.reportOrderProblem = onCall(
  {...opt, enforceAppCheck: checkoutAppCheckEnforced},
  async (req) => {
    const d = req.data || {};
    const ref = String(d.ref || '')
      .trim()
      .toUpperCase()
      .replace(/^(WEB)?-?/, 'WEB-');
    const tail = String(d.phone || '')
      .replace(/\D/g, '')
      .slice(-7);
    if (!/^WEB-[A-Z0-9]{10}$/.test(ref) || tail.length < 7)
      throw new HttpsError(
        'invalid-argument',
        'Enter your order number (WEB-…) and the mobile number you ordered with.',
      );
    const doc = await _trackedOrder(ref, tail);
    const o = doc.data();
    const no = OP.cannotReport(o, Date.now());
    if (no) throw new HttpsError('failed-precondition', no);
    const earlier = await db
      .collection('orderProblems')
      .where('orderId', '==', doc.id)
      .limit(20)
      .get();
    if (earlier.docs.filter((x) => x.data().status === 'new').length >= 3)
      throw new HttpsError(
        'resource-exhausted',
        'You already sent reports on this order that we have not seen yet. Please wait for them.',
      );
    const paths = Array.isArray(d.photos) ? d.photos.map(String) : [];
    const checked = OP.check(
      o,
      {...d, photos: paths},
      earlier.docs.map((x) => x.data()),
    );
    if (checked.error) throw new HttpsError('invalid-argument', checked.error);
    // Only photos uploaded for this (problems/…, an image), with a link staff can open.
    const bucket = admin.storage().bucket();
    const photos = [];
    for (const path of paths) {
      if (!OP.photoPathOk(path))
        throw new HttpsError('invalid-argument', 'A photo did not upload. Try again.');
      const file = bucket.file(path);
      const [meta] = await file.getMetadata().catch(() => [null]);
      if (!meta || !/^image\//.test(String(meta.contentType || '')))
        throw new HttpsError('invalid-argument', 'A photo did not upload. Try again.');
      photos.push({path, url: await getDownloadURL(file)});
    }
    const ref2 = db.collection('orderProblems').doc();
    await ref2.create({
      ...OP.problemDoc({
        order: o,
        orderId: doc.id,
        lines: checked.lines,
        value: checked.value,
        resolution: d.resolution,
        note: d.note,
        photos,
      }),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return {ok: true, id: ref2.id};
  },
);

// The ERP's decision on a report → the customer's devices following the order.
exports.orderProblemPush = onDocumentUpdated(
  {...opt, document: 'orderProblems/{id}'},
  async (event) => {
    const before = event.data.before.data() || {};
    const after = event.data.after.data() || {};
    const n = OP.decisionPush(after.orderRef, before, after);
    if (!n) return;
    try {
      const col = db.collection('pushDevices');
      const [byOrder, byUid] = await Promise.all([
        col.where('orders', 'array-contains', after.orderId).limit(50).get(),
        after.customerUid
          ? col.where('uid', '==', after.customerUid).limit(50).get()
          : Promise.resolve({docs: []}),
      ]);
      const seen = new Map();
      [...byOrder.docs, ...byUid.docs].forEach((x) => seen.set(x.id, x));
      if (seen.size)
        await sendToDevices([...seen.values()], {
          ...n,
          url: `/track?ref=${encodeURIComponent(after.orderRef || '')}`,
        });
    } catch (e) {
      console.warn('[push problem]', e.message);
    }
  },
);

// ═══ Order by photo or voice note (functions/list-orders.js) ═══
// A logged-in customer sends photos of a list or a voice note.
exports.sendOrderList = onCall(opt, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in to send your list.');
  const uid = req.auth.uid;
  const u = await db.doc(`users/${uid}`).get();
  if (!u.exists || u.data().role !== 'customer' || u.data().active !== true)
    throw new HttpsError('permission-denied', 'Log in with your shop account to send your list.');
  const checked = listOrders.checkSend(req.data || {});
  if (checked.error) throw new HttpsError('invalid-argument', checked.error);
  const open = await db
    .collection('listOrders')
    .where('uid', '==', uid)
    .where('status', '==', 'new')
    .limit(listOrders.MAX_OPEN)
    .get();
  if (open.size >= listOrders.MAX_OPEN)
    throw new HttpsError(
      'resource-exhausted',
      'You have lists we have not prepared yet. Please wait for them.',
    );
  // Only files uploaded for this (lists/…, a photo or an audio), with a link staff can open.
  const bucket = admin.storage().bucket();
  const files = [];
  for (const path of checked.paths) {
    const file = bucket.file(path);
    const [meta] = await file.getMetadata().catch(() => [null]);
    const kind = meta ? listOrders.kindOf(meta.contentType) : '';
    if (!kind) throw new HttpsError('invalid-argument', 'A file did not upload. Try again.');
    files.push({path, kind, url: await getDownloadURL(file)});
  }
  const ref = db.collection('listOrders').doc();
  const code = listOrders.listRef(ref.id);
  const name = String(u.data().name || '').slice(0, 120);
  await ref.create({
    uid,
    name,
    phone: String(u.data().phone || ''),
    ref: code,
    files,
    note: checked.note,
    status: 'new',
    createdAt: FieldValue.serverTimestamp(),
  });
  try {
    const staff = await db
      .collection('users')
      .where('role', 'in', ['admin', 'staff'])
      .limit(40)
      .get();
    const uids = staff.docs.filter((x) => staffRoles.canPrepareLists(x.data())).map((x) => x.id);
    const devices = (await Promise.all(uids.map((x) => devicesOf(x)))).flat();
    if (devices.length) await sendToDevices(devices, listOrders.staffPush(name, code));
  } catch (e) {
    console.warn('[list push]', e.message);
  }
  return {id: ref.id, ref: code};
});

// Staff send the products back (ready), or say why they cannot (closed).
exports.prepareOrderList = onCall(opt, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in first.');
  const me = await db.doc(`users/${req.auth.uid}`).get();
  if (!me.exists || !staffRoles.canPrepareLists(me.data()))
    throw new HttpsError('permission-denied', 'Your job role cannot prepare order lists.');
  const id = String(req.data?.id || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) throw new HttpsError('invalid-argument', 'Which list?');
  const reply = String(req.data?.reply || '')
    .trim()
    .slice(0, 300);
  const close = req.data?.action === 'close';
  let lines = [];
  if (!close) {
    const asked = Array.isArray(req.data?.lines) ? req.data.lines : [];
    const skus = [...new Set(asked.map((l) => String((l && l.sku) || '')).filter(Boolean))].slice(
      0,
      80,
    );
    const snaps = skus.length ? await db.getAll(...skus.map((x) => db.doc(`products/${x}`))) : [];
    const known = new Set(snaps.filter((x) => x.exists).map((x) => x.id));
    lines = listOrders.cleanLines(asked, known);
    if (!lines.length) throw new HttpsError('invalid-argument', 'Add at least one product.');
  } else if (reply.length < 3) throw new HttpsError('invalid-argument', 'Tell the customer why.');
  const ref = db.doc(`listOrders/${id}`);
  const out = await db.runTransaction(async (tx) => {
    const l = await tx.get(ref);
    if (!l.exists) throw new HttpsError('not-found', 'No such list.');
    if (l.data().status !== 'new')
      throw new HttpsError('failed-precondition', 'Someone already answered this list.');
    const path = close ? '' : listOrders.listPath(lines, l.data().ref);
    tx.update(ref, {
      status: close ? 'closed' : 'ready',
      lines,
      reply,
      path,
      preparedBy: req.auth.uid,
      preparedByName: String(me.data().name || '').slice(0, 80),
      preparedAt: FieldValue.serverTimestamp(),
    });
    return {uid: l.data().uid, code: l.data().ref, path};
  });
  try {
    const devices = await devicesOf(out.uid);
    if (devices.length)
      await sendToDevices(
        devices,
        close ? listOrders.closedPush(out.code, reply) : listOrders.readyPush(out.code, out.path),
      );
  } catch (e) {
    console.warn('[list push]', e.message);
  }
  return {ok: true, path: out.path};
});

// ═══ Several buyers per business (functions/buyers.js) ═══
async function ownerOf(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in first.');
  const snap = await db.doc(`users/${req.auth.uid}`).get();
  const u = snap.exists ? {...snap.data(), uid: snap.id} : null;
  if (!buyers.canHaveBuyers(u))
    throw new HttpsError(
      'permission-denied',
      'Only the business account (the outlet’s own login) can manage buyers.',
    );
  return u;
}

// The owner adds a buyer: a login for their mobile number, at the business's prices.
exports.addBuyer = onCall(opt, async (req) => {
  const owner = await ownerOf(req);
  const name = String(req.data?.name || '').trim();
  if (name.length < 2) throw new HttpsError('invalid-argument', 'Enter the buyer’s name.');
  const phone = normalizePhone(req.data?.phone);
  if (!phone) throw new HttpsError('invalid-argument', 'Enter the buyer’s mobile number.');
  const limit = buyers.cleanLimit(req.data?.limit);
  if (limit === undefined)
    throw new HttpsError('invalid-argument', 'The order limit is not valid.');
  const mine = await db
    .collection('users')
    .where('buyerOf', '==', owner.uid)
    .limit(buyers.MAX_BUYERS + 1)
    .get();
  if (mine.size >= buyers.MAX_BUYERS)
    throw new HttpsError('resource-exhausted', `Up to ${buyers.MAX_BUYERS} buyers.`);
  const uid = 'm' + phone;
  const ref = db.doc(`users/${uid}`);
  if ((await ref.get()).exists)
    throw new HttpsError('already-exists', 'This mobile number already has a shop account.');
  try {
    await admin.auth().createUser({
      uid,
      email: `${phone}@${CUSTOMER_EMAIL_DOMAIN}`,
      password: crypto.randomBytes(24).toString('base64url'),
      displayName: name.slice(0, 80),
    });
  } catch (e) {
    if (e.code === 'auth/uid-already-exists' || e.code === 'auth/email-already-exists')
      throw new HttpsError('already-exists', 'This mobile number already has a shop account.');
    throw e;
  }
  await db.doc(`deletedAccounts/${uid}`).delete();
  await ref.create(buyers.buyerDoc(owner, {name, phone, limit}, new Date().toISOString()));
  return {ok: true, uid, phone};
});

// The owner changes a buyer's limit, pauses them, or removes them.
exports.updateBuyer = onCall(opt, async (req) => {
  const owner = await ownerOf(req);
  const uid = String(req.data?.uid || '');
  if (!/^m[0-9]{6,20}$/.test(uid)) throw new HttpsError('invalid-argument', 'Which buyer?');
  const ref = db.doc(`users/${uid}`);
  const b = await ref.get();
  if (!b.exists || b.data().buyerOf !== owner.uid)
    throw new HttpsError('not-found', 'This buyer is not on your account.');
  if (req.data?.remove === true) {
    await admin
      .auth()
      .deleteUser(uid)
      .catch((e) => {
        if (e.code !== 'auth/user-not-found') throw e;
      });
    await ref.delete();
    return {ok: true, removed: true};
  }
  const patch = {updatedAt: new Date().toISOString()};
  if ('limit' in (req.data || {})) {
    const limit = buyers.cleanLimit(req.data.limit);
    if (limit === undefined)
      throw new HttpsError('invalid-argument', 'The order limit is not valid.');
    patch.orderLimit = limit;
  }
  if (typeof req.data?.active === 'boolean') {
    patch.active = req.data.active;
    await admin
      .auth()
      .updateUser(uid, {disabled: !req.data.active})
      .catch(() => {});
  }
  await ref.update(patch);
  return {ok: true};
});

// A buyer asks the owner to approve an order over their limit.
exports.askOrderApproval = onCall(opt, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in first.');
  const u = await db.doc(`users/${req.auth.uid}`).get();
  const b = u.exists ? u.data() : null;
  if (!b || !b.buyerOf || b.active !== true)
    throw new HttpsError('permission-denied', 'Only buyers ask for approval.');
  const asked = buyers.cleanAskLines(req.data?.lines);
  if (!asked.length) throw new HttpsError('invalid-argument', 'Your cart is empty.');
  const total = Math.round(Number(req.data?.total) * 100) / 100;
  if (!(total > 0) || total > 10000000)
    throw new HttpsError('invalid-argument', 'The total is not valid.');
  const waiting = await db
    .collection('orderApprovals')
    .where('buyerUid', '==', req.auth.uid)
    .where('status', '==', 'waiting')
    .limit(3)
    .get();
  if (waiting.size >= 3)
    throw new HttpsError('resource-exhausted', 'You already have orders waiting for approval.');
  const snaps = await db.getAll(...asked.map((l) => db.doc(`products/${l.sku}`)));
  const lines = asked
    .map((l, i) =>
      snaps[i].exists ? {...l, name: String(snaps[i].data().name || '').slice(0, 120)} : null,
    )
    .filter(Boolean);
  if (!lines.length) throw new HttpsError('invalid-argument', 'Your cart is empty.');
  const ref = db.collection('orderApprovals').doc();
  await ref.create({
    ownerUid: b.buyerOf,
    buyerUid: req.auth.uid,
    buyerName: String(b.name || '').slice(0, 80),
    lines,
    total,
    note: String(req.data?.note || '')
      .trim()
      .slice(0, 300),
    status: 'waiting',
    createdAt: FieldValue.serverTimestamp(),
  });
  try {
    const shopSettings = (await db.doc('settings/shop').get()).data() || {};
    const devices = await devicesOf(b.buyerOf);
    if (devices.length)
      await sendToDevices(devices, buyers.askPush(b.name, total, shopSettings.currency || 'RM'));
  } catch (e) {
    console.warn('[approval push]', e.message);
  }
  return {id: ref.id};
});

// The owner approves or declines a buyer's order.
exports.answerOrderApproval = onCall(opt, async (req) => {
  const owner = await ownerOf(req);
  const id = String(req.data?.id || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) throw new HttpsError('invalid-argument', 'Which order?');
  const approve = req.data?.approve === true;
  const reply = String(req.data?.reply || '')
    .trim()
    .slice(0, 300);
  const ref = db.doc(`orderApprovals/${id}`);
  const a = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.data().ownerUid !== owner.uid)
      throw new HttpsError('not-found', 'No such order.');
    if (s.data().status !== 'waiting')
      throw new HttpsError('failed-precondition', 'This order was already answered.');
    tx.update(ref, {
      status: approve ? 'approved' : 'declined',
      reply,
      answeredAt: FieldValue.serverTimestamp(),
    });
    return s.data();
  });
  try {
    const shopSettings = (await db.doc('settings/shop').get()).data() || {};
    const devices = await devicesOf(a.buyerUid);
    if (devices.length)
      await sendToDevices(
        devices,
        buyers.answerPush(approve, a.total, shopSettings.currency || 'RM', reply),
      );
  } catch (e) {
    console.warn('[approval push]', e.message);
  }
  return {ok: true};
});

// Buyers follow their business account: its outlet, prices and whether it is open.
exports.buyersFollowOwner = onDocumentWritten({...opt, document: 'users/{uid}'}, async (event) => {
  const before = event.data.before.exists ? event.data.before.data() : null;
  const after = event.data.after.exists ? event.data.after.data() : null;
  if ((before && before.buyerOf) || (after && after.buyerOf)) return;
  const keys = ['erpOutletId', 'priceTier', 'name', 'active'];
  if (before && after && keys.every((k) => String(before[k]) === String(after[k]))) return;
  const list = await db
    .collection('users')
    .where('buyerOf', '==', event.params.uid)
    .limit(50)
    .get();
  for (const b of list.docs) {
    const patch = buyers.followOwner(after, b.data());
    if (Object.keys(patch).length)
      await b.ref.update({...patch, updatedAt: new Date().toISOString()});
  }
});

// The product's rating from its approved reviews (productRatings/{productId}).
exports.productReviewWritten = onDocumentWritten(
  {...opt, document: 'productReviews/{id}'},
  async (event) => {
    const after = event.data.after.exists ? event.data.after.data() : null;
    const before = event.data.before.exists ? event.data.before.data() : null;
    const pid = (after || before || {}).productId;
    if (!pid) return;
    if (after && before && after.status === before.status) return;
    const all = await db.collection('productReviews').where('productId', '==', pid).get();
    const sum = PR.summary(all.docs.map((x) => x.data()));
    await db.doc(`productRatings/${pid}`).set({...sum, updatedAt: FieldValue.serverTimestamp()});
  },
);

// A photo added in the shop to an ERP product: the ERP fetches it and uses
// it when its own product has no photo (then the Sales App, RsPOS and the
// WhatsApp catalogue show it too). Changes the ERP's sync writes (they move
// erpSyncedAt) are not the shop's own.
exports.productPhotoChanged = onDocumentUpdated(
  {...opt, document: 'products/{id}'},
  async (event) => {
    const before = event.data.before.data() || {};
    const after = event.data.after.data() || {};
    if (!photoForErp(before, after)) return;
    await event.data.after.ref.update({photoForErp: true});
    await pingErp();
  },
);

// New arrivals: when a product first appears in the shop (made here or by the
// ERP sync), it is marked with the time; the New arrivals page shows recent ones.
exports.productCreated = onDocumentCreated({...opt, document: 'products/{id}'}, async (event) => {
  const p = event.data && event.data.data();
  if (!p || p.arrivedAt) return;
  // The product may already be gone again (deleted straight after); nothing to do then.
  await event.data.ref.update({arrivedAt: FieldValue.serverTimestamp()}).catch((e) => {
    if (e.code !== 5) console.warn('[new arrivals]', e.message);
  });
});

// ── Push notifications (functions/push.js) ────────────────────
// A shopper's device allows notifications and follows its chat, its orders
// and, if they want, promotions. Staff replies, order status changes and the
// admin's promotion messages are then sent to it.
const push = require('./push.js');

async function shopName() {
  const s = await db
    .doc('settings/main')
    .get()
    .catch(() => null);
  return (s && s.exists && s.data().companyName) || '';
}

/** Sends `n` to the devices `docs`; removes devices whose token has gone. */
async function sendToDevices(docs, n) {
  let sent = 0;
  let failed = 0;
  let removed = 0;
  for (let i = 0; i < docs.length; i += 500) {
    const part = docs.slice(i, i + 500);
    const res = await admin.messaging().sendEachForMulticast(
      push.message(
        part.map((d) => d.data().token),
        n,
      ),
    );
    const gone = [];
    res.responses.forEach((r, j) => {
      if (r.success) sent++;
      else {
        failed++;
        if (push.deadToken(r.error)) gone.push(part[j].ref);
      }
    });
    if (gone.length) {
      const batch = db.batch();
      gone.forEach((ref) => batch.delete(ref));
      await batch.commit();
      removed += gone.length;
    }
  }
  return {sent, failed, removed};
}

async function pushChatReply(chatId, m) {
  try {
    const q = await db
      .collection('pushDevices')
      .where('chats', 'array-contains', chatId)
      .limit(50)
      .get();
    if (q.empty) return;
    await sendToDevices(q.docs, push.chatPush(chatId, chatSummary(m), await shopName()));
  } catch (e) {
    console.warn('[push chat]', e.message);
  }
}

// An order moved on (in the shop's admin, the ERP or Billplz): tell the
// devices that follow it, and the customer's own devices when logged in.
// A cancelled order gives its delivery slot place back (once).
exports.orderSlotRelease = onDocumentUpdated({...opt, document: 'orders/{id}'}, async (event) => {
  const before = event.data.before.data() || {};
  const after = event.data.after.data() || {};
  const d = after.delivery || {};
  if (after.status !== 'Cancelled' || before.status === 'Cancelled' || after.slotReleased) return;
  if (
    !/^\d{4}-\d{4}$/.test(String(d.slot || '')) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ''))
  )
    return;
  const orderRef = event.data.after.ref;
  await db.runTransaction(async (tx) => {
    const o = await tx.get(orderRef);
    if (!o.exists || o.data().slotReleased) return;
    tx.set(
      db.doc(`deliverySlots/${d.date}`),
      {counts: {[d.slot]: FieldValue.increment(-1)}, updatedAt: FieldValue.serverTimestamp()},
      {merge: true},
    );
    tx.update(orderRef, {slotReleased: true});
  });
});

// A cancelled order gives back the account credit held for it (once). Credit
// on an order the ERP already has is given back by the ERP's own balance.
exports.orderCreditRelease = onDocumentUpdated({...opt, document: 'orders/{id}'}, async (event) => {
  const before = event.data.before.data() || {};
  const after = event.data.after.data() || {};
  if (after.status !== 'Cancelled' || before.status === 'Cancelled') return;
  if (!(Number(after.creditApplied) > 0) || !after.customerUid) return;
  const u = await db.doc(`users/${after.customerUid}`).get();
  const outletId = u.exists ? String(u.data().erpOutletId || '') : '';
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(outletId)) return;
  await db
    .doc(`customerCredit/${outletId}`)
    .update({
      [`pending.${event.params.id}`]: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    })
    .catch((e) => {
      if (e.code !== 5) throw e; // no credit record: nothing held
    });
});

// Loyalty points (functions/loyalty.js): a delivered order takes off the
// points it used and adds what it earns (once); a cancelled one gives its
// held points back.
exports.orderLoyalty = onDocumentUpdated({...opt, document: 'orders/{id}'}, async (event) => {
  const before = event.data.before.data() || {};
  const after = event.data.after.data() || {};
  const uid = after.customerUid;
  if (!uid || before.status === after.status) return;
  const id = event.params.id;
  const pRef = db.doc(`loyalty/${uid}`);
  if (after.status === 'Cancelled') {
    if (!(after.points && after.points.used > 0)) return;
    await pRef
      .update({[`held.${id}`]: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp()})
      .catch((e) => {
        if (e.code !== 5) throw e;
      });
    return;
  }
  if (after.status !== 'Delivered') return;
  const settingsSnap = await db.doc('settings/main').get();
  const cfg = loyalty.config(settingsSnap.exists ? settingsSnap.data() : {});
  await referralReward(uid, cfg, event.params.id);
  if (after.loyaltyDone) return;
  const orderRef = event.data.after.ref;
  await db.runTransaction(async (tx) => {
    const [o, p] = await Promise.all([tx.get(orderRef), tx.get(pRef)]);
    if (!o.exists || o.data().loyaltyDone) return;
    const cur = p.exists ? p.data() : {};
    const spent = Math.max(0, Math.floor(Number((cur.held || {})[id]) || 0));
    const earned = loyalty.earnFor(cfg, o.data());
    const ref = o.data().ref || id;
    if (spent || earned) {
      tx.set(
        pRef,
        {
          balance: Math.max(0, Math.floor(Number(cur.balance) || 0) - spent + earned),
          held: {[id]: FieldValue.delete()},
          updatedAt: FieldValue.serverTimestamp(),
        },
        {merge: true},
      );
      const at = FieldValue.serverTimestamp();
      if (spent)
        tx.set(pRef.collection('history').doc(`spend_${id}`), {
          type: 'spend',
          points: -spent,
          orderId: id,
          ref,
          at,
        });
      if (earned)
        tx.set(pRef.collection('history').doc(`earn_${id}`), {
          type: 'earn',
          points: earned,
          orderId: id,
          ref,
          at,
        });
    }
    tx.update(orderRef, {loyaltyDone: true, loyaltyEarned: earned});
  });
});

// A referred business's first delivered order: both it and the customer who
// referred it get cfg.referralPoints (once: the referral is then 'rewarded').
async function referralReward(uid, cfg, orderId) {
  if (!cfg.enabled || !(cfg.referralPoints > 0)) return;
  const refRef = db.doc(`referrals/${uid}`);
  await db.runTransaction(async (tx) => {
    const r = await tx.get(refRef);
    if (!r.exists || r.data().status !== 'signed_up') return;
    const rUid = String(r.data().referrer || '');
    if (!rUid || rUid === uid) return;
    const at = FieldValue.serverTimestamp();
    const pts = cfg.referralPoints;
    const sides = [
      [uid, `Welcome: referred by ${r.data().referrerName || 'a customer'}`],
      [rUid, `You referred ${r.data().company || 'a business'}`],
    ];
    const docs = await Promise.all(sides.map(([u]) => tx.get(db.doc(`loyalty/${u}`))));
    sides.forEach(([u, note], i) => {
      const cur = docs[i].exists ? docs[i].data() : {};
      const ref = db.doc(`loyalty/${u}`);
      tx.set(
        ref,
        {balance: Math.max(0, Math.floor(Number(cur.balance) || 0)) + pts, updatedAt: at},
        {merge: true},
      );
      tx.set(ref.collection('history').doc(`referral_${uid}`), {
        type: 'referral',
        points: pts,
        note,
        orderId,
        at,
      });
    });
    tx.update(refRef, {status: 'rewarded', points: pts, orderId, rewardedAt: at});
  });
}

// My account → Refer a business: the customer's own code (made the first time).
exports.myReferral = onCall(opt, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in first.');
  const uid = req.auth.uid;
  const userRef = db.doc(`users/${uid}`);
  const u = await userRef.get();
  const d = u.exists ? u.data() : null;
  if (!d || d.role !== 'customer' || d.active !== true || d.signupPending === true)
    throw new HttpsError(
      'permission-denied',
      'You can refer businesses once your account is approved.',
    );
  if (referrals.cleanCode(d.referralCode)) return {code: d.referralCode};
  for (let i = 0; i < 5; i++) {
    const code = referrals.newCode(() => crypto.randomInt(0, 1e9) / 1e9);
    const made = await db.runTransaction(async (tx) => {
      const [c, me] = await Promise.all([tx.get(db.doc(`referralCodes/${code}`)), tx.get(userRef)]);
      if (referrals.cleanCode(me.data().referralCode)) return me.data().referralCode;
      if (c.exists) return '';
      tx.create(db.doc(`referralCodes/${code}`), {uid, createdAt: FieldValue.serverTimestamp()});
      tx.update(userRef, {referralCode: code});
      return code;
    });
    if (made) return {code: made};
  }
  throw new HttpsError('unavailable', 'Could not make your link. Try again.');
});

// Admin → Settings → Loyalty points → Referrals: cancel one not yet rewarded.
exports.cancelReferral = onCall(opt, async (req) => {
  await guard(req);
  const id = String(req.data?.id || '');
  const reason = typeof req.data?.reason === 'string' ? req.data.reason.trim() : '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id))
    throw new HttpsError('invalid-argument', 'Which referral?');
  if (reason.length < 3 || reason.length > 200)
    throw new HttpsError('invalid-argument', 'Give a reason (3–200 characters).');
  const ref = db.doc(`referrals/${id}`);
  await db.runTransaction(async (tx) => {
    const r = await tx.get(ref);
    if (!r.exists) throw new HttpsError('not-found', 'No such referral.');
    if (r.data().status !== 'signed_up')
      throw new HttpsError(
        'failed-precondition',
        'The points were already given. Take them off in “Give or take a customer’s points”.',
      );
    tx.update(ref, {
      status: 'cancelled',
      reason,
      cancelledBy: req.auth.uid,
      cancelledAt: FieldValue.serverTimestamp(),
    });
  });
  return {ok: true};
});

// Admin → Settings → Loyalty points: give or take a customer's points, with a reason.
exports.adjustPoints = onCall(opt, async (req) => {
  await guard(req);
  const digits = normalizePhone(req.data?.phone);
  const points = Number(req.data?.points);
  const note = typeof req.data?.note === 'string' ? req.data.note.trim() : '';
  if (!digits) throw new HttpsError('invalid-argument', "Enter the customer's mobile number.");
  if (!Number.isSafeInteger(points) || points === 0 || Math.abs(points) > 1000000)
    throw new HttpsError('invalid-argument', 'Enter the points to add (or minus to take off).');
  if (note.length < 3 || note.length > 200)
    throw new HttpsError('invalid-argument', 'Give a reason (3–200 characters).');
  const uid = 'm' + digits;
  const u = await db.doc(`users/${uid}`).get();
  if (!u.exists || u.data().role !== 'customer')
    throw new HttpsError('not-found', 'No customer account has this mobile number.');
  const pRef = db.doc(`loyalty/${uid}`);
  return db.runTransaction(async (tx) => {
    const p = await tx.get(pRef);
    const cur = p.exists ? p.data() : {};
    const next = Math.floor(Number(cur.balance) || 0) + points;
    if (next < 0)
      throw new HttpsError('failed-precondition', `They have ${cur.balance || 0} points.`);
    if (
      points < 0 &&
      next < Math.max(0, Math.floor(Number(cur.balance) || 0) - loyalty.usable(cur))
    )
      throw new HttpsError(
        'failed-precondition',
        'Some of these points are held for orders on their way.',
      );
    tx.set(pRef, {balance: next, updatedAt: FieldValue.serverTimestamp()}, {merge: true});
    tx.set(pRef.collection('history').doc(), {
      type: 'adjust',
      points,
      note,
      by: req.auth.uid,
      at: FieldValue.serverTimestamp(),
    });
    return {balance: next, name: String(u.data().name || '')};
  });
});

exports.orderStatusPush = onDocumentUpdated({...opt, document: 'orders/{id}'}, async (event) => {
  const before = event.data.before.data() || {};
  const after = event.data.after.data() || {};
  if (before.status === after.status) return;
  const n = push.orderPush(event.params.id, after.status);
  if (!n) return;
  try {
    const col = db.collection('pushDevices');
    const [byOrder, byUid] = await Promise.all([
      col.where('orders', 'array-contains', event.params.id).limit(50).get(),
      after.customerUid
        ? col.where('uid', '==', after.customerUid).limit(50).get()
        : Promise.resolve({docs: []}),
    ]);
    const seen = new Map();
    [...byOrder.docs, ...byUid.docs].forEach((d) => seen.set(d.id, d));
    if (seen.size) await sendToDevices([...seen.values()], n);
  } catch (e) {
    console.warn('[push order]', e.message);
  }
});

// A device turns notifications on, follows a chat or an order, or changes
// its promotions choice. Knowing the token proves it is this device; a chat
// or order id is only known to whoever made it.
exports.pushRegister = onCall({...opt, enforceAppCheck: checkoutAppCheckEnforced}, async (req) => {
  const d = req.data || {};
  const token = push.cleanToken(d.token);
  if (!token) throw new HttpsError('invalid-argument', 'Not a notification token.');
  const chatId = d.chatId ? push.cleanDocId(d.chatId) : '';
  const orderId = d.orderId ? push.cleanDocId(d.orderId) : '';
  if ((d.chatId && !chatId) || (d.orderId && !orderId))
    throw new HttpsError('invalid-argument', 'Unknown chat or order.');
  const [chat, order] = await Promise.all([
    chatId ? db.doc(`chats/${chatId}`).get() : null,
    orderId ? db.doc(`orders/${orderId}`).get() : null,
  ]);
  if ((chat && !chat.exists) || (order && !order.exists))
    throw new HttpsError('not-found', 'Unknown chat or order.');
  const ref = db.doc(`pushDevices/${push.tokenId(token)}`);
  const uid = req.auth ? req.auth.uid : '';
  const promos = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const old = s.exists ? s.data() : {};
    const next = {
      token,
      uid: uid || old.uid || '',
      chats: push.follow(old.chats, chatId, push.MAX_CHATS),
      orders: push.follow(old.orders, orderId, push.MAX_ORDERS),
      promos: typeof d.promos === 'boolean' ? d.promos : old.promos === true,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (!s.exists) next.createdAt = FieldValue.serverTimestamp();
    tx.set(ref, next, {merge: true});
    return next.promos;
  });
  return {ok: true, promos};
});

// ═══ Standing orders and cart reminders (functions/repeat-orders.js) ═══
const repeat = require('./repeat-orders.js');
const devicesOf = async (uid) =>
  (await db.collection('pushDevices').where('uid', '==', uid).limit(20).get()).docs;
// Every morning: tomorrow's standing orders get a reminder; passed dates move on.
exports.standingOrderReminders = onSchedule(
  {schedule: '20 9 * * *', timeZone: LOC.timeZone, region: 'asia-southeast1', maxInstances: 1},
  async () => {
    const today = new Intl.DateTimeFormat('en-CA', {timeZone: LOC.timeZone}).format(new Date());
    const all = await db.collection('standingOrders').get();
    for (const d of all.docs) {
      try {
        const plans = (d.data().plans || []).map(repeat.cleanPlan).filter(Boolean);
        const steps = plans.map((p) => repeat.step(p, today));
        if (!steps.some((x) => x.changed)) continue;
        const due = steps.filter((x) => x.remind).map((x) => x.plan);
        if (due.length) {
          const devices = await devicesOf(d.id);
          for (const plan of due)
            if (devices.length) await sendToDevices(devices, repeat.standingPush(plan));
        }
        await d.ref.update({
          plans: steps.map((x) => x.plan),
          checkedAt: FieldValue.serverTimestamp(),
        });
      } catch (e) {
        console.warn('[standing]', d.id, e.message);
      }
    }
  },
);
// Every 30 minutes: one reminder for a cart left a few hours ago.
exports.cartReminders = onSchedule(
  {
    schedule: 'every 30 minutes',
    timeZone: LOC.timeZone,
    region: 'asia-southeast1',
    maxInstances: 1,
  },
  async () => {
    const now = Date.now();
    const due = await db
      .collection('carts')
      .where('remindAfter', '<=', Timestamp.fromMillis(now))
      .limit(200)
      .get();
    for (const d of due.docs) {
      const c = d.data();
      try {
        // Quiet hours: 9 pm to 9 am the reminder waits.
        const hour = Number(
          new Intl.DateTimeFormat('en-GB', {
            timeZone: LOC.timeZone,
            hour: '2-digit',
            hourCycle: 'h23',
          }).format(new Date(now)),
        );
        if (hour < 9 || hour >= 21) continue;
        if (repeat.cartDue(c, now)) {
          const devices = await devicesOf(d.id);
          if (devices.length) await sendToDevices(devices, repeat.cartPush(Number(c.count)));
        }
        await d.ref.update({
          remindAfter: FieldValue.delete(),
          remindedAt: FieldValue.serverTimestamp(),
        });
      } catch (e) {
        console.warn('[cart reminder]', d.id, e.message);
      }
    }
  },
);

// Notifications turned off on this device.
exports.pushUnregister = onCall(opt, async (req) => {
  const token = push.cleanToken((req.data || {}).token);
  if (!token) throw new HttpsError('invalid-argument', 'Not a notification token.');
  await db.doc(`pushDevices/${push.tokenId(token)}`).delete();
  return {ok: true};
});

// ── Closing an account (functions/account-delete.js) ──
const accountDelete = require('./account-delete.js');
const accountDeps = () => ({
  db,
  auth: admin.auth(),
  bucket: admin.storage().bucket(),
  FieldValue,
});

// A customer closes their own account (My account → Delete my account, in
// the app or on the website). They type DELETE and must have just logged in.
exports.deleteMyAccount = onCall(opt, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Log in first.');
  if ((req.data || {}).confirm !== 'DELETE')
    throw new HttpsError('invalid-argument', 'Type DELETE to confirm.');
  const uid = req.auth.uid;
  const profile = await db.doc(`users/${uid}`).get();
  if (!accountDelete.isCustomerProfile(profile.exists ? profile.data() : null))
    throw new HttpsError(
      'failed-precondition',
      'Staff and admin accounts are closed by an admin (Admin → Staff).',
    );
  if (!accountDelete.signedInRecently(req.auth.token, Math.floor(Date.now() / 1000)))
    throw new HttpsError('unauthenticated', 'For your safety, log in again, then delete.');
  const r = await accountDelete.closeAccount(accountDeps(), uid, 'self');
  console.log('[deleteMyAccount]', uid, r);
  return {ok: true};
});

// Admin → Account deletions: closes the account of a request left on
// /delete-account (after checking it is really the customer, e.g. on WhatsApp).
exports.deleteCustomerAccount = onCall(opt, async (req) => {
  await guard(req);
  const d = req.data || {};
  const uid = accountDelete.uidForPhone(normalizePhone(d.phone));
  if (!uid) throw new HttpsError('invalid-argument', 'Not a mobile number.');
  const requestId = d.requestId ? push.cleanDocId(d.requestId) : '';
  if (d.requestId && !requestId) throw new HttpsError('invalid-argument', 'Unknown request.');
  const profile = await db.doc(`users/${uid}`).get();
  if (!accountDelete.isCustomerProfile(profile.exists ? profile.data() : null))
    throw new HttpsError('failed-precondition', 'This number is a staff account (Admin → Staff).');
  const r = await accountDelete.closeAccount(accountDeps(), uid, req.auth.uid);
  if (requestId)
    await db
      .doc(`deletionRequests/${requestId}`)
      .update({status: 'done', doneAt: FieldValue.serverTimestamp(), doneBy: req.auth.uid})
      .catch(() => {});
  return {ok: true, ...r};
});

// Admin → Notifications: a promotion message to every device that asked for
// them. With dryRun only counts them. At most 10 a day, so shoppers are not
// flooded and keep notifications on.
const CAMPAIGNS_PER_DAY = 10;
exports.sendPromoPush = onCall({...opt, timeoutSeconds: 300}, async (req) => {
  await guard(req);
  const d = req.data || {};
  const audience = db.collection('pushDevices').where('promos', '==', true);
  if (d.dryRun) {
    const c = await audience.count().get();
    return {devices: c.data().count};
  }
  const n = push.cleanCampaign(d);
  if (n.error) throw new HttpsError('invalid-argument', n.error);
  const since = Timestamp.fromMillis(Date.now() - 24 * 3600 * 1000);
  const recent = await db.collection('pushCampaigns').where('at', '>=', since).count().get();
  if (recent.data().count >= CAMPAIGNS_PER_DAY)
    throw new HttpsError(
      'resource-exhausted',
      `At most ${CAMPAIGNS_PER_DAY} promotion messages a day. Try again tomorrow.`,
    );
  const docs = (await audience.get()).docs;
  const result = await sendToDevices(docs, {...n, tag: 'promo', ttl: 3 * 86400});
  await db.collection('pushCampaigns').add({
    ...n,
    ...result,
    by: req.auth.uid,
    at: FieldValue.serverTimestamp(),
  });
  return result;
});
