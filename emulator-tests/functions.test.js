'use strict';
const {test, beforeEach, describe} = require('node:test');
const assert = require('node:assert/strict');
const {admin, db, auth, resetEmulators, createUser, call} = require('./helpers');

const pickup = {date: '2026-11-01', time: '10:00', collector: 'Ali'};
const customer = {name: 'Test Customer', phone: '0123456789', company: ''};
let requestSeq = 0;
// Each guest order gets its own phone number: guests are limited to a few orders an hour per number.
const orderData = (items, extra = {}) => {
  const n = ++requestSeq;
  return {
    requestId: `emulator-checkout-request-${n}`,
    customer: {...customer, phone: '01' + String(20000000 + n)},
    method: 'SELF PICKUP',
    delivery: pickup,
    items,
    ...extra,
  };
};

let adminToken, staffToken, inactiveStaffToken, inactiveAdminToken, customerToken;

beforeEach(async () => {
  await resetEmulators();
  adminToken = await createUser('admin', {role: 'admin', active: true});
  staffToken = await createUser('staff', {role: 'staff', active: true});
  inactiveStaffToken = await createUser('inactiveStaff', {role: 'staff', active: false});
  inactiveAdminToken = await createUser('inactiveAdmin', {role: 'admin', active: false});
  customerToken = await createUser('customer');
  await db.doc('products/RICE5').set({
    name: 'Rice 5kg',
    unit: 'BAG',
    status: 'active',
    retailPrice: 20,
    stock: 50,
    priceSlabs: [
      {minQty: 10, price: 18},
      {minQty: 30, price: 16},
    ],
  });
  await db
    .doc('products/OIL1')
    .set({name: 'Oil 1L', unit: 'BTL', status: 'active', retailPrice: 8, promoPrice: 7, stock: 5});
  await db
    .doc('products/HIDDEN')
    .set({name: 'Hidden', status: 'inactive', retailPrice: 5, stock: 100});
  await db.doc('staffPrices/RICE5').set({price: 15});
});

const errorStatus = (r) => r.error && r.error.status;
const stock = async (sku) => (await db.doc(`products/${sku}`).get()).data().stock;

describe('createOrder', () => {
  test('prices guest orders on the server and ignores client-supplied totals', async () => {
    const r = await call(
      'createOrder',
      orderData({RICE5: 2, OIL1: 1}, {total: 0, prices: {RICE5: 0}}),
    );
    assert.equal(r.result.total, 2 * 20 + 7);
    const order = (await db.doc(`orders/${r.result.orderId}`).get()).data();
    assert.equal(order.total, 47);
    assert.equal(order.status, 'Pending');
    assert.equal(order.placedBy, 'customer');
    assert.deepEqual(
      order.items.map((i) => [i.sku, i.qty, i.price]),
      [
        ['RICE5', 2, 20],
        ['OIL1', 1, 7],
      ],
    );
  });

  test('returns the original order for a repeated checkout request ID', async () => {
    const data = orderData({RICE5: 2}, {requestId: 'same-checkout-request-id-0001'});
    const first = await call('createOrder', data);
    const retry = await call('createOrder', data);
    assert.equal(retry.result.orderId, first.result.orderId);
    assert.equal(retry.result.total, first.result.total);
    assert.equal((await db.collection('orders').get()).size, 1);
  });

  test('returns the original order on retry even after stock becomes unavailable', async () => {
    const data = orderData({OIL1: 4}, {requestId: 'retry-after-stock-change-0001'});
    const first = await call('createOrder', data);
    await db.doc('products/OIL1').update({stock: 0, status: 'inactive'});
    const retry = await call('createOrder', data);
    assert.equal(retry.result.orderId, first.result.orderId);
    assert.equal(retry.result.total, first.result.total);
    assert.equal((await db.collection('orders').get()).size, 1);
  });

  test('concurrent retries with the same checkout request ID create one order', async () => {
    const data = orderData({RICE5: 2}, {requestId: 'parallel-checkout-request-0001'});
    const [a, b] = await Promise.all([call('createOrder', data), call('createOrder', data)]);
    assert.equal(a.result.orderId, b.result.orderId);
    assert.equal((await db.collection('orders').get()).size, 1);
    assert.equal((await db.collection('checkoutRequests').get()).size, 1);
  });

  test('rejects reuse of a checkout request ID with changed order details', async () => {
    const requestId = 'changed-payload-checkout-0001';
    const first = await call('createOrder', orderData({RICE5: 2}, {requestId}));
    const changed = await call('createOrder', orderData({RICE5: 3}, {requestId}));
    assert.equal(errorStatus(changed), 'FAILED_PRECONDITION');
    assert.equal((await db.collection('orders').get()).size, 1);
    assert.equal(first.result.total, 40);
  });

  test('rejects missing or malformed checkout request IDs', async () => {
    const missing = orderData({RICE5: 1});
    delete missing.requestId;
    assert.equal(errorStatus(await call('createOrder', missing)), 'INVALID_ARGUMENT');
    assert.equal(
      errorStatus(await call('createOrder', orderData({RICE5: 1}, {requestId: 'short'}))),
      'INVALID_ARGUMENT',
    );
  });

  test('applies the highest matching quantity price slab', async () => {
    assert.equal((await call('createOrder', orderData({RICE5: 10}))).result.total, 180);
    assert.equal((await call('createOrder', orderData({RICE5: 30}))).result.total, 480);
  });

  test('uses staff prices only for active staff', async () => {
    assert.equal((await call('createOrder', orderData({RICE5: 2}), staffToken)).result.total, 30);
    assert.equal(
      (await call('createOrder', orderData({RICE5: 2}), inactiveStaffToken)).result.total,
      40,
    );
    assert.equal(
      (await call('createOrder', orderData({RICE5: 2}), customerToken)).result.total,
      40,
    );
  });

  describe('cartons and customer types', () => {
    let memberToken, wholesaleToken;
    beforeEach(async () => {
      // 1 CTN = 12 BTL. Visitor RM5/btl, RM55/ctn, 3+ ctn @ RM50.
      await db.doc('products/SODA').set({
        name: 'Soda',
        unit: 'BTL',
        status: 'active',
        retailPrice: 5,
        stock: 100,
        ctnSize: 12,
        ctnPrice: 55,
        priceSlabs: [{unit: 'CTN', minQty: 3, price: 50}],
      });
      await db.doc('memberPrices/SODA').set({price: 4.8, ctnPrice: 54, setInShop: false});
      await db.doc('wholesalePrices/SODA').set({
        price: 4.5,
        ctnPrice: 48,
        slabs: [{unit: 'CTN', minQty: 5, price: 45}],
        setInShop: false,
      });
      memberToken = await createUser('member', {
        role: 'customer',
        active: true,
        priceTier: 'member',
      });
      wholesaleToken = await createUser('wholesale', {
        role: 'customer',
        active: true,
        priceTier: 'wholesale',
      });
    });

    test('a carton line is priced per carton and reserves its pieces', async () => {
      const r = await call('createOrder', orderData({SODA: 2}, {cartons: {SODA: 3}}));
      assert.equal(r.result.total, 2 * 5 + 3 * 50);
      assert.equal(await stock('SODA'), 100 - 2 - 36);
      const order = (await db.doc(`orders/${r.result.orderId}`).get()).data();
      assert.deepEqual(
        order.items.map((i) => [i.unit, i.qty, i.price, i.byCarton || false, i.pieces || null]),
        [
          ['BTL', 2, 5, false, null],
          ['CTN', 3, 50, true, 36],
        ],
      );
    });

    test('cartons only for products sold by the carton; stock counted in pieces', async () => {
      assert.equal(
        errorStatus(await call('createOrder', orderData({}, {cartons: {RICE5: 1}}))),
        'FAILED_PRECONDITION',
      );
      // 9 cartons = 108 pieces > 100 in stock.
      assert.equal(
        errorStatus(await call('createOrder', orderData({}, {cartons: {SODA: 9}}))),
        'FAILED_PRECONDITION',
      );
      // 8 cartons (96) + 5 pieces = 101 > 100.
      assert.equal(
        errorStatus(await call('createOrder', orderData({SODA: 5}, {cartons: {SODA: 8}}))),
        'FAILED_PRECONDITION',
      );
      assert.equal(await stock('SODA'), 100);
      assert.equal(
        errorStatus(await call('createOrder', orderData({}, {cartons: []}))),
        'INVALID_ARGUMENT',
      );
      assert.equal(errorStatus(await call('createOrder', orderData({}))), 'INVALID_ARGUMENT');
    });

    test('members and wholesale customers pay the lowest of their price lists', async () => {
      await db.doc('products/SODA').update({stock: 10000}); // several orders below
      const total = async (token, items, cartons) => {
        const r = await call('createOrder', orderData(items, {cartons}), token);
        assert.ok(r.result, JSON.stringify(r.error));
        return r.result.total;
      };
      assert.equal(await total(undefined, {SODA: 1}, {SODA: 1}), 5 + 55);
      assert.equal(await total(memberToken, {SODA: 1}, {SODA: 1}), 4.8 + 54);
      assert.equal(
        await total(memberToken, {}, {SODA: 3}),
        3 * 50,
        'visitor slab beats member price',
      );
      assert.equal(await total(wholesaleToken, {SODA: 1}, {SODA: 1}), 4.5 + 48);
      assert.equal(await total(wholesaleToken, {}, {SODA: 5}), 5 * 45);
      // A customer account without priceTier (made before this change) is a member.
      const oldToken = await createUser('oldCust', {role: 'customer', active: true});
      assert.equal(await total(oldToken, {SODA: 1}), 4.8);
      // Staff: staff price, carton = staff price × carton size.
      await db.doc('staffPrices/SODA').set({price: 4});
      assert.equal(await total(staffToken, {SODA: 1}, {SODA: 1}), 4 + 48);
    });

    test("a customer's own ERP price list is charged when lower", async () => {
      await db.doc('products/SODA').update({stock: 10000});
      await db
        .doc('customerPrices/o1__SODA')
        .set({outletId: 'o1', sku: 'SODA', price: 4.2, ctnPrice: 46, listName: 'Gold'});
      // Another outlet's doc under this id never counts
      await db
        .doc('customerPrices/o9__SODA')
        .set({outletId: 'o1', sku: 'SODA', price: 1, ctnPrice: 1});
      const listToken = await createUser('listCust', {
        role: 'customer',
        active: true,
        priceTier: 'member',
        erpOutletId: 'o1',
      });
      const otherToken = await createUser('otherCust', {
        role: 'customer',
        active: true,
        priceTier: 'member',
        erpOutletId: 'o9',
      });
      const total = async (token, items, cartons) => {
        const r = await call('createOrder', orderData(items, {cartons}), token);
        assert.ok(r.result, JSON.stringify(r.error));
        return r.result.total;
      };
      assert.equal(await total(listToken, {SODA: 1}, {SODA: 1}), 4.2 + 46);
      // The visitor slab (3+ ctn @ 50) is not lower than the list's 46
      assert.equal(await total(listToken, {}, {SODA: 3}), 3 * 46);
      assert.equal(await total(otherToken, {SODA: 1}), 4.8, 'not its own doc');
      assert.equal(await total(memberToken, {SODA: 1}), 4.8);
      assert.equal(await total(undefined, {SODA: 1}), 5);
    });

    test('carton-only products refuse single pieces, staff included', async () => {
      await db.doc('products/SODA').update({cartonOnly: true});
      const r = await call('createOrder', orderData({SODA: 2}));
      assert.equal(errorStatus(r), 'FAILED_PRECONDITION');
      assert.match(r.error.message, /sold by the carton only/);
      assert.equal(
        errorStatus(await call('createOrder', orderData({SODA: 2}), staffToken)),
        'FAILED_PRECONDITION',
      );
      assert.equal(
        (await call('createOrder', orderData({}, {cartons: {SODA: 1}}))).result.total,
        55,
      );
      assert.equal(await stock('SODA'), 88);
    });

    test('cancelling a carton order returns its pieces', async () => {
      const r = await call('createOrder', orderData({}, {cartons: {SODA: 2}}), wholesaleToken);
      assert.equal(await stock('SODA'), 76);
      assert.ok(
        (await call('updateOrderStatus', {orderId: r.result.orderId, to: 'Cancelled'}, staffToken))
          .result,
      );
      assert.equal(await stock('SODA'), 100);
    });
  });

  test('concurrent different checkouts cannot reserve more stock than available', async () => {
    const first = orderData({OIL1: 4}, {requestId: 'parallel-stock-reservation-0001'});
    const second = orderData({OIL1: 4}, {requestId: 'parallel-stock-reservation-0002'});
    const results = await Promise.all([call('createOrder', first), call('createOrder', second)]);
    const successes = results.filter((result) => result.result);
    const failures = results.filter((result) => result.error);
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);
    assert.equal(errorStatus(failures[0]), 'FAILED_PRECONDITION');
    assert.equal(await stock('OIL1'), 1);
    assert.equal((await db.collection('orders').get()).size, 1);
    const history = (await db.collection('inventoryHistory').get()).docs.map((doc) => doc.data());
    assert.equal(history.filter((entry) => entry.type === 'order_reservation').length, 1);
  });

  test('expired reservation pagination skips a malformed record and processes later pages', async () => {
    const Timestamp = admin.firestore.Timestamp;
    const expiredAt = Date.now() - 5 * 60 * 1000;
    await db.doc('orders/a-malformed-expired-reservation').set({
      status: 'Pending',
      stockReserved: true,
      stockDeducted: false,
      reservationExpiresAt: Timestamp.fromMillis(expiredAt - 1000),
      items: [{sku: 'OIL1', qty: 'not-a-number'}],
    });
    const batchSize = 400;
    let batch = db.batch();
    for (let i = 0; i < batchSize; i++) {
      batch.set(db.doc(`orders/z-expired-reservation-${String(i).padStart(3, '0')}`), {
        status: 'Pending',
        stockReserved: true,
        stockDeducted: false,
        reservationExpiresAt: Timestamp.fromMillis(expiredAt),
        items: [{sku: 'OIL1', qty: 1}],
      });
      if ((i + 1) % 400 === 0) await batch.commit();
    }
    const response = await fetch(
      'http://127.0.0.1:5001/demo-stfreshmart/asia-southeast1/expireStockReservations-0',
      {method: 'POST'},
    );
    assert.ok(
      response.ok,
      `scheduler invocation returned ${response.status}: ${await response.text()}`,
    );
    const malformed = (await db.doc('orders/a-malformed-expired-reservation').get()).data();
    assert.equal(
      malformed.status,
      'Pending',
      'invalid reservation must not be cancelled or release stock',
    );
    const orders = await db.collection('orders').where('stockReserved', '==', false).get();
    assert.equal(orders.size, batchSize);
    assert.equal(await stock('OIL1'), 5 + batchSize);
    const history = await db
      .collection('inventoryHistory')
      .where('type', '==', 'reservation_release')
      .get();
    assert.equal(history.size, batchSize);
  });

  test('reserves stock atomically when an order is placed', async () => {
    const result = await call('createOrder', orderData({RICE5: 5}));
    assert.equal(await stock('RICE5'), 45);
    const order = (await db.doc(`orders/${result.result.orderId}`).get()).data();
    assert.equal(order.stockReserved, true);
    assert.equal(order.stockDeducted, false);
    assert.ok(order.reservationExpiresAt);
    const history = (await db.collection('inventoryHistory').get()).docs.map((d) => d.data());
    assert.equal(history.length, 1);
    assert.equal(history[0].type, 'order_reservation');
    assert.equal(history[0].sku, 'RICE5');
    assert.equal(history[0].quantity, 5);
  });

  test('customers cannot order inactive products, active staff can', async () => {
    assert.equal(
      errorStatus(await call('createOrder', orderData({HIDDEN: 1}))),
      'FAILED_PRECONDITION',
    );
    assert.ok((await call('createOrder', orderData({HIDDEN: 1}), staffToken)).result);
  });

  test('rejects orders above available stock', async () => {
    assert.equal(
      errorStatus(await call('createOrder', orderData({OIL1: 6}))),
      'FAILED_PRECONDITION',
    );
  });

  test('rejects invalid quantities', async () => {
    for (const qty of ['5', 1.5, 0, -1, 100001, null])
      assert.equal(
        errorStatus(await call('createOrder', orderData({RICE5: qty}))),
        'INVALID_ARGUMENT',
        `qty ${qty}`,
      );
  });

  test('rejects malformed and case-duplicate SKUs', async () => {
    assert.equal(
      errorStatus(await call('createOrder', orderData({'RICE5/../x': 1}))),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(await call('createOrder', orderData({RICE5: 1, rice5: 1}))),
      'INVALID_ARGUMENT',
    );
    assert.equal(errorStatus(await call('createOrder', orderData({}))), 'INVALID_ARGUMENT');
    assert.equal(errorStatus(await call('createOrder', orderData(['RICE5']))), 'INVALID_ARGUMENT');
  });

  test('requires delivery details for the chosen method', async () => {
    assert.equal(
      errorStatus(
        await call('createOrder', {
          customer,
          method: 'SELF PICKUP',
          delivery: {},
          items: {RICE5: 1},
        }),
      ),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(
        await call('createOrder', {
          customer,
          method: 'STANDARD DELIVERY',
          delivery: {date: '2026-11-01'},
          items: {RICE5: 1},
        }),
      ),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(
        await call('createOrder', {
          customer,
          method: 'FREE DELIVERY',
          delivery: pickup,
          items: {RICE5: 1},
        }),
      ),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(
        await call('createOrder', {
          customer: {name: '', phone: '1'},
          method: 'SELF PICKUP',
          delivery: pickup,
          items: {RICE5: 1},
        }),
      ),
      'INVALID_ARGUMENT',
    );
  });
});

describe('updateOrderStatus', () => {
  const placeOrder = async (items) =>
    (await db.collection('orders').add({status: 'Pending', items, total: 0})).id;

  test('rejects signed-out users, customers and inactive staff', async () => {
    const id = await placeOrder([{sku: 'RICE5', qty: 1}]);
    assert.equal(
      errorStatus(await call('updateOrderStatus', {orderId: id, to: 'Accepted'})),
      'UNAUTHENTICATED',
    );
    assert.equal(
      errorStatus(await call('updateOrderStatus', {orderId: id, to: 'Accepted'}, customerToken)),
      'PERMISSION_DENIED',
    );
    assert.equal(
      errorStatus(
        await call('updateOrderStatus', {orderId: id, to: 'Accepted'}, inactiveStaffToken),
      ),
      'PERMISSION_DENIED',
    );
    assert.equal((await db.doc(`orders/${id}`).get()).data().status, 'Pending');
  });

  test('accepting deducts stock and records history; cancelling restores it', async () => {
    const id = await placeOrder([
      {sku: 'RICE5', qty: 3},
      {sku: 'OIL1', qty: 2},
    ]);
    assert.ok((await call('updateOrderStatus', {orderId: id, to: 'Accepted'}, staffToken)).result);
    assert.equal(await stock('RICE5'), 47);
    assert.equal(await stock('OIL1'), 3);
    const order = (await db.doc(`orders/${id}`).get()).data();
    assert.equal(order.status, 'Accepted');
    assert.equal(order.stockDeducted, true);
    const history = (await db.collection('inventoryHistory').get()).docs.map((d) => d.data());
    assert.equal(history.length, 2);
    assert.ok(history.every((h) => h.reason === `order ${id}` && h.changedBy === 'staff'));

    assert.ok((await call('updateOrderStatus', {orderId: id, to: 'Cancelled'}, staffToken)).result);
    assert.equal(await stock('RICE5'), 50);
    assert.equal(await stock('OIL1'), 5);
    assert.equal((await db.doc(`orders/${id}`).get()).data().stockDeducted, false);
  });

  test('each job role makes only its own order steps', async () => {
    const delivery = await createUser('driver1', {
      role: 'staff',
      staffRole: 'delivery',
      active: true,
    });
    const storeman = await createUser('store1', {
      role: 'staff',
      staffRole: 'storeman',
      active: true,
    });
    const sr = await createUser('sr1', {role: 'staff', staffRole: 'sr', active: true});
    const id = await placeOrder([{sku: 'RICE5', qty: 1}]);
    const move = (to, token) => call('updateOrderStatus', {orderId: id, to}, token);
    for (const t of [delivery, storeman, sr])
      assert.equal(errorStatus(await move('Accepted', t)), 'PERMISSION_DENIED');
    assert.ok((await move('Accepted', adminToken)).result);
    assert.equal(errorStatus(await move('Preparing', delivery)), 'PERMISSION_DENIED');
    assert.ok((await move('Preparing', storeman)).result);
    assert.ok((await move('Ready', storeman)).result);
    assert.equal(errorStatus(await move('Out For Delivery', storeman)), 'PERMISSION_DENIED');
    assert.equal(errorStatus(await move('Cancelled', delivery)), 'PERMISSION_DENIED');
    assert.ok((await move('Out For Delivery', delivery)).result);
    assert.ok((await move('Delivered', delivery)).result);
    assert.equal((await db.doc(`orders/${id}`).get()).data().status, 'Delivered');
  });

  test('combines duplicate SKU lines before deducting stock', async () => {
    const id = await placeOrder([
      {sku: 'RICE5', qty: 2},
      {sku: 'rice5', qty: 3},
    ]);
    assert.ok((await call('updateOrderStatus', {orderId: id, to: 'Accepted'}, staffToken)).result);
    assert.equal(await stock('RICE5'), 45);
  });

  test('refuses acceptance without enough stock and changes nothing', async () => {
    const id = await placeOrder([
      {sku: 'RICE5', qty: 2},
      {sku: 'OIL1', qty: 6},
    ]);
    assert.equal(
      errorStatus(await call('updateOrderStatus', {orderId: id, to: 'Accepted'}, staffToken)),
      'FAILED_PRECONDITION',
    );
    assert.equal(await stock('RICE5'), 50);
    assert.equal((await db.doc(`orders/${id}`).get()).data().status, 'Pending');
    assert.equal((await db.collection('inventoryHistory').get()).size, 0);
  });

  test('allows only valid status transitions', async () => {
    const id = await placeOrder([{sku: 'RICE5', qty: 1}]);
    assert.equal(
      errorStatus(await call('updateOrderStatus', {orderId: id, to: 'Delivered'}, staffToken)),
      'FAILED_PRECONDITION',
    );
    for (const to of ['Accepted', 'Preparing', 'Ready', 'Out For Delivery', 'Delivered'])
      assert.ok((await call('updateOrderStatus', {orderId: id, to}, staffToken)).result, to);
    assert.equal(
      errorStatus(await call('updateOrderStatus', {orderId: id, to: 'Cancelled'}, staffToken)),
      'FAILED_PRECONDITION',
    );
    assert.equal(await stock('RICE5'), 49);
  });

  test('rejects invalid order IDs and invalid stored items', async () => {
    assert.equal(
      errorStatus(await call('updateOrderStatus', {orderId: 'a/b', to: 'Accepted'}, staffToken)),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(
        await call('updateOrderStatus', {orderId: 'missing', to: 'Accepted'}, staffToken),
      ),
      'NOT_FOUND',
    );
    const id = await placeOrder([{sku: '../users/admin', qty: 1}]);
    assert.equal(
      errorStatus(await call('updateOrderStatus', {orderId: id, to: 'Accepted'}, staffToken)),
      'FAILED_PRECONDITION',
    );
  });
});

describe('staff management', () => {
  test('only active admins can manage staff', async () => {
    const data = {name: 'New Staff', email: 'new@example.test', role: 'staff'};
    assert.equal(errorStatus(await call('createStaff', data)), 'UNAUTHENTICATED');
    assert.equal(errorStatus(await call('createStaff', data, staffToken)), 'PERMISSION_DENIED');
    assert.equal(
      errorStatus(await call('createStaff', data, inactiveAdminToken)),
      'PERMISSION_DENIED',
    );
    assert.equal(
      errorStatus(await call('setStaffActive', {uid: 'staff', active: false}, staffToken)),
      'PERMISSION_DENIED',
    );
    assert.equal(
      errorStatus(await call('resetStaffPassword', {uid: 'staff'}, staffToken)),
      'PERMISSION_DENIED',
    );
  });

  test('createStaff creates an Auth account, profile and reset link', async () => {
    const r = await call(
      'createStaff',
      {name: ' New Staff ', email: ' NEW@Example.test ', role: 'staff'},
      adminToken,
    );
    assert.ok(r.result.link);
    const profile = (await db.doc(`users/${r.result.uid}`).get()).data();
    assert.equal(profile.email, 'new@example.test');
    assert.equal(profile.name, 'New Staff');
    assert.equal(profile.active, true);
    assert.equal((await auth.getUser(r.result.uid)).email, 'new@example.test');
  });

  test('createStaff validates input and rejects existing emails', async () => {
    for (const data of [
      {name: '', email: 'a@b.co', role: 'staff'},
      {name: 'A', email: 'not-an-email', role: 'staff'},
      {name: 'A', email: 'a@b.co', role: 'customer'},
    ])
      assert.equal(errorStatus(await call('createStaff', data, adminToken)), 'INVALID_ARGUMENT');
    const before = (await db.collection('users').get()).size;
    assert.equal(
      errorStatus(
        await call(
          'createStaff',
          {name: 'Dup', email: 'staff@example.test', role: 'staff'},
          adminToken,
        ),
      ),
      'ALREADY_EXISTS',
    );
    assert.equal((await db.collection('users').get()).size, before);
  });

  test('setStaffActive updates both Auth and the profile', async () => {
    assert.ok((await call('setStaffActive', {uid: 'staff', active: false}, adminToken)).result);
    assert.equal((await auth.getUser('staff')).disabled, true);
    assert.equal((await db.doc('users/staff').get()).data().active, false);
  });

  test('setStaffActive rejects self-changes, bad input and non-staff accounts', async () => {
    assert.equal(
      errorStatus(await call('setStaffActive', {uid: 'admin', active: false}, adminToken)),
      'FAILED_PRECONDITION',
    );
    assert.equal(
      errorStatus(await call('setStaffActive', {uid: 'staff', active: 'false'}, adminToken)),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(await call('setStaffActive', {uid: 'customer', active: false}, adminToken)),
      'NOT_FOUND',
    );
    assert.equal((await auth.getUser('customer')).disabled, false);
  });

  test('resetStaffPassword works only for staff accounts', async () => {
    assert.ok((await call('resetStaffPassword', {uid: 'staff'}, adminToken)).result.link);
    assert.equal(
      errorStatus(await call('resetStaffPassword', {uid: 'customer'}, adminToken)),
      'NOT_FOUND',
    );
    assert.equal(
      errorStatus(await call('resetStaffPassword', {uid: ''}, adminToken)),
      'INVALID_ARGUMENT',
    );
  });
});

describe('migratePrivateProductFields', () => {
  test('is admin-only', async () => {
    assert.equal(
      errorStatus(await call('migratePrivateProductFields', {}, staffToken)),
      'PERMISSION_DENIED',
    );
  });

  test('moves private fields across batches and is safe to rerun', async () => {
    const writer = db.bulkWriter();
    for (let i = 0; i < 450; i++)
      writer.set(db.doc(`products/LEGACY${i}`), {
        name: `Legacy ${i}`,
        status: 'active',
        stock: 1,
        purchasePrice: i,
        minPricePcs: i + 1,
      });
    await writer.close();
    await db.doc('productPrivate/LEGACY0').set({minPriceCtn: 99});

    const r = await call('migratePrivateProductFields', {}, adminToken);
    assert.equal(r.result.migrated, 450);
    const product = (await db.doc('products/LEGACY449').get()).data();
    assert.equal(product.purchasePrice, undefined);
    assert.equal(product.minPricePcs, undefined);
    assert.deepEqual((await db.doc('productPrivate/LEGACY449').get()).data(), {
      purchasePrice: 449,
      minPricePcs: 450,
    });
    assert.deepEqual((await db.doc('productPrivate/LEGACY0').get()).data(), {
      purchasePrice: 0,
      minPricePcs: 1,
      minPriceCtn: 99,
    });

    assert.equal((await call('migratePrivateProductFields', {}, adminToken)).result.migrated, 0);
  });
});

describe('adjustStock', () => {
  test('only active admins can adjust stock', async () => {
    assert.equal(
      errorStatus(
        await call(
          'adjustStock',
          {sku: 'RICE5', delta: 2, reason: 'delivery received'},
          staffToken,
        ),
      ),
      'PERMISSION_DENIED',
    );
    assert.equal(
      errorStatus(
        await call(
          'adjustStock',
          {sku: 'RICE5', delta: 2, reason: 'delivery received'},
          customerToken,
        ),
      ),
      'PERMISSION_DENIED',
    );
    assert.equal(
      errorStatus(
        await call(
          'adjustStock',
          {sku: 'RICE5', delta: 2, reason: 'delivery received'},
          inactiveAdminToken,
        ),
      ),
      'PERMISSION_DENIED',
    );
    assert.equal(await stock('RICE5'), 50);
  });

  test('adjusts stock and writes audit history atomically', async () => {
    const r = await call(
      'adjustStock',
      {sku: ' rice5 ', delta: 7, reason: 'Supplier delivery PO-104'},
      adminToken,
    );
    assert.deepEqual(r.result, {sku: 'RICE5', from: 50, to: 57});
    assert.equal(await stock('RICE5'), 57);
    const rows = (await db.collection('inventoryHistory').get()).docs.map((d) => d.data());
    assert.equal(rows.length, 1);
    assert.equal(rows[0].sku, 'RICE5');
    assert.equal(rows[0].from, 50);
    assert.equal(rows[0].to, 57);
    assert.equal(rows[0].reason, 'adjustment: Supplier delivery PO-104');
    assert.equal(rows[0].changedBy, 'admin');
    assert.ok(rows[0].at);
  });

  test('rejects invalid changes, missing products and negative resulting stock', async () => {
    for (const data of [
      {sku: 'RICE5', delta: 0, reason: 'count'},
      {sku: 'RICE5', delta: 1.5, reason: 'count'},
      {sku: 'RICE5', delta: 100001, reason: 'count'},
      {sku: 'RICE5', delta: 1, reason: ''},
      {sku: '../RICE5', delta: 1, reason: 'count'},
      {sku: 'MISSING', delta: 1, reason: 'count'},
    ]) {
      const r = await call('adjustStock', data, adminToken);
      assert.ok(r.error, JSON.stringify(data));
    }
    assert.equal(
      errorStatus(
        await call('adjustStock', {sku: 'OIL1', delta: -6, reason: 'count correction'}, adminToken),
      ),
      'FAILED_PRECONDITION',
    );
    assert.equal(await stock('OIL1'), 5);
    assert.equal((await db.collection('inventoryHistory').get()).size, 0);
  });
});

describe('receiveStock', () => {
  test('only active admins can record supplier deliveries', async () => {
    const data = {sku: 'RICE5', quantity: 4, supplier: 'Supplier Sdn Bhd', reference: 'DN-204'};
    assert.equal(errorStatus(await call('receiveStock', data, staffToken)), 'PERMISSION_DENIED');
    assert.equal(errorStatus(await call('receiveStock', data, customerToken)), 'PERMISSION_DENIED');
    assert.equal(
      errorStatus(await call('receiveStock', data, inactiveAdminToken)),
      'PERMISSION_DENIED',
    );
    assert.equal(await stock('RICE5'), 50);
    assert.equal((await db.collection('inventoryHistory').get()).size, 0);
  });

  test('receives stock and records supplier, reference and admin atomically', async () => {
    const r = await call(
      'receiveStock',
      {sku: ' rice5 ', quantity: 4, supplier: ' Supplier Sdn Bhd ', reference: ' DN-204 '},
      adminToken,
    );
    assert.deepEqual(r.result, {
      sku: 'RICE5',
      from: 50,
      to: 54,
      quantity: 4,
      supplier: 'Supplier Sdn Bhd',
      reference: 'DN-204',
    });
    assert.equal(await stock('RICE5'), 54);
    const rows = (await db.collection('inventoryHistory').get()).docs.map((d) => d.data());
    assert.equal(rows.length, 1);
    assert.equal(rows[0].type, 'supplier_receipt');
    assert.equal(rows[0].supplier, 'Supplier Sdn Bhd');
    assert.equal(rows[0].reference, 'DN-204');
    assert.equal(rows[0].quantity, 4);
    assert.equal(rows[0].changedBy, 'admin');
    assert.ok(rows[0].at);
  });

  test('rejects invalid receipt details and missing products without changing stock', async () => {
    for (const data of [
      {sku: 'RICE5', quantity: 0, supplier: 'Supplier', reference: 'DN-1'},
      {sku: 'RICE5', quantity: 1.5, supplier: 'Supplier', reference: 'DN-1'},
      {sku: 'RICE5', quantity: 100001, supplier: 'Supplier', reference: 'DN-1'},
      {sku: 'RICE5', quantity: 1, supplier: '', reference: 'DN-1'},
      {sku: 'RICE5', quantity: 1, supplier: 'Supplier', reference: ''},
      {sku: '../RICE5', quantity: 1, supplier: 'Supplier', reference: 'DN-1'},
      {sku: 'MISSING', quantity: 1, supplier: 'Supplier', reference: 'DN-1'},
    ])
      assert.ok((await call('receiveStock', data, adminToken)).error, JSON.stringify(data));
    assert.equal(await stock('RICE5'), 50);
    assert.equal((await db.collection('inventoryHistory').get()).size, 0);
  });
});

describe('reconcileStockCount', () => {
  test('only active admins can reconcile physical counts', async () => {
    const data = {sku: 'RICE5', expectedStock: 50, countedStock: 47, reason: 'Weekly stock count'};
    assert.equal(
      errorStatus(await call('reconcileStockCount', data, staffToken)),
      'PERMISSION_DENIED',
    );
    assert.equal(
      errorStatus(await call('reconcileStockCount', data, customerToken)),
      'PERMISSION_DENIED',
    );
    assert.equal(
      errorStatus(await call('reconcileStockCount', data, inactiveAdminToken)),
      'PERMISSION_DENIED',
    );
    assert.equal(await stock('RICE5'), 50);
    assert.equal((await db.collection('inventoryHistory').get()).size, 0);
  });

  test('reconciles physical stock and audits variance atomically', async () => {
    const r = await call(
      'reconcileStockCount',
      {sku: ' rice5 ', expectedStock: 50, countedStock: 47, reason: ' Weekly count aisle A '},
      adminToken,
    );
    assert.deepEqual(r.result, {sku: 'RICE5', from: 50, to: 47, variance: -3});
    assert.equal(await stock('RICE5'), 47);
    const rows = (await db.collection('inventoryHistory').get()).docs.map((d) => d.data());
    assert.equal(rows.length, 1);
    assert.equal(rows[0].type, 'stock_count');
    assert.equal(rows[0].from, 50);
    assert.equal(rows[0].to, 47);
    assert.equal(rows[0].variance, -3);
    assert.equal(rows[0].expectedStock, 50);
    assert.equal(rows[0].countedStock, 47);
    assert.equal(rows[0].reason, 'stock_count: Weekly count aisle A');
    assert.equal(rows[0].changedBy, 'admin');
    assert.ok(rows[0].at);
  });

  test('rejects stale counts, invalid values and missing products without changing stock', async () => {
    await db.doc('products/RICE5').update({stock: 51});
    const stale = await call(
      'reconcileStockCount',
      {sku: 'RICE5', expectedStock: 50, countedStock: 47, reason: 'count'},
      adminToken,
    );
    assert.equal(errorStatus(stale), 'FAILED_PRECONDITION');
    for (const data of [
      {sku: 'RICE5', expectedStock: -1, countedStock: 47, reason: 'count'},
      {sku: 'RICE5', expectedStock: 51, countedStock: -1, reason: 'count'},
      {sku: 'RICE5', expectedStock: 51, countedStock: 1.5, reason: 'count'},
      {sku: 'RICE5', expectedStock: 51, countedStock: 47, reason: ''},
      {sku: '../RICE5', expectedStock: 51, countedStock: 47, reason: 'count'},
      {sku: 'MISSING', expectedStock: 0, countedStock: 0, reason: 'count'},
    ])
      assert.ok((await call('reconcileStockCount', data, adminToken)).error, JSON.stringify(data));
    assert.equal(await stock('RICE5'), 51);
    assert.equal((await db.collection('inventoryHistory').get()).size, 0);
  });
});

describe('saveSupplier', () => {
  test('admin creates and updates supplier records with normalized fields', async () => {
    const created = await call(
      'saveSupplier',
      {
        name: '  Penang Wholesale  ',
        contactName: '  Mei  ',
        phone: '0123456789',
        email: 'mei@example.com',
        address: 'Penang',
        notes: 'Main supplier',
      },
      adminToken,
    );
    assert.ok(created.result.supplierId);
    const saved = (await db.doc(`suppliers/${created.result.supplierId}`).get()).data();
    assert.equal(saved.name, 'Penang Wholesale');
    assert.equal(saved.contactName, 'Mei');
    assert.equal(saved.active, true);
    const updated = await call(
      'saveSupplier',
      {supplierId: created.result.supplierId, name: 'Penang Wholesale Sdn Bhd', active: false},
      adminToken,
    );
    assert.equal(updated.result.supplierId, created.result.supplierId);
    const changed = (await db.doc(`suppliers/${created.result.supplierId}`).get()).data();
    assert.equal(changed.name, 'Penang Wholesale Sdn Bhd');
    assert.equal(changed.active, false);
    assert.equal(changed.phone, '');
  });
  test('supplier writes require active admin access', async () => {
    const r = await call('saveSupplier', {name: 'Not allowed'}, staffToken);
    assert.equal(errorStatus(r), 'PERMISSION_DENIED');
    const inactive = await call('saveSupplier', {name: 'Not allowed'}, inactiveAdminToken);
    assert.equal(errorStatus(inactive), 'PERMISSION_DENIED');
  });
  test('supplier validation rejects missing name, invalid email, and malformed ID', async () => {
    assert.equal(
      errorStatus(await call('saveSupplier', {name: '  '}, adminToken)),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(
        await call('saveSupplier', {name: 'Supplier', email: 'not-an-email'}, adminToken),
      ),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(
        await call('saveSupplier', {supplierId: '../users', name: 'Supplier'}, adminToken),
      ),
      'INVALID_ARGUMENT',
    );
    assert.equal((await db.collection('suppliers').get()).size, 0);
  });
});

// ── WhatsApp login codes (the STSB backend writes loginCodes/{digits}) ──
const crypto = require('crypto');
const PHONE = '60123456789',
  UID = 'm' + PHONE;
async function seedCode(code, extra = {}) {
  const salt = 's4lt';
  await db.doc(`loginCodes/${PHONE}`).set({
    digits: PHONE,
    salt,
    hash: crypto.createHash('sha256').update(`${salt}:${PHONE}:${code}`).digest('hex'),
    expiresAtMs: Date.now() + 600000,
    attempts: 0,
    sentAtMs: [Date.now()],
    ...extra,
  });
}
async function seedCustomer(extra = {}) {
  await auth.createUser({
    uid: UID,
    email: `${PHONE}@customer.stfreshmart.my`,
    password: 'random-nobody-knows-1',
  });
  await db.doc(`users/${UID}`).set({
    role: 'customer',
    active: true,
    name: 'Kedai A',
    phone: PHONE,
    mustChangePassword: true,
    ...extra,
  });
}
describe('verifyLoginCode', () => {
  test('the right code sets the password, sets up the account and logs in', async () => {
    await seedCustomer();
    await seedCode('123456');
    const r = await call('verifyLoginCode', {
      phone: '012-345 6789',
      code: '123456',
      password: 'my-own-pass',
    });
    assert.ok(r.result && typeof r.result.token === 'string', JSON.stringify(r));
    assert.equal((await db.doc(`users/${UID}`).get()).data().mustChangePassword, false);
    assert.equal((await db.doc(`loginCodes/${PHONE}`).get()).exists, false, 'a code works once');
    const again = await call('verifyLoginCode', {
      phone: PHONE,
      code: '123456',
      password: 'my-own-pass',
    });
    assert.equal(errorStatus(again), 'FAILED_PRECONDITION');
    // the new password works
    const res = await fetch(
      `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          email: `${PHONE}@customer.stfreshmart.my`,
          password: 'my-own-pass',
          returnSecureToken: true,
        }),
      },
    );
    assert.ok((await res.json()).idToken, 'signs in with the new password');
  });
  test('wrong codes are counted and stop working after 5 tries', async () => {
    await seedCustomer();
    await seedCode('123456');
    for (let i = 0; i < 5; i++)
      assert.equal(
        errorStatus(
          await call('verifyLoginCode', {phone: PHONE, code: '000000', password: 'my-own-pass'}),
        ),
        'PERMISSION_DENIED',
      );
    assert.equal(
      errorStatus(
        await call('verifyLoginCode', {phone: PHONE, code: '123456', password: 'my-own-pass'}),
      ),
      'FAILED_PRECONDITION',
      'even the right code is refused now',
    );
    assert.equal((await db.doc(`users/${UID}`).get()).data().mustChangePassword, true);
  });
  test('expired codes, bad input, weak passwords and switched-off accounts are refused', async () => {
    await seedCustomer();
    await seedCode('123456', {expiresAtMs: Date.now() - 1});
    assert.equal(
      errorStatus(
        await call('verifyLoginCode', {phone: PHONE, code: '123456', password: 'my-own-pass'}),
      ),
      'FAILED_PRECONDITION',
    );
    await seedCode('123456');
    assert.equal(
      errorStatus(
        await call('verifyLoginCode', {
          phone: '05-254 1234',
          code: '123456',
          password: 'my-own-pass',
        }),
      ),
      'INVALID_ARGUMENT',
      'landline',
    );
    assert.equal(
      errorStatus(
        await call('verifyLoginCode', {phone: PHONE, code: '12345', password: 'my-own-pass'}),
      ),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(await call('verifyLoginCode', {phone: PHONE, code: '123456', password: 'short'})),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(
        await call('verifyLoginCode', {phone: PHONE, code: '123456', password: '0123456789'}),
      ),
      'INVALID_ARGUMENT',
      'the phone number',
    );
    assert.equal(
      (await db.doc(`loginCodes/${PHONE}`).get()).data().attempts,
      0,
      'input errors do not use up tries',
    );
    await db.doc(`users/${UID}`).update({active: false});
    assert.equal(
      errorStatus(
        await call('verifyLoginCode', {phone: PHONE, code: '123456', password: 'my-own-pass'}),
      ),
      'PERMISSION_DENIED',
    );
  });
});

describe('guest checkout limit', () => {
  test('a phone number gets 3 guest orders an hour; logged-in customers are not limited by it', async () => {
    const same = (n) => ({
      requestId: `limit-check-${n}-xxxxxxxx`,
      customer: {name: 'G', phone: '0198765432', company: ''},
      method: 'SELF PICKUP',
      delivery: pickup,
      items: {RICE5: 1},
    });
    for (let i = 1; i <= 3; i++)
      assert.ok((await call('createOrder', same(i))).result, `order ${i}`);
    const fourth = await call('createOrder', same(4));
    assert.equal(errorStatus(fourth), 'RESOURCE_EXHAUSTED');
    assert.match(fourth.error.message, /Too many orders/);
    assert.ok(
      (await call('createOrder', same(3))).result,
      'a retry of an earlier order still returns it',
    );
    assert.ok(
      (await call('createOrder', same(5), staffToken)).result,
      'logged-in orders are not guest-limited',
    );
  });
});

describe('STSB Catalogue auto-login and the catalogue role', () => {
  const ticket = async (id, stsbRole) => {
    const t = crypto.randomBytes(32).toString('hex');
    await db.doc(`ssoTickets/${t}`).set({
      stsbUid: id,
      name: 'Ali',
      email: 'ali@x.my',
      stsbRole,
      expiresAtMs: Date.now() + 60000,
    });
    return t;
  };
  test('sales reps and sub admins become catalogue users; STSB admins become staff', async () => {
    const r = await call('redeemSsoTicket', {ticket: await ticket('rep1', 'sales_rep')});
    assert.ok(r.result && r.result.token);
    assert.equal((await db.doc('users/stsb_rep1').get()).data().role, 'catalogue');
    await call('redeemSsoTicket', {ticket: await ticket('sub1', 'sub_admin')});
    assert.equal((await db.doc('users/stsb_sub1').get()).data().role, 'catalogue');
    await call('redeemSsoTicket', {ticket: await ticket('boss1', 'admin')});
    assert.equal((await db.doc('users/stsb_boss1').get()).data().role, 'staff');
  });
  test('older auto-login accounts made as staff are moved to catalogue at the next login', async () => {
    await db
      .doc('users/stsb_rep2')
      .set({role: 'staff', active: true, source: 'stsb', stsbUid: 'rep2'});
    await call('redeemSsoTicket', {ticket: await ticket('rep2', 'sales_rep')});
    assert.equal((await db.doc('users/stsb_rep2').get()).data().role, 'catalogue');
  });
  test('a catalogue user orders at staff prices, but cannot manage orders', async () => {
    const repToken = await createUser('rep3', {role: 'catalogue', active: true});
    const r = await call('createOrder', orderData({RICE5: 2}), repToken);
    assert.equal(r.result.lines[0].price, 15, 'staff price');
    assert.equal(
      errorStatus(await call('createOrder', orderData({HIDDEN: 1}), repToken)),
      'FAILED_PRECONDITION',
      'only active products',
    );
    assert.equal(
      errorStatus(
        await call('updateOrderStatus', {orderId: r.result.orderId, to: 'Accepted'}, repToken),
      ),
      'PERMISSION_DENIED',
    );
  });
  test('a shop admin can switch a catalogue account off, and it is not logged in again', async () => {
    await call('redeemSsoTicket', {ticket: await ticket('rep4', 'sales_rep')});
    assert.ok((await call('setStaffActive', {uid: 'stsb_rep4', active: false}, adminToken)).result);
    assert.equal(
      errorStatus(await call('redeemSsoTicket', {ticket: await ticket('rep4', 'sales_rep')})),
      'PERMISSION_DENIED',
    );
  });
});

describe('registerBusiness (new business sign-up)', () => {
  const form = {
    company: 'Kedai Baru Sdn Bhd',
    regNo: '202401234567',
    taxNo: '',
    businessType: 'Restaurant',
    contact: 'Ali',
    phone: '012-555 0101',
    email: 'ali@example.test',
    address: 'No 1, Jalan Baru',
    city: 'Ipoh',
    state: 'Perak',
    postcode: '30000',
    acceptTerms: true,
  };
  test('needs the Terms & Conditions and Privacy Notice agreed', async () => {
    const r = await call('registerBusiness', {...form, acceptTerms: false});
    assert.equal(errorStatus(r), 'INVALID_ARGUMENT');
    assert.match(r.error.message, /Terms & Conditions/);
    assert.equal((await db.doc('users/m60125550101').get()).exists, false);
  });
  test('makes an account at visitor prices and the sign-up for the ERP', async () => {
    const r = await call('registerBusiness', form);
    assert.equal(r.result.phone, '60125550101');
    const u = (await db.doc('users/m60125550101').get()).data();
    assert.deepEqual(
      [u.role, u.active, u.signupPending, u.mustChangePassword],
      ['customer', true, true, true],
    );
    const s = (await db.doc('signups/m60125550101').get()).data();
    assert.deepEqual(
      [s.company, s.regNo, s.status, s.businessType],
      [form.company, form.regNo, 'new', 'Restaurant'],
    );
    assert.equal((await auth.getUser('m60125550101')).email, '60125550101@customer.stfreshmart.my');
    // Once only per number
    const again = await call('registerBusiness', form);
    assert.equal(again.error.status, 'ALREADY_EXISTS');
  });
  test('checks the form', async () => {
    assert.match(
      (await call('registerBusiness', {...form, regNo: ''})).error.message,
      /registration number/,
    );
    assert.match(
      (await call('registerBusiness', {...form, phone: '123'})).error.message,
      /mobile number/,
    );
    assert.equal(
      (await call('registerBusiness', {...form, businessType: 'Spy'})).error.status,
      'INVALID_ARGUMENT',
    );
  });
});

describe('chatMessageCreated', () => {
  test("keeps the chat's last message and unread flags", async () => {
    const chat = db.doc('chats/k3j9x8w7v6u5t4s3r2q1p0aa');
    await chat.set({
      name: 'Ah Seng',
      phone: '0123',
      uid: '',
      status: 'closed',
      createdAt: new Date(),
    });
    await chat.collection('messages').add({from: 'customer', text: 'Hello?', at: new Date()});
    let c = null;
    for (let i = 0; i < 40 && !(c && c.lastText); i++) {
      await new Promise((r) => setTimeout(r, 250));
      c = (await chat.get()).data();
    }
    assert.deepEqual(
      [c.lastText, c.lastFrom, c.staffUnread, c.customerUnread, c.status],
      ['Hello?', 'customer', true, false, 'open'],
    );
  });
});

describe('delivery rules and buy again', () => {
  const delivered = {
    method: 'STANDARD DELIVERY',
    delivery: {
      address: '1 Jalan',
      city: 'Ipoh',
      state: 'Perak',
      postcode: '30000',
      date: '2099-01-05',
    },
  };
  test('a delivery below the minimum order is refused; pickup is not limited', async () => {
    await db.doc('settings/main').set({minOrder: 100, currency: 'RM'});
    const low = await call('createOrder', orderData({RICE5: 2}, delivered));
    assert.equal(errorStatus(low), 'FAILED_PRECONDITION');
    assert.match(low.error.message, /Minimum order for delivery is RM100\.00\. Add RM60\.00 more/);
    assert.ok((await call('createOrder', orderData({RICE5: 2}))).result.orderId, 'pickup');
    assert.ok(
      (await call('createOrder', orderData({RICE5: 6}, delivered))).result.orderId,
      'RM120',
    );
  });
  test('standard delivery only on the delivery days', async () => {
    // 2099-01-05 is a Monday, 2099-01-06 a Tuesday
    await db.doc('settings/main').set({deliveryDays: [1, 3, 5], currency: 'RM'});
    assert.ok((await call('createOrder', orderData({RICE5: 1}, delivered))).result.orderId);
    const tue = await call(
      'createOrder',
      orderData({RICE5: 1}, {...delivered, delivery: {...delivered.delivery, date: '2099-01-06'}}),
    );
    assert.match(tue.error.message, /We deliver on Mon, Wed, Fri/);
  });
  test("a customer's orders are kept for Buy again", async () => {
    const token = await createUser('buyer', {role: 'customer', active: true});
    const r = await call('createOrder', orderData({RICE5: 2, OIL1: 1}), token);
    assert.ok(r.result.orderId);
    let d = null;
    for (let i = 0; i < 20 && !d; i++) d = (await db.doc('buyAgain/buyer').get()).data();
    assert.deepEqual(
      d.last.map((l) => [l.sku, l.unit, l.qty]),
      [
        ['RICE5', 'PCS', 2],
        ['OIL1', 'PCS', 1],
      ],
    );
    assert.equal(d.items['RICE5@PCS'].n, 1);
    await call('createOrder', orderData({RICE5: 1}), token);
    assert.equal((await db.doc('buyAgain/buyer').get()).data().items['RICE5@PCS'].n, 2);
  });
});

describe('payment and best sellers', () => {
  test('cash on delivery is the default; a QR payment needs a reference', async () => {
    const cod = await call('createOrder', orderData({RICE5: 1}));
    assert.deepEqual((await db.doc(`orders/${cod.result.orderId}`).get()).data().payment, {
      method: 'cod',
    });
    const noRef = await call('createOrder', orderData({RICE5: 1}, {payment: {method: 'qr'}}));
    assert.equal(errorStatus(noRef), 'INVALID_ARGUMENT');
    const qr = await call(
      'createOrder',
      orderData(
        {RICE5: 1},
        {payment: {method: 'qr', ref: 'DN12345', receiptPath: '../private/x.pdf'}},
      ),
    );
    assert.deepEqual((await db.doc(`orders/${qr.result.orderId}`).get()).data().payment, {
      method: 'qr',
      ref: 'DN12345',
      status: 'to check',
    });
  });
  test('orders count towards best sellers', async () => {
    await call('createOrder', orderData({RICE5: 2, OIL1: 1}));
    await call('createOrder', orderData({RICE5: 3}));
    const rice = (await db.doc('productStats/RICE5').get()).data();
    assert.equal(rice.sold, 5);
    assert.equal(rice.orders, 2);
  });
  test('a new product gets its arrival date', async () => {
    await db.doc('products/NEW1').set({name: 'New', status: 'active', retailPrice: 1, stock: 1});
    let d = null;
    for (let i = 0; i < 40 && !(d && d.arrivedAt); i++) {
      await new Promise((r) => setTimeout(r, 250));
      d = (await db.doc('products/NEW1').get()).data();
    }
    assert.ok(d.arrivedAt, 'arrivedAt set');
  });
});

describe('staff job roles', () => {
  test('admins add staff with a job role and change it; staff cannot', async () => {
    const r = await call(
      'createStaff',
      {name: 'Rahim', email: 'rahim@example.test', role: 'staff', staffRole: 'storeman'},
      adminToken,
    );
    assert.ok(r.result.uid);
    assert.equal((await db.doc(`users/${r.result.uid}`).get()).data().staffRole, 'storeman');
    assert.equal(
      errorStatus(
        await call(
          'createStaff',
          {name: 'X', email: 'x@example.test', role: 'staff', staffRole: 'boss'},
          adminToken,
        ),
      ),
      'INVALID_ARGUMENT',
    );
    assert.equal(
      errorStatus(await call('setStaffRole', {uid: r.result.uid, staffRole: 'rm'}, staffToken)),
      'PERMISSION_DENIED',
    );
    assert.ok(
      (await call('setStaffRole', {uid: r.result.uid, staffRole: 'rm'}, adminToken)).result,
    );
    assert.equal((await db.doc(`users/${r.result.uid}`).get()).data().staffRole, 'rm');
  });
});

describe('minimum order per product', () => {
  test('a customer orders at least the minimum; staff are not limited', async () => {
    await db.doc('products/RICE5').update({minQty: 5});
    const low = await call('createOrder', orderData({RICE5: 3}));
    assert.equal(errorStatus(low), 'FAILED_PRECONDITION');
    assert.match(low.error.message, /minimum order for Rice 5kg is 5/);
    assert.ok((await call('createOrder', orderData({RICE5: 5}))).result.orderId);
    assert.ok((await call('createOrder', orderData({RICE5: 2}), staffToken)).result.orderId);
  });
});

describe('trackOrder', () => {
  test('the order number and phone show that order; a wrong phone shows nothing', async () => {
    const data = orderData({RICE5: 2});
    const r = await call('createOrder', data);
    const ref = 'WEB-' + r.result.orderId.slice(0, 10).toUpperCase();
    const order = (await db.doc(`orders/${r.result.orderId}`).get()).data();
    assert.equal(order.ref, ref);
    const t = await call('trackOrder', {ref: ref.toLowerCase(), phone: data.customer.phone});
    assert.equal(t.result.ref, ref);
    assert.equal(t.result.status, 'Pending');
    assert.equal(t.result.step, 0);
    assert.deepEqual(
      t.result.items.map((i) => [i.name, i.qty]),
      [['Rice 5kg', 2]],
    );
    assert.ok(!('customer' in t.result) && !('delivery' in t.result), 'no personal details back');
    const wrong = await call('trackOrder', {ref, phone: '0199999999'});
    assert.equal(errorStatus(wrong), 'NOT_FOUND');
    assert.equal(errorStatus(await call('trackOrder', {ref: 'x', phone: '1'})), 'INVALID_ARGUMENT');
  });
});

describe('shop offers', () => {
  test('a quantity offer comes off the order total; staff get none', async () => {
    await db.doc('offers/o1').set({
      name: 'Rice deal',
      kind: 'single',
      skus: ['RICE5'],
      unit: 'PCS',
      steps: [{minQty: 10, pct: 10}],
      active: true,
    });
    const r = await call('createOrder', orderData({RICE5: 10}));
    assert.equal(r.result.total, 162, '10 × 18 = 180, 10 % off');
    assert.deepEqual(r.result.offers.applied, [
      {id: 'o1', name: 'Rice deal', label: '10% off', amount: 18},
    ]);
    const o = (await db.doc(`orders/${r.result.orderId}`).get()).data();
    assert.equal(o.subtotal, 180);
    assert.equal(o.total, 162);
    const small = await call('createOrder', orderData({RICE5: 9}));
    assert.equal(small.result.total, 180, '9 × 20, below the slab and the step');
    assert.equal(small.result.offers, undefined);
  });
});

describe('product reviews', () => {
  test('after delivery, once per product per order; approved ones make the rating', async () => {
    const data = orderData({RICE5: 2});
    const r = await call('createOrder', data);
    const id = r.result.orderId;
    const ref = 'WEB-' + id.slice(0, 10).toUpperCase();
    const phone = data.customer.phone;
    const review = (extra = {}) => ({
      ref,
      phone,
      sku: 'RICE5',
      rating: 5,
      text: 'Good rice',
      name: 'Ali',
      ...extra,
    });
    assert.equal(
      errorStatus(await call('reviewProduct', review())),
      'FAILED_PRECONDITION',
      'not delivered yet',
    );
    await db.doc(`orders/${id}`).update({status: 'Delivered'});
    assert.equal(
      errorStatus(await call('reviewProduct', review({sku: 'OIL1'}))),
      'FAILED_PRECONDITION',
      'not in the order',
    );
    assert.equal(errorStatus(await call('reviewProduct', review({rating: 7}))), 'INVALID_ARGUMENT');
    assert.equal(
      errorStatus(await call('reviewProduct', review({phone: '0199999999'}))),
      'NOT_FOUND',
    );
    const ok = await call('reviewProduct', review());
    assert.deepEqual(ok.result, {ok: true});
    assert.equal(errorStatus(await call('reviewProduct', review())), 'ALREADY_EXISTS', 'once');
    const saved = (await db.doc(`productReviews/${id}_RICE5`).get()).data();
    assert.equal(saved.status, 'pending');
    assert.equal(saved.productName, 'Rice 5kg');
    assert.ok(!('phone' in saved), 'no phone number kept');
    const t = await call('trackOrder', {ref, phone});
    assert.equal(t.result.items[0].reviewed, true);
    await db.doc(`productReviews/${id}_RICE5`).update({status: 'approved'});
    let rating = null;
    for (let i = 0; i < 40 && !rating; i++) {
      await new Promise((ok2) => setTimeout(ok2, 250));
      const s = await db.doc('productRatings/RICE5').get();
      if (s.exists) rating = s.data();
    }
    assert.equal(rating && rating.count, 1);
    assert.equal(rating.avg, 5);
  });
});

describe('vouchers', () => {
  const voucher = (code, extra = {}) =>
    db.doc(`vouchers/${code}`).set({type: 'percent', value: 10, active: true, uses: 0, ...extra});
  test('a voucher takes its discount off and is counted; checkVoucher shows the same', async () => {
    await voucher('SAVE10', {minSpend: 30, maxDiscount: 3, oncePerCustomer: true});
    const data = orderData({RICE5: 2}, {voucher: 'save10'});
    const chk = await call('checkVoucher', {
      code: 'save10',
      subtotal: 40,
      phone: data.customer.phone,
    });
    assert.deepEqual([chk.result.code, chk.result.amount], ['SAVE10', 3]);
    const r = await call('createOrder', data);
    assert.equal(r.result.total, 37);
    const o = (await db.doc(`orders/${r.result.orderId}`).get()).data();
    assert.deepEqual(
      [o.subtotal, o.total, o.discount.code, o.discount.amount],
      [40, 37, 'SAVE10', 3],
    );
    assert.equal((await db.doc('vouchers/SAVE10').get()).data().uses, 1);
    // Once per customer (the same phone), and the minimum spend.
    const again = await call('createOrder', {
      ...orderData({RICE5: 2}, {voucher: 'SAVE10'}),
      customer: data.customer,
    });
    assert.match(again.error.message, /already used/);
    const small = await call('createOrder', orderData({OIL1: 1}, {voucher: 'SAVE10'}));
    assert.match(small.error.message, /Spend at least/);
  });
  test('first order only, use limit, switched off and unknown codes', async () => {
    await voucher('NEW5', {type: 'amount', value: 5, firstOrderOnly: true, oncePerCustomer: false});
    const first = orderData({RICE5: 1}, {voucher: 'NEW5'});
    assert.equal((await call('createOrder', first)).result.total, 15);
    const second = await call('createOrder', {
      ...orderData({RICE5: 1}, {voucher: 'NEW5'}),
      customer: first.customer,
    });
    assert.match(second.error.message, /first order only/);
    await voucher('ONE', {maxUses: 1, oncePerCustomer: false});
    assert.ok((await call('createOrder', orderData({RICE5: 1}, {voucher: 'ONE'}))).result);
    assert.match(
      (await call('createOrder', orderData({RICE5: 1}, {voucher: 'ONE'}))).error.message,
      /fully used/,
    );
    await voucher('OFF', {active: false});
    assert.match(
      (await call('createOrder', orderData({RICE5: 1}, {voucher: 'OFF'}))).error.message,
      /not valid/,
    );
    assert.match(
      (await call('checkVoucher', {code: 'NOPE', subtotal: 50, phone: '0123456789'})).error.message,
      /not valid/,
    );
  });
});

describe('online payment (Billplz)', () => {
  const B = require('../functions/billplz.js');
  const cfg = {
    enabled: true,
    apiKey: 'test-api-key-123',
    collectionId: 'testcoll',
    xSignatureKey: 'S-test-signature-key',
    sandbox: true,
    siteUrl: 'https://shop.example.test',
  };
  const callback = async (fields) => {
    const body = new URLSearchParams({
      ...fields,
      x_signature: B.signature(fields, cfg.xSignatureKey),
    });
    const res = await fetch(
      `http://127.0.0.1:5001/demo-stfreshmart/asia-southeast1/billplzCallback`,
      {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body},
    );
    return res.status;
  };
  test('not offered until set up; a bill that cannot open falls back to cash on delivery', async () => {
    const off = await call('createOrder', orderData({RICE5: 1}, {payment: {method: 'online'}}));
    assert.match(off.error.message, /Online payment is not available/);
    await db.doc('private/billplz').set({...cfg, apiKey: 'x'.repeat(12)});
    // No internet to Billplz from the emulator: the order stays, paid on delivery.
    const r = await call('createOrder', orderData({RICE5: 1}, {payment: {method: 'online'}}));
    assert.ok(r.result.orderId);
    assert.match(r.result.paymentError, /cash on delivery/);
    const o = (await db.doc(`orders/${r.result.orderId}`).get()).data();
    assert.equal(o.payment.method, 'cod');
  });
  test('a signed callback for the right amount marks the order paid; fakes are ignored', async () => {
    await db.doc('private/billplz').set(cfg);
    const ref = await db.collection('orders').add({
      status: 'Pending',
      total: 42.5,
      items: [],
      payment: {method: 'online', status: 'awaiting', billId: 'BILL123'},
    });
    const base = {
      id: 'BILL123',
      paid: 'true',
      paid_amount: '4250',
      paid_at: '2026-11-24 10:00:00 +0800',
    };
    // Wrong signature
    const forged = new URLSearchParams({...base, x_signature: 'f'.repeat(64)});
    const bad = await fetch(
      `http://127.0.0.1:5001/demo-stfreshmart/asia-southeast1/billplzCallback`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: forged,
      },
    );
    assert.equal(bad.status, 403);
    // Right signature, wrong amount
    assert.equal(await callback({...base, paid_amount: '100'}), 200);
    assert.equal((await ref.get()).data().payment.status, 'awaiting');
    // The real one
    assert.equal(await callback(base), 200);
    const p = (await ref.get()).data().payment;
    assert.deepEqual([p.status, p.paidAt], ['paid', '2026-11-24 10:00:00 +0800']);
  });
});

describe('account deletion', () => {
  const seed = async (uid) => {
    await db.doc(`users/${uid}`).set({role: 'customer', active: true, name: 'Kedai Ali'});
    await db.doc(`savedLists/${uid}`).set({lists: []});
    await db.doc(`buyAgain/${uid}`).set({items: {}});
    await db.doc('chats/chat-of-the-customer-0001').set({uid, name: 'Ali', status: 'open'});
    await db.doc('chats/chat-of-the-customer-0001/messages/m1').set({text: 'hello'});
    await db.doc('chats/someone-elses-chat-000001').set({uid: 'other', status: 'open'});
    await db.doc('pushDevices/dev1').set({uid, token: 't'});
    await db.doc('pushDevices/dev2').set({uid: 'other', token: 't2'});
    await db.doc('orders/o1').set({customerUid: uid, total: 10, status: 'Delivered'});
  };
  const gone = async (p) => !(await db.doc(p).get()).exists;

  test('a customer deletes their own account; orders stay, unlinked', async () => {
    const uid = 'm60123456789';
    const email = `${uid}@example.test`;
    await auth.createUser({uid, email, password: 'test-password-123'});
    await seed(uid);
    const res = await fetch(
      `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email, password: 'test-password-123', returnSecureToken: true}),
      },
    );
    const token = (await res.json()).idToken;
    assert.equal(errorStatus(await call('deleteMyAccount', {}, token)), 'INVALID_ARGUMENT');
    assert.equal(
      errorStatus(await call('deleteMyAccount', {confirm: 'DELETE'})),
      'UNAUTHENTICATED',
    );
    const r = await call('deleteMyAccount', {confirm: 'DELETE'}, token);
    assert.deepEqual(r.result, {ok: true});
    for (const p of [
      `users/${uid}`,
      `savedLists/${uid}`,
      `buyAgain/${uid}`,
      'chats/chat-of-the-customer-0001',
      'chats/chat-of-the-customer-0001/messages/m1',
      'pushDevices/dev1',
    ])
      assert.ok(await gone(p), `${p} deleted`);
    assert.ok(!(await gone('chats/someone-elses-chat-000001')), 'other chats stay');
    assert.ok(!(await gone('pushDevices/dev2')), 'other devices stay');
    const o = (await db.doc('orders/o1').get()).data();
    assert.equal(o.total, 10);
    assert.equal(o.customerUid, undefined);
    assert.equal((await db.doc(`deletedAccounts/${uid}`).get()).data().by, 'self');
    await assert.rejects(auth.getUser(uid), (e) => e.code === 'auth/user-not-found');
  });

  test('staff and admins cannot delete themselves this way', async () => {
    const r = await call('deleteMyAccount', {confirm: 'DELETE'}, staffToken);
    assert.equal(errorStatus(r), 'FAILED_PRECONDITION');
    assert.ok(!(await gone('users/staff')));
  });

  test('an admin closes a requested account and the request is marked done', async () => {
    const uid = 'm60123456789';
    await auth.createUser({uid, email: `${uid}@example.test`, password: 'test-password-123'});
    await seed(uid);
    await db
      .doc('deletionRequests/reqAAAAAAAAAAAAAAAA01')
      .set({name: 'Ali', phone: '012-345 6789', status: 'new'});
    const args = {phone: '012-345 6789', requestId: 'reqAAAAAAAAAAAAAAAA01'};
    assert.equal(
      errorStatus(await call('deleteCustomerAccount', args, staffToken)),
      'PERMISSION_DENIED',
    );
    assert.equal(
      errorStatus(await call('deleteCustomerAccount', args, customerToken)),
      'PERMISSION_DENIED',
    );
    const r = await call('deleteCustomerAccount', args, adminToken);
    assert.equal(r.result.ok, true);
    assert.equal(r.result.orders, 1);
    assert.ok(await gone(`users/${uid}`));
    assert.equal(
      (await db.doc('deletionRequests/reqAAAAAAAAAAAAAAAA01').get()).data().status,
      'done',
    );
    assert.equal((await db.doc(`deletedAccounts/${uid}`).get()).data().by, 'admin');
    await assert.rejects(auth.getUser(uid), (e) => e.code === 'auth/user-not-found');
  });
});
