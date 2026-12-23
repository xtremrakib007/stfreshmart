'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

// Source-level regression checks. These do not replace Firebase Emulator tests;
// they guard the specific validation and transaction patterns against accidental removal.
// Sources are normalized first so the checks do not depend on code formatting.
const {normalizeSource} = require('./source-normalize.js');
const rawSource = require('node:fs').readFileSync(
  require('node:path').join(__dirname, 'index.js'),
  'utf8',
);
const source = normalizeSource(rawSource);

test('checkout rejects duplicate SKU keys that differ only by case', () => {
  assert.match(
    source,
    /const normalizedSkus=new Set\(\);[\s\S]*?sku\.toUpperCase\(\)[\s\S]*?Duplicate product SKU keys are not allowed/,
  );
});

test('checkout rejects malformed SKU document identifiers', () => {
  assert.match(source, /!\s*\/\^\[A-Za-z0-9\._-\]\{1,100\}\$\/\.test\(sku\)/);
});

test('checkout accepts only numeric safe-integer quantities within the limit', () => {
  assert.match(
    source,
    /typeof qty!==\x27number\x27\|\|!Number\.isSafeInteger\(qty\)\|\|qty<1\|\|qty>100000/,
  );
});

test('checkout requires a stable request ID and stores an idempotency fingerprint', () => {
  assert.match(source, /valid checkout request ID is required/);
  assert.match(source, /crypto\.createHash\('sha256'\)[\s\S]*?checkoutRequests/);
  assert.match(source, /saved\.fingerprint!==fingerprint/);
  assert.match(source, /tx\.create\(ref,order\)/);
  assert.match(source, /tx\.create\(requestRef/);
});

test('order status changes require active staff and valid order IDs', () => {
  assert.match(
    source,
    /userSnap\.data\(\)\.active!==true\|\|!\[\x27staff\x27,\x27admin\x27\]\.includes\(userSnap\.data\(\)\.role\)/,
  );
  assert.match(source, /A valid order ID and target status are required/);
});

test('inventory workflow validates SKU, combined quantities, and next stock', () => {
  assert.match(source, /Order contains an invalid product SKU/);
  assert.match(source, /!Number\.isSafeInteger\(combined\)\|\|combined>100000/);
  assert.match(source, /const nextStock=stock\+\(deduct\?-qty:qty\)/);
  assert.match(source, /!Number\.isFinite\(nextStock\)\|\|nextStock<0/);
});

test('order status changes and stock history remain in one transaction', () => {
  assert.match(source, /await db\.runTransaction\(async tx=>\{/);
  assert.match(source, /tx\.update\(orderRef,\{[\s\S]*?status:to/);
  assert.match(source, /tx\.set\(db\.collection\(\x27inventoryHistory\x27\)\.doc\(\)/);
});

test('manual stock adjustments are admin-guarded, bounded, and audited transactionally', () => {
  assert.match(source, /exports\.adjustStock=onCall\(opt,async req=>\{\s*await guard\(req\)/);
  assert.match(source, /Stock change must be a non-zero whole number/);
  assert.match(source, /This adjustment would create invalid or negative stock/);
  assert.match(source, /reason:\x60adjustment: \x24\{data\.reason\.trim\(\)\}\x60/);
  assert.match(source, /tx\.update\(productRef,\{stock:next\}\)[\s\S]*?inventoryHistory/);
});

test('supplier stock receiving is admin-guarded, validates quantities, and audits supplier reference', () => {
  assert.match(source, /exports\.receiveStock=onCall\(opt,async req=>\{\s*await guard\(req\)/);
  assert.match(source, /Received quantity must be a whole number from 1 to 100000/);
  assert.match(source, /Delivery note or invoice reference is required/);
  assert.match(source, /type:'supplier_receipt',supplier,reference,quantity:data\.quantity/);
  assert.match(source, /tx\.update\(productRef,\{stock:next\}\)[\s\S]*?supplier_receipt/);
});

test('physical stock count reconciliation checks stale balances and records variance', () => {
  assert.match(
    source,
    /exports\.reconcileStockCount=onCall\(opt,async req=>\{\s*await guard\(req\)/,
  );
  assert.match(source, /Stock changed since this count was started/);
  assert.match(source, /type:'stock_count',expectedStock:current,countedStock:data\.countedStock/);
  assert.match(source, /variance,reason:\x60stock_count: \x24\{reason\}\x60/);
  assert.match(source, /tx\.update\(productRef,\{stock:data\.countedStock\}\)[\s\S]*?stock_count/);
});

test('supplier directory writes are admin-guarded and validate contact fields', () => {
  assert.match(source, /exports\.saveSupplier=onCall\(opt,async req=>\{\s*await guard\(req\)/);
  assert.match(source, /Supplier name is required/);
  assert.match(source, /Enter a valid supplier email address/);
  assert.match(source, /Supplier ID is invalid/);
  assert.match(source, /updatedBy:req\.auth\.uid/);
});

test('checkout App Check enforcement is opt-in through an explicit environment flag', () => {
  assert.match(
    source,
    /const checkoutAppCheckEnforced=process\.env\.ENFORCE_CHECKOUT_APP_CHECK==='true'/,
  );
  assert.match(source, /onCall\(\{\.\.\.opt,enforceAppCheck:checkoutAppCheckEnforced\}/);
});

test('private product migration preserves existing staff prices and removes legacy public price fields', () => {
  assert.match(source, /exports\.migratePrivateProductFields=onCall/);
  assert.match(source, /db\.getAll\(\.\.\.staffRefs\)/);
  assert.match(source, /!existingStaffPrices\[i\]\.exists&&Number\.isFinite\(legacyPrice\)/);
  assert.match(source, /remove\.staffPrice=FieldValue\.delete\(\)/);
  assert.match(source, /staffPricesMigrated/);
});

test('staff deactivation cannot remove the last active admin and serializes concurrent changes', () => {
  assert.match(source, /const adminAccessLockRef=db\.doc\('settings\/adminAccessLock'\)/);
  assert.match(
    source,
    /await db\.runTransaction\(async tx=>\{[\s\S]*?tx\.get\(db\.collection\('users'\)\.where\('role','==','admin'\)\.where\('active','==',true\)\)/,
  );
  assert.match(source, /admins\.size<=1[\s\S]*?The last active admin cannot be deactivated/);
  assert.match(source, /tx\.set\(adminAccessLockRef/);
  assert.match(source, /Failed to restore staff profile after Auth status update failure/);
});

test('order status changes create an append-only audit record in the stock transaction', () => {
  assert.match(
    source,
    /tx\.set\(db\.collection\('orderStatusHistory'\)\.doc\(\),\{[\s\S]*?orderId,from:order\.status,to,changedBy:req\.auth\.uid,actorRole:userSnap\.data\(\)\.role,[\s\S]*?at:FieldValue\.serverTimestamp\(\)/,
  );
  assert.match(source, /tx\.update\(orderRef,\{[\s\S]*?status:to[\s\S]*?orderStatusHistory/);
});

test('checkout reserves stock in the same transaction as idempotent order creation', () => {
  assert.match(
    source,
    /stockReserved:true,stockDeducted:false,reservationExpiresAt:Timestamp\.fromMillis/,
  );
  assert.match(rawSource, /Re-read every product inside the idempotency transaction/);
  assert.match(
    source,
    /const reservationSnaps=await Promise\.all\(reservationRefs\.map\(productRef=>tx\.get\(productRef\)\)\)/,
  );
  assert.match(source, /tx\.update\(reservation\.ref,\{stock:reservation\.to\}\)/);
  assert.match(source, /type:'order_reservation',orderId:ref\.id/);
  assert.match(source, /tx\.create\(ref,order\)[\s\S]*?tx\.create\(requestRef/);
});

test('acceptance consumes reserved stock without double deduction and cancellation releases it', () => {
  assert.match(
    source,
    /const consumeReservation=to==='Accepted'&&order\.stockReserved===true&&!order\.stockDeducted/,
  );
  assert.match(
    source,
    /const restore=to==='Cancelled'&&\(order\.stockReserved===true\|\|order\.stockDeducted===true\)/,
  );
  assert.match(
    source,
    /deduct\|\|consumeReservation\?\{stockDeducted:true,stockReserved:false,reservationExpiresAt:FieldValue\.delete\(\)\}/,
  );
  assert.match(
    source,
    /restore\?\{stockDeducted:false,stockReserved:false,reservationExpiresAt:FieldValue\.delete\(\)\}/,
  );
});

test('expired pending reservations are transactionally released with inventory and status audit records', () => {
  assert.match(source, /exports\.expireStockReservations=onSchedule/);
  assert.match(source, /\.where\('reservationExpiresAt','<=',now\)/);
  assert.match(source, /order\.status!=='Pending'\|\|order\.stockReserved!==true/);
  assert.match(source, /type:'reservation_release',orderId:orderRef\.id/);
  assert.match(source, /reason:'reservation_expired'/);
});

test('private price migration supports a read-only preview with migration counts', () => {
  assert.match(source, /const dryRun=req\.data\?\.dryRun===true/);
  assert.match(
    source,
    /privateFieldsFound,legacyStaffPricesFound,existingPrivateDocs,existingStaffPriceDocs/,
  );
  assert.match(source, /dryRun\?'Read-only preview completed\. No documents were changed\.'/);
  assert.match(source, /if\(!dryRun&&batchHasWrites\)await batch\.commit\(\)/);
});

test('STSB auto-login: one-time, expiring tickets; catalogue or staff only; switched-off accounts stay off', () => {
  const fs = require('node:fs'),
    path = require('node:path');
  const src = normalizeSource(fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8'));
  const fn = src.slice(src.indexOf('exports.redeemSsoTicket'));
  assert.match(fn, /\/\^\[a-f0-9\]\{64\}\$\/\.test\(ticket\)/);
  assert.match(fn, /tx\.delete\(ref\)/, 'ticket deleted when used');
  assert.match(fn, /Number\(t\.expiresAtMs\)>Date\.now\(\)/, 'expired tickets refused');
  assert.match(fn, /if\(d\.active!==true\)throw/, 'a switched-off account is not logged in');
  assert.match(fn, /role:ssoRole,active:true,source:'stsb'/);
  assert.match(
    fn,
    /const ssoRole=\['admin','super_admin'\]\.includes\(stsbRole\)\?'staff':'catalogue';/,
    'reps get the catalogue role',
  );
  assert.doesNotMatch(fn, /role:'admin'/, 'never made an admin');
  const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
  assert.doesNotMatch(rules, /ssoTickets|document=\*\*/, 'browsers cannot read tickets');
  const hosting = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase.json'), 'utf8'))
    .hosting.headers[0].headers;
  const csp = hosting.find((h) => h.key === 'Content-Security-Policy');
  assert.match(
    csp.value,
    /frame-ancestors 'self' https:\/\/\*\.stfreshmart\.my https:\/\/stfm-sales\.web\.app/,
  );
  assert.ok(
    !hosting.some((h) => h.key === 'X-Frame-Options'),
    'X-Frame-Options would block the app',
  );
});

test('My account shows only the STSB customer portal, only to set-up customers; catalogue users get no admin link', () => {
  const fs = require('node:fs'),
    path = require('node:path');
  const store = normalizeSource(
    fs.readFileSync(path.join(__dirname, '..', 'src/lib/store.tsx'), 'utf8'),
  );
  assert.match(
    store,
    /const PORTAL_RE=\/\^https:\\\/\\\/\(sales\\\.stfreshmart\\\.my\|stfm-sales\\\.web\\\.app\)\\\/customer\\\?t=\[a-f0-9\]\{32\}\$\/;/,
  );
  assert.match(store, /d\.role==='customer'&&d\.mustChangePassword!==true&&PORTAL_RE\.test/);
  const nav = normalizeSource(
    fs.readFileSync(path.join(__dirname, '..', 'src/app/nav.tsx'), 'utf8'),
  );
  assert.match(nav, /\(role==='admin'\|\|role==='staff'\)&&\(?<Link href="\/admin"/);
  assert.match(nav, /member&&portalUrl&&\(?<Link href="\/account"/);
});

test('checkout pings the ERP after the order is saved, without failing on errors', () => {
  const checkout = source.slice(
    source.indexOf('exports.createOrder='),
    source.indexOf('async function pingErp'),
  );
  assert.match(
    checkout,
    /tx\.create\(requestRef[\s\S]*?\}\);\s*await pingErp\(\);\s*(if\(memberUid\)await rememberPurchase\(memberUid,result\.lines\);)?\s*(await countSales\(result\.lines\);)?\s*(if\(payment\.method==='online'[\s\S]*?)?return result;?\}/,
  );
  const ping = source.slice(source.indexOf('async function pingErp'));
  assert.match(ping, /AbortSignal\.timeout\(3000\)/);
  assert.match(ping, /catch\(e\)\{console\.warn/);
  assert.doesNotMatch(ping.slice(0, ping.indexOf('\n}')), /body:/, 'the ping sends no order data');
});

test('checkout prices come from the shared rule, re-checked inside the transaction', () => {
  assert.match(source, /const pricing=require\('\.\/pricing\.js'\)/);
  // Customer type is decided on the server: wholesale only from the account record
  // that trusted functions write (users rules deny client writes).
  // A business that signed up on the shop pays visitor prices until staff approve it.
  assert.match(
    source,
    /tier=u\.signupPending===true\?'visitor':u\.priceTier==='wholesale'\?'wholesale':'member'/,
  );
  assert.match(source, /tier==='wholesale'\?get\(db\.doc\(`wholesalePrices\/\$\{sku\}`\)\):null/);
  assert.match(
    source,
    /await priceLists\(\(r\)=>tx\.get\(r\),sku,tier,outletId\)|await priceLists\(r=>tx\.get\(r\),sku,tier,outletId\)/,
  );
  // The customer's own ERP price list: only for logged-in customers, from
  // the outlet on their (server-written) account, and only the doc for it.
  assert.match(source, /if\(tier!=='visitor'\)outletId=String\(u\.erpOutletId\|\|''\)/);
  assert.match(source, /customer:c&&String\(c\.outletId\)===String\(outletId\)\?c:null/);
  assert.match(source, /currentPrice!==line\.price/);
  assert.doesNotMatch(source, /priceSlabs/, 'no second copy of the slab rule');
});

test('carton lines take and return stock in pieces', () => {
  assert.match(source, /is not sold by the carton/);
  assert.match(source, /const pieces=pricing\.piecesFor\(p,unit,qty\)/);
  assert.match(source, /pricing\.piecesFor\(current,unit,line\.qty\)!==line\.pieces/);
  assert.match(
    source,
    /function linePieces\(item\)\{return item&&item\.byCarton===true\?Number\(item\.pieces\):Number\(item&&item\.qty\)/,
  );
  // Accepting/cancelling and expiring reservations both count pieces.
  assert.equal((source.match(/qty=linePieces\(item\)/g) || []).length, 2);
});

test('a photo the shop gives an ERP product is sent to the ERP; the ERP sync is not', () => {
  const {photoForErp} = require('./photo.js');
  const base = {erpManaged: true, erpProductId: 'p1', imageUrl: '', erpSyncedAt: 'a'};
  assert.equal(photoForErp(base, {...base, imageUrl: 'https://img/x.jpg'}), true);
  assert.equal(
    photoForErp(base, {...base, imageUrl: 'https://img/x.jpg', erpSyncedAt: 'b'}),
    false,
    'written by the ERP sync',
  );
  assert.equal(photoForErp(base, {...base, erpManaged: false, imageUrl: 'https://i'}), false);
  assert.equal(photoForErp(base, {...base, imageUrl: ''}), false, 'removing a photo is not sent');
  assert.equal(photoForErp(base, {...base, imageUrl: 'data:image/png;base64,x'}), false);
  const same = {...base, imageUrl: 'https://img/x.jpg'};
  assert.equal(photoForErp(same, {...same, photoForErp: true}), false, 'its own flag write');
  assert.match(source, /exports\.productPhotoChanged=onDocumentUpdated/);
});

test('delivery rules: minimum order, delivery days and cut-off; nothing until set', () => {
  const D = require('./delivery.js');
  const none = D.deliveryConfig({});
  assert.deepEqual(none, {minOrder: 0, days: [], cutoffHour: 16});
  assert.equal(
    D.checkOrder(none, {
      method: 'STANDARD DELIVERY',
      total: 1,
      date: '2000-01-01',
      today: '2026-11-22',
      hour: 9,
    }),
    '',
  );
  const c = D.deliveryConfig({minOrder: '300', deliveryDays: [5, 1, 3, 3, 9], cutoffHour: 16});
  assert.deepEqual(c.days, [1, 3, 5]);
  // Sunday 22 Nov 2026: before the cut-off Monday, after it Wednesday
  assert.equal(D.earliestDelivery(c, '2026-11-22', 15), '2026-11-23');
  assert.equal(D.earliestDelivery(c, '2026-11-22', 16), '2026-11-25');
  assert.deepEqual(D.deliveryDates(c, '2026-11-22', 9, 3), [
    '2026-11-23',
    '2026-11-25',
    '2026-11-27',
  ]);
  const o = {today: '2026-11-22', hour: 9, currency: 'RM'};
  assert.match(
    D.checkOrder(c, {...o, method: 'standard', total: 250, date: '2026-11-23'}),
    /Add RM50\.00 more/,
  );
  assert.equal(D.checkOrder(c, {...o, method: 'SELF PICKUP', total: 1}), '', 'pickup');
  assert.match(
    D.checkOrder(c, {...o, method: 'standard', total: 300, date: '2026-11-24'}),
    /We deliver on Mon, Wed, Fri/,
  );
  assert.equal(
    D.checkOrder(c, {...o, method: 'URGENT DELIVERY', total: 300, date: '2026-11-24'}),
    '',
    'urgent: any day',
  );
  assert.match(
    D.checkOrder(c, {...o, hour: 17, method: 'standard', total: 300, date: '2026-11-23'}),
    /earliest delivery date is 2026-11-25/,
  );
  assert.match(source, /deliveryRules\.checkOrder\(/, 'checkout enforces them');
  assert.match(source, /if\(memberUid\)await rememberPurchase\(memberUid,result\.lines\);/);
});

test('functions use a share of a CPU, so a deploy stays inside the regional CPU quota', () => {
  const fns = require('./index.js');
  for (const name of ['createOrder', 'trackOrder', 'orderProblemPush', 'orderCreditRelease']) {
    const e = fns[name].__endpoint;
    assert.equal(e.cpu, 'gcf_gen1', `${name}: 1st gen share of a CPU`);
    assert.ok(e.maxInstances > 0 && e.maxInstances <= 10, `${name}: at most 10 copies`);
    assert.deepEqual(e.region, ['asia-southeast1']);
  }
});
