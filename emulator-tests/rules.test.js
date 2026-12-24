'use strict';
const {test, before, beforeEach, after, describe} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require('@firebase/rules-unit-testing');
const {
  deleteField,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
  serverTimestamp,
  setLogLevel,
  query,
  where,
  Timestamp,
} = require('firebase/firestore');

// Denied writes are expected here; keep the SDK from logging each one.
setLogLevel('silent');
const {ref, uploadBytes, getBytes} = require('firebase/storage');
const {PROJECT_ID} = require('./helpers');

const root = path.join(__dirname, '..');
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8')},
    storage: {
      rules: fs.readFileSync(path.join(root, 'storage.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 9199,
    },
  });
});
after(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, 'users/admin'), {role: 'admin', active: true});
    await setDoc(doc(d, 'users/inactiveAdmin'), {role: 'admin', active: false});
    await setDoc(doc(d, 'users/staff'), {role: 'staff', active: true});
    await setDoc(doc(d, 'users/storeman'), {role: 'staff', staffRole: 'storeman', active: true});
    await setDoc(doc(d, 'users/salesRep'), {role: 'staff', staffRole: 'sr', active: true});
    await setDoc(doc(d, 'users/inactiveStaff'), {role: 'staff', active: false});
    await setDoc(doc(d, 'products/ACTIVE1'), {
      name: 'Active',
      status: 'active',
      retailPrice: 10,
      stock: 5,
    });
    await setDoc(doc(d, 'products/HIDDEN1'), {
      name: 'Hidden',
      status: 'inactive',
      retailPrice: 10,
      stock: 5,
    });
    await setDoc(doc(d, 'productPrivate/ACTIVE1'), {purchasePrice: 4});
    await setDoc(doc(d, 'staffPrices/ACTIVE1'), {price: 8});
    await setDoc(doc(d, 'orders/order1'), {status: 'Pending', total: 10});
    await setDoc(doc(d, 'inventoryHistory/h1'), {sku: 'ACTIVE1', from: 5, to: 4, reason: 'manual'});
    await setDoc(doc(d, 'settings/main'), {currency: 'RM'});
  });
});

const guest = () => env.unauthenticatedContext().firestore();
const as = (uid) => env.authenticatedContext(uid).firestore();
// Signed in but without a users/{uid} profile, as a customer account would be.
const customer = () => as('customer');

describe('products', () => {
  test('anyone can read active products', async () => {
    await assertSucceeds(getDoc(doc(guest(), 'products/ACTIVE1')));
  });
  test('guests and customers cannot read inactive products', async () => {
    await assertFails(getDoc(doc(guest(), 'products/HIDDEN1')));
    await assertFails(getDoc(doc(customer(), 'products/HIDDEN1')));
  });
  test('active staff can read inactive products, inactive staff cannot', async () => {
    await assertSucceeds(getDoc(doc(as('staff'), 'products/HIDDEN1')));
    await assertFails(getDoc(doc(as('inactiveStaff'), 'products/HIDDEN1')));
  });
  test('only active admins can write products', async () => {
    await assertSucceeds(
      setDoc(doc(as('admin'), 'products/NEW1'), {
        name: 'New',
        status: 'active',
        retailPrice: 1,
        stock: 0,
      }),
    );
    await assertFails(
      setDoc(doc(as('admin'), 'products/NEW_STOCK'), {
        name: 'New',
        status: 'active',
        retailPrice: 1,
        stock: 1,
      }),
    );
    await assertFails(updateDoc(doc(as('admin'), 'products/ACTIVE1'), {stock: 6}));
    await assertSucceeds(updateDoc(doc(as('admin'), 'products/ACTIVE1'), {retailPrice: 11}));
    await assertFails(setDoc(doc(as('staff'), 'products/NEW2'), {name: 'New', status: 'active'}));
    await assertFails(
      setDoc(doc(as('inactiveAdmin'), 'products/NEW3'), {name: 'New', status: 'active'}),
    );
    await assertFails(updateDoc(doc(customer(), 'products/ACTIVE1'), {retailPrice: 0}));
    await assertFails(deleteDoc(doc(as('staff'), 'products/ACTIVE1')));
  });
  test('admins may set a member price on the website; nobody else can', async () => {
    await assertSucceeds(
      setDoc(doc(as('admin'), 'memberPrices/ACTIVE1'), {price: 9, setInShop: true}),
    );
    await assertFails(
      setDoc(doc(as('admin'), 'memberPrices/ACTIVE1'), {price: 9, setInShop: true, extra: 1}),
    );
    await assertFails(
      setDoc(doc(as('admin'), 'memberPrices/ACTIVE1'), {price: -1, setInShop: true}),
    );
    await assertFails(
      setDoc(doc(as('staff'), 'memberPrices/ACTIVE1'), {price: 1, setInShop: true}),
    );
    await assertFails(setDoc(doc(customer(), 'memberPrices/ACTIVE1'), {price: 1, setInShop: true}));
  });
  test('the Excel import shape: no stock or cost fields on products, costs in productPrivate', async () => {
    // Existing product, merged without stock: allowed.
    await assertSucceeds(
      setDoc(
        doc(as('admin'), 'products/ACTIVE1'),
        {name: 'Active', retailPrice: 12, promoPrice: 0, priceSlabs: []},
        {merge: true},
      ),
    );
    // The old import sent cost fields on the product: refused.
    await assertFails(
      setDoc(doc(as('admin'), 'products/ACTIVE1'), {purchasePrice: 4}, {merge: true}),
    );
    await assertSucceeds(
      setDoc(
        doc(as('admin'), 'productPrivate/ACTIVE1'),
        {purchasePrice: 4, minPricePcs: 5},
        {merge: true},
      ),
    );
    // A legacy record that still holds cost fields: removing them in the same save is allowed.
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'products/LEGACY1'), {
        name: 'Old',
        status: 'active',
        retailPrice: 5,
        stock: 3,
        purchasePrice: 2,
        staffPrice: 4,
      });
    });
    await assertFails(
      setDoc(doc(as('admin'), 'products/LEGACY1'), {retailPrice: 6}, {merge: true}),
    );
    await assertSucceeds(
      setDoc(
        doc(as('admin'), 'products/LEGACY1'),
        {retailPrice: 6, purchasePrice: deleteField(), staffPrice: deleteField()},
        {merge: true},
      ),
    );
  });
  test('private cost fields cannot be stored on product documents', async () => {
    for (const key of ['purchasePrice', 'minPricePcs', 'minPriceCtn', 'staffPrice']) {
      await assertFails(
        setDoc(doc(as('admin'), 'products/NEW1'), {name: 'New', status: 'active', [key]: 1}),
      );
      await assertFails(updateDoc(doc(as('admin'), 'products/ACTIVE1'), {[key]: 1}));
    }
  });
});

describe('productPrivate', () => {
  test('only active admins can read or write private costs', async () => {
    await assertSucceeds(getDoc(doc(as('admin'), 'productPrivate/ACTIVE1')));
    await assertSucceeds(setDoc(doc(as('admin'), 'productPrivate/ACTIVE1'), {purchasePrice: 5}));
    await assertFails(getDoc(doc(as('staff'), 'productPrivate/ACTIVE1')));
    await assertFails(getDoc(doc(as('inactiveAdmin'), 'productPrivate/ACTIVE1')));
    await assertFails(getDoc(doc(customer(), 'productPrivate/ACTIVE1')));
    await assertFails(getDoc(doc(guest(), 'productPrivate/ACTIVE1')));
  });
});

describe('staffPrices', () => {
  test('active staff can read staff prices', async () => {
    await assertSucceeds(getDoc(doc(as('staff'), 'staffPrices/ACTIVE1')));
    await assertSucceeds(getDoc(doc(as('admin'), 'staffPrices/ACTIVE1')));
  });
  test('customers, guests and inactive staff cannot read staff prices', async () => {
    await assertFails(getDoc(doc(guest(), 'staffPrices/ACTIVE1')));
    await assertFails(getDoc(doc(customer(), 'staffPrices/ACTIVE1')));
    await assertFails(getDoc(doc(as('inactiveStaff'), 'staffPrices/ACTIVE1')));
  });
  test('only admins can write staff prices', async () => {
    await assertSucceeds(setDoc(doc(as('admin'), 'staffPrices/ACTIVE1'), {price: 7}));
    await assertFails(setDoc(doc(as('staff'), 'staffPrices/ACTIVE1'), {price: 1}));
  });
});

describe('users', () => {
  test('users can read their own profile, admins can read any', async () => {
    await assertSucceeds(getDoc(doc(as('staff'), 'users/staff')));
    await assertSucceeds(getDoc(doc(as('admin'), 'users/staff')));
    await assertFails(getDoc(doc(as('staff'), 'users/admin')));
    await assertFails(getDoc(doc(guest(), 'users/staff')));
  });
  test('no client can write profiles, including role escalation', async () => {
    await assertFails(updateDoc(doc(as('staff'), 'users/staff'), {role: 'admin'}));
    await assertFails(updateDoc(doc(as('inactiveStaff'), 'users/inactiveStaff'), {active: true}));
    await assertFails(setDoc(doc(customer(), 'users/customer'), {role: 'admin', active: true}));
    await assertFails(setDoc(doc(as('admin'), 'users/someone'), {role: 'staff', active: true}));
  });
  test('a customer cannot mark their own account set up; login codes are never readable', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/m60123456789'), {
        role: 'customer',
        active: true,
        mustChangePassword: true,
      });
      await setDoc(doc(ctx.firestore(), 'loginCodes/60123456789'), {hash: 'h', salt: 's'});
    });
    const cust = env.authenticatedContext('m60123456789').firestore();
    await assertFails(updateDoc(doc(cust, 'users/m60123456789'), {mustChangePassword: false}));
    await assertFails(getDoc(doc(cust, 'loginCodes/60123456789')));
    await assertFails(getDoc(doc(as('admin'), 'loginCodes/60123456789')));
    await assertFails(getDoc(doc(guest(), 'loginCodes/60123456789')));
  });
});

describe('client errors', () => {
  const e = (uid, extra = {}) => ({
    ref: 'E-7K2QX9',
    uid,
    context: 'signup',
    kind: 'server',
    code: 'internal',
    message: 'internal',
    page: '/signup',
    at: serverTimestamp(),
    ...extra,
  });
  test('a signed-in person records their own; admins read; nobody changes them', async () => {
    await assertSucceeds(addDoc(collection(as('staff'), 'clientErrors'), e('staff')));
    await assertFails(
      addDoc(collection(as('staff'), 'clientErrors'), e('admin')),
      "not in someone else's name",
    );
    await assertFails(addDoc(collection(as('staff'), 'clientErrors'), e('staff', {kind: 'hack'})));
    await assertFails(addDoc(collection(as('staff'), 'clientErrors'), e('staff', {extra: 1})));
    await assertFails(addDoc(collection(guest(), 'clientErrors'), e('nobody')));
    await assertSucceeds(getDocs(collection(as('admin'), 'clientErrors')));
    await assertFails(getDocs(collection(as('staff'), 'clientErrors')));
  });
});

describe('customer prices (ERP price lists)', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/listCust'), {role: 'customer', active: true, erpOutletId: 'o1'});
      await setDoc(doc(d, 'users/otherCust'), {role: 'customer', active: true, erpOutletId: 'o2'});
      await setDoc(doc(d, 'users/pendingCust'), {
        role: 'customer',
        active: true,
        erpOutletId: 'o1',
        signupPending: true,
      });
      await setDoc(doc(d, 'users/noOutlet'), {role: 'customer', active: true});
      await setDoc(doc(d, 'customerPrices/o1__ACTIVE1'), {
        outletId: 'o1',
        sku: 'ACTIVE1',
        price: 7,
        ctnPrice: 80,
        listName: 'Gold',
      });
    });
  });
  test("only that customer's account and staff read them", async () => {
    await assertSucceeds(getDoc(doc(as('listCust'), 'customerPrices/o1__ACTIVE1')));
    await assertSucceeds(
      getDocs(query(collection(as('listCust'), 'customerPrices'), where('outletId', '==', 'o1'))),
    );
    await assertSucceeds(getDoc(doc(as('staff'), 'customerPrices/o1__ACTIVE1')));
    await assertFails(getDoc(doc(as('otherCust'), 'customerPrices/o1__ACTIVE1')));
    await assertFails(
      getDocs(query(collection(as('otherCust'), 'customerPrices'), where('outletId', '==', 'o1'))),
    );
    await assertFails(
      getDocs(collection(as('listCust'), 'customerPrices')),
      'not the whole collection',
    );
    await assertFails(getDoc(doc(as('pendingCust'), 'customerPrices/o1__ACTIVE1')));
    await assertFails(getDoc(doc(as('noOutlet'), 'customerPrices/o1__ACTIVE1')));
    await assertFails(getDoc(doc(guest(), 'customerPrices/o1__ACTIVE1')));
  });
  test('nobody writes them from a browser', async () => {
    await assertFails(
      setDoc(doc(as('listCust'), 'customerPrices/o1__ACTIVE1'), {
        outletId: 'o1',
        sku: 'ACTIVE1',
        price: 1,
      }),
    );
    await assertFails(
      setDoc(doc(as('admin'), 'customerPrices/o1__ACTIVE1'), {
        outletId: 'o1',
        sku: 'ACTIVE1',
        price: 1,
      }),
    );
  });
});

describe('wholesale prices', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/wholesaleCust'), {
        role: 'customer',
        active: true,
        priceTier: 'wholesale',
      });
      await setDoc(doc(d, 'users/memberCust'), {
        role: 'customer',
        active: true,
        priceTier: 'member',
      });
      await setDoc(doc(d, 'users/oldCust'), {role: 'customer', active: true});
      await setDoc(doc(d, 'users/offWholesale'), {
        role: 'customer',
        active: false,
        priceTier: 'wholesale',
      });
      await setDoc(doc(d, 'users/rep'), {role: 'catalogue', active: true});
      await setDoc(doc(d, 'wholesalePrices/ACTIVE1'), {
        price: 7,
        ctnPrice: 160,
        slabs: [],
        setInShop: false,
      });
    });
  });
  test('only wholesale customers and staff can read them', async () => {
    await assertSucceeds(getDoc(doc(as('wholesaleCust'), 'wholesalePrices/ACTIVE1')));
    await assertSucceeds(getDoc(doc(as('staff'), 'wholesalePrices/ACTIVE1')));
    await assertSucceeds(getDoc(doc(as('admin'), 'wholesalePrices/ACTIVE1')));
    await assertFails(getDoc(doc(as('memberCust'), 'wholesalePrices/ACTIVE1')));
    await assertFails(getDoc(doc(as('oldCust'), 'wholesalePrices/ACTIVE1')), 'no priceTier yet');
    await assertFails(getDoc(doc(as('offWholesale'), 'wholesalePrices/ACTIVE1')), 'switched off');
    await assertFails(getDoc(doc(as('rep'), 'wholesalePrices/ACTIVE1')));
    await assertFails(getDoc(doc(customer(), 'wholesalePrices/ACTIVE1')));
    await assertFails(getDoc(doc(guest(), 'wholesalePrices/ACTIVE1')));
  });
  test('a customer cannot make themselves wholesale', async () => {
    await assertFails(
      updateDoc(doc(as('memberCust'), 'users/memberCust'), {priceTier: 'wholesale'}),
    );
    await assertFails(
      setDoc(doc(as('memberCust'), 'users/memberCust'), {priceTier: 'wholesale'}, {merge: true}),
    );
  });
  test('only admins write price lists, keeping the ERP carton price and slabs', async () => {
    const synced = {
      price: 7,
      setInShop: true,
      ctnPrice: 160,
      slabs: [{unit: 'CTN', minQty: 5, price: 150}],
      erpSyncedAt: 'x',
    };
    await assertSucceeds(setDoc(doc(as('admin'), 'wholesalePrices/ACTIVE1'), synced));
    await assertSucceeds(setDoc(doc(as('admin'), 'memberPrices/ACTIVE1'), synced));
    await assertSucceeds(
      setDoc(doc(as('admin'), 'memberPrices/ACTIVE1'), {price: 8, setInShop: true}, {merge: true}),
    );
    await assertFails(
      setDoc(doc(as('admin'), 'wholesalePrices/ACTIVE1'), {...synced, ctnPrice: -1}),
    );
    await assertFails(setDoc(doc(as('admin'), 'wholesalePrices/ACTIVE1'), {...synced, extra: 1}));
    await assertFails(setDoc(doc(as('staff'), 'wholesalePrices/ACTIVE1'), synced));
    await assertFails(setDoc(doc(as('wholesaleCust'), 'wholesalePrices/ACTIVE1'), synced));
  });
});

describe('catalogue role (Sales App reps)', () => {
  test('reads staff prices; cannot read orders, stock history, suppliers or private prices', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/rep'), {role: 'catalogue', active: true});
    });
    const rep = as('rep');
    await assertSucceeds(getDoc(doc(rep, 'staffPrices/ACTIVE1')));
    await assertFails(getDoc(doc(rep, 'orders/order1')));
    await assertFails(getDoc(doc(rep, 'inventoryHistory/h1')));
    await assertFails(getDoc(doc(rep, 'productPrivate/ACTIVE1')));
    await assertFails(getDoc(doc(rep, 'suppliers/s1')));
    await assertFails(getDoc(doc(rep, 'products/HIDDEN1')), 'inactive products stay hidden');
  });
});

describe('orders', () => {
  const order = {
    customer: {name: 'A', phone: '1', company: ''},
    method: 'SELF PICKUP',
    delivery: {},
    items: [{sku: 'ACTIVE1', qty: 1, price: 0}],
    total: 0,
    status: 'Pending',
    placedBy: 'customer',
    message: 'x',
  };
  test('clients cannot create orders directly', async () => {
    await assertFails(
      addDoc(collection(guest(), 'orders'), {...order, createdAt: serverTimestamp()}),
    );
    await assertFails(
      addDoc(collection(customer(), 'orders'), {...order, createdAt: serverTimestamp()}),
    );
    await assertFails(
      addDoc(collection(as('admin'), 'orders'), {...order, createdAt: serverTimestamp()}),
    );
  });
  test('clients cannot update orders directly', async () => {
    await assertFails(updateDoc(doc(as('staff'), 'orders/order1'), {status: 'Accepted'}));
    await assertFails(updateDoc(doc(as('admin'), 'orders/order1'), {total: 0}));
  });
  test('only active staff can read orders', async () => {
    await assertSucceeds(getDoc(doc(as('staff'), 'orders/order1')));
    await assertFails(getDoc(doc(as('inactiveStaff'), 'orders/order1')));
    await assertFails(getDoc(doc(customer(), 'orders/order1')));
    await assertFails(getDoc(doc(guest(), 'orders/order1')));
  });
  test('only admins can delete orders', async () => {
    await assertFails(deleteDoc(doc(as('staff'), 'orders/order1')));
    await assertSucceeds(deleteDoc(doc(as('admin'), 'orders/order1')));
  });
});

describe('orderStatusHistory', () => {
  test('active staff can read status audit entries but clients cannot', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'orderStatusHistory/status1'), {
        orderId: 'order1',
        from: 'Pending',
        to: 'Accepted',
        changedBy: 'admin',
        actorRole: 'admin',
        at: new Date(),
      });
    });
    await assertSucceeds(getDoc(doc(as('staff'), 'orderStatusHistory/status1')));
    await assertSucceeds(getDoc(doc(as('admin'), 'orderStatusHistory/status1')));
    await assertFails(getDoc(doc(customer(), 'orderStatusHistory/status1')));
    await assertFails(getDoc(doc(guest(), 'orderStatusHistory/status1')));
  });
  test('clients cannot create, modify or delete order status audit entries', async () => {
    const entry = {
      orderId: 'order1',
      from: 'Pending',
      to: 'Accepted',
      changedBy: 'admin',
      actorRole: 'admin',
      at: serverTimestamp(),
    };
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'orderStatusHistory/status1'), {
        orderId: 'order1',
        from: 'Pending',
        to: 'Accepted',
        changedBy: 'admin',
        actorRole: 'admin',
        at: new Date(),
      });
    });
    await assertFails(addDoc(collection(as('admin'), 'orderStatusHistory'), entry));
    await assertFails(updateDoc(doc(as('admin'), 'orderStatusHistory/status1'), {to: 'Delivered'}));
    await assertFails(deleteDoc(doc(as('admin'), 'orderStatusHistory/status1')));
  });
});

describe('inventoryHistory', () => {
  const manual = () => ({sku: 'ACTIVE1', from: 5, to: 6, reason: 'manual', at: serverTimestamp()});
  test('stock history can only be written by trusted server-side functions', async () => {
    await assertFails(addDoc(collection(as('admin'), 'inventoryHistory'), manual()));
  });
  test('invalid or non-admin history entries are rejected', async () => {
    await assertFails(addDoc(collection(as('staff'), 'inventoryHistory'), manual()));
    await assertFails(
      addDoc(collection(as('admin'), 'inventoryHistory'), {...manual(), reason: 'order abc'}),
    );
    await assertFails(addDoc(collection(as('admin'), 'inventoryHistory'), {...manual(), to: -1}));
    await assertFails(
      addDoc(collection(as('admin'), 'inventoryHistory'), {...manual(), changedBy: 'x'}),
    );
    await assertFails(
      addDoc(collection(as('admin'), 'inventoryHistory'), {...manual(), at: new Date(0)}),
    );
  });
  test('history is append-only and readable by staff only', async () => {
    await assertFails(updateDoc(doc(as('admin'), 'inventoryHistory/h1'), {to: 0}));
    await assertFails(deleteDoc(doc(as('admin'), 'inventoryHistory/h1')));
    await assertSucceeds(getDoc(doc(as('staff'), 'inventoryHistory/h1')));
    await assertFails(getDoc(doc(guest(), 'inventoryHistory/h1')));
  });
});

describe('settings', () => {
  test('settings are public to read and admin-only to write', async () => {
    await assertSucceeds(getDoc(doc(guest(), 'settings/main')));
    await assertSucceeds(setDoc(doc(as('admin'), 'settings/main'), {currency: 'RM'}));
    await assertFails(setDoc(doc(as('staff'), 'settings/main'), {currency: 'USD'}));
  });
});

describe('storage', () => {
  const image = new Uint8Array([137, 80, 78, 71]);
  const storageAs = (uid) => env.authenticatedContext(uid).storage();
  // firebase-tools routes Storage-to-Firestore rule lookups through HTTPS_PROXY even for
  // 127.0.0.1, so any check that calls firestore.get() fails behind a proxy.
  const proxied = !!(
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy
  );
  test(
    'active admins can upload product images',
    {skip: proxied && 'HTTPS_PROXY is set; emulator cross-service rules cannot run behind a proxy'},
    async () => {
      await assertSucceeds(
        uploadBytes(ref(storageAs('admin'), 'products/a.png'), image, {contentType: 'image/png'}),
      );
    },
  );
  test('staff, inactive admins and guests cannot upload', async () => {
    await assertFails(
      uploadBytes(ref(storageAs('staff'), 'products/a.png'), image, {contentType: 'image/png'}),
    );
    await assertFails(
      uploadBytes(ref(storageAs('inactiveAdmin'), 'products/a.png'), image, {
        contentType: 'image/png',
      }),
    );
    await assertFails(
      uploadBytes(ref(env.unauthenticatedContext().storage(), 'products/a.png'), image, {
        contentType: 'image/png',
      }),
    );
  });
  test('non-images, files of 5 MB or more, and other paths are rejected', async () => {
    await assertFails(
      uploadBytes(ref(storageAs('admin'), 'products/a.html'), image, {contentType: 'text/html'}),
    );
    await assertFails(
      uploadBytes(ref(storageAs('admin'), 'products/a.svg'), image, {contentType: 'image/svg+xml'}),
    );
    await assertFails(
      uploadBytes(ref(storageAs('admin'), 'products/big.png'), new Uint8Array(5 * 1024 * 1024), {
        contentType: 'image/png',
      }),
    );
    await assertFails(
      uploadBytes(ref(storageAs('admin'), 'other/a.png'), image, {contentType: 'image/png'}),
    );
  });
  test('product images are publicly readable', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      uploadBytes(ref(ctx.storage(), 'products/a.png'), image, {contentType: 'image/png'}),
    );
    await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(), 'products/a.png')));
  });
  test('files outside products are not publicly readable', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      uploadBytes(ref(ctx.storage(), 'private/invoice.pdf'), image, {
        contentType: 'application/pdf',
      }),
    );
    await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), 'private/invoice.pdf')));
  });
});

describe('chat with us', () => {
  // A fresh chat per test: chatMessageCreated can still be writing the last
  // test's chat after the data is cleared, which would turn a create into an update.
  let ID = '';
  let n = 0;
  beforeEach(() => {
    ID = `k3j9x8w7v6u5t4s3r2q1p0${String(n++).padStart(2, '0')}`;
  });
  const chatDoc = (uid = '') => ({
    name: 'Ah Seng',
    phone: '0123456789',
    uid,
    status: 'open',
    createdAt: serverTimestamp(),
  });
  test('a visitor starts a chat with a long random id and writes customer messages', async () => {
    await assertSucceeds(setDoc(doc(guest(), `chats/${ID}`), chatDoc()));
    await assertSucceeds(getDoc(doc(guest(), `chats/${ID}`)));
    await assertSucceeds(
      addDoc(collection(guest(), `chats/${ID}/messages`), {
        from: 'customer',
        text: 'Do you have Milo 1kg?',
        at: serverTimestamp(),
      }),
    );
    // Not as staff, not empty, not too long, nothing else
    await assertFails(
      addDoc(collection(guest(), `chats/${ID}/messages`), {
        from: 'staff',
        text: 'x',
        at: serverTimestamp(),
      }),
    );
    await assertFails(
      addDoc(collection(guest(), `chats/${ID}/messages`), {
        from: 'customer',
        text: 'x'.repeat(1001),
        at: serverTimestamp(),
      }),
    );
    // Short (guessable) ids, someone else's account, faked unread flags
    await assertFails(setDoc(doc(guest(), 'chats/short'), chatDoc()));
    await assertFails(setDoc(doc(guest(), `chats/${ID}x`), chatDoc('staff')));
    await assertFails(setDoc(doc(guest(), `chats/${ID}y`), {...chatDoc(), staffUnread: false}));
  });
  test('only staff list chats; staff reply and mark them read; customers clear their own dot', async () => {
    await setDoc(doc(guest(), `chats/${ID}`), chatDoc());
    await assertFails(getDocs(collection(guest(), 'chats')));
    await assertSucceeds(getDocs(collection(as('staff'), 'chats')));
    await assertSucceeds(
      addDoc(collection(as('staff'), `chats/${ID}/messages`), {
        from: 'staff',
        text: 'Yes, in stock.',
        by: 'Siti',
        at: serverTimestamp(),
      }),
    );
    await assertSucceeds(updateDoc(doc(as('staff'), `chats/${ID}`), {staffUnread: false}));
    await assertSucceeds(updateDoc(doc(guest(), `chats/${ID}`), {customerUnread: false}));
    await assertFails(updateDoc(doc(guest(), `chats/${ID}`), {staffUnread: true, x: 1}));
    await assertFails(updateDoc(doc(guest(), `chats/${ID}`), {lastText: 'fake'}));
  });
  test('messages may carry a checked file or product card instead of text', async () => {
    await setDoc(doc(guest(), `chats/${ID}`), chatDoc());
    const url =
      'https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/chatFiles%2Fx?alt=media&token=t';
    const file = {url, name: 'invoice.pdf', type: 'application/pdf', size: 1200, kind: 'doc'};
    const card = {type: 'product', id: 'MILO-1KG', name: 'Milo 1kg', imageUrl: ''};
    const msg = (over) => ({from: 'customer', text: '', at: serverTimestamp(), ...over});
    await assertSucceeds(addDoc(collection(guest(), `chats/${ID}/messages`), msg({file})));
    await assertSucceeds(
      addDoc(collection(guest(), `chats/${ID}/messages`), msg({card, text: 'Price?'})),
    );
    await assertSucceeds(
      addDoc(collection(as('staff'), `chats/${ID}/messages`), {
        ...msg({card: {type: 'promotions'}}),
        from: 'staff',
        by: 'Siti',
      }),
    );
    // Nothing at all; a link to elsewhere; a file type not allowed; too big; extra fields
    await assertFails(addDoc(collection(guest(), `chats/${ID}/messages`), msg({})));
    await assertFails(
      addDoc(
        collection(guest(), `chats/${ID}/messages`),
        msg({file: {...file, url: 'https://evil.example/x.pdf'}}),
      ),
    );
    await assertFails(
      addDoc(
        collection(guest(), `chats/${ID}/messages`),
        msg({file: {...file, type: 'text/html'}}),
      ),
    );
    await assertFails(
      addDoc(
        collection(guest(), `chats/${ID}/messages`),
        msg({file: {...file, size: 21 * 1024 * 1024}}),
      ),
    );
    await assertFails(
      addDoc(collection(guest(), `chats/${ID}/messages`), msg({file: {...file, x: 1}})),
    );
    await assertFails(
      addDoc(collection(guest(), `chats/${ID}/messages`), msg({card: {...card, id: '../x'}})),
    );
  });
  test("a logged-in customer's chat is theirs only", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/cust1'), {role: 'customer', active: true});
    });
    await assertSucceeds(setDoc(doc(as('cust1'), `chats/${ID}`), chatDoc('cust1')));
    await assertSucceeds(getDoc(doc(as('cust1'), `chats/${ID}`)));
    await assertFails(getDoc(doc(guest(), `chats/${ID}`)));
    await assertFails(getDocs(collection(guest(), `chats/${ID}/messages`)));
  });
});

describe('chat files (storage)', () => {
  const ID = 'k3j9x8w7v6u5t4s3r2q1p0bb';
  const pdf = new Uint8Array([37, 80, 68, 70]);
  const proxied = !!(
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy
  );
  const skip =
    proxied && 'HTTPS_PROXY is set; emulator cross-service rules cannot run behind a proxy';
  test('the chat holder and chat staff add and open files; nobody else', {skip}, async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `chats/${ID}`), {
        name: 'A',
        phone: '0123456789',
        uid: '',
        status: 'open',
      }),
    );
    const guestSt = env.unauthenticatedContext().storage();
    const path = `chatFiles/${ID}/abcdefghijklmnop1234`;
    await assertSucceeds(uploadBytes(ref(guestSt, path), pdf, {contentType: 'application/pdf'}));
    await assertSucceeds(getBytes(ref(guestSt, path)));
    await assertSucceeds(getBytes(ref(env.authenticatedContext('staff').storage(), path)));
    await assertSucceeds(
      uploadBytes(
        ref(env.authenticatedContext('staff').storage(), `chatFiles/${ID}/abcdefghijklmnop5678`),
        pdf,
        {
          contentType: 'image/jpeg',
        },
      ),
    );
    // Never replaced; not a web page; not for a chat that does not exist or a short id
    await assertFails(uploadBytes(ref(guestSt, path), pdf, {contentType: 'application/pdf'}));
    await assertFails(
      uploadBytes(ref(guestSt, `chatFiles/${ID}/abcdefghijklmnop9999`), pdf, {
        contentType: 'text/html',
      }),
    );
    await assertFails(
      uploadBytes(ref(guestSt, 'chatFiles/k3j9x8w7v6u5t4s3r2q1p0zz/abcdefghijklmnop1234'), pdf, {
        contentType: 'application/pdf',
      }),
    );
    await assertFails(
      uploadBytes(ref(guestSt, 'chatFiles/short/abcdefghijklmnop1234'), pdf, {
        contentType: 'application/pdf',
      }),
    );
  });
});

describe('stock changes sent to the ERP', () => {
  const req = (over = {}) => ({
    sku: 'ACTIVE1',
    erpProductId: 'p1',
    name: 'Active',
    type: 'receipt',
    qty: 24,
    reason: 'Received in the online shop from Supplier A',
    supplier: 'Supplier A',
    requestedBy: 'admin',
    requestedByName: 'Admin',
    status: 'new',
    createdAt: serverTimestamp(),
    ...over,
  });
  test('admins ask; the ERP alone writes back', async () => {
    await assertSucceeds(addDoc(collection(as('admin'), 'erpStockRequests'), req()));
    const {countedQty, ...count} = req({type: 'count', countedQty: 10});
    delete count.qty;
    await assertSucceeds(
      addDoc(collection(as('admin'), 'erpStockRequests'), {...count, countedQty}),
    );
    await assertFails(
      addDoc(collection(as('staff'), 'erpStockRequests'), req({requestedBy: 'staff'})),
    );
    await assertFails(addDoc(collection(as('admin'), 'erpStockRequests'), req({status: 'posted'})));
    await assertFails(addDoc(collection(as('admin'), 'erpStockRequests'), req({qty: 0})));
    await assertFails(addDoc(collection(as('admin'), 'erpStockRequests'), req({type: 'sale'})));
    await assertFails(
      addDoc(collection(as('admin'), 'erpStockRequests'), req({requestedBy: 'someoneElse'})),
    );
    const r = await addDoc(collection(as('admin'), 'erpStockRequests'), req());
    await assertFails(updateDoc(doc(as('admin'), `erpStockRequests/${r.id}`), {status: 'posted'}));
    await assertSucceeds(getDocs(collection(as('staff'), 'erpStockRequests')));
    await assertFails(getDocs(collection(guest(), 'erpStockRequests')));
  });
});

describe('business sign-ups', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/m60123456789'), {
        role: 'customer',
        active: true,
        signupPending: true,
      });
      await setDoc(doc(d, 'signups/m60123456789'), {company: 'Kedai Baru', status: 'new'});
      await setDoc(doc(d, 'memberPrices/ACTIVE1'), {price: 9, setInShop: false});
      await setDoc(doc(d, 'wholesalePrices/ACTIVE1'), {price: 8, setInShop: false});
    });
  });
  test('a business waiting for approval sees visitor prices only; it reads its own sign-up', async () => {
    await assertFails(getDoc(doc(as('m60123456789'), 'memberPrices/ACTIVE1')));
    await assertFails(getDoc(doc(as('m60123456789'), 'wholesalePrices/ACTIVE1')));
    await assertSucceeds(getDoc(doc(as('m60123456789'), 'signups/m60123456789')));
    await assertFails(
      updateDoc(doc(as('m60123456789'), 'signups/m60123456789'), {status: 'approved'}),
    );
    await assertFails(getDoc(doc(as('staff'), 'signups/m60123456789')));
    await assertSucceeds(getDoc(doc(as('admin'), 'signups/m60123456789')));
  });
});

describe('banners and logo uploads', () => {
  const image = new Uint8Array([137, 80, 78, 71]);
  test('staff and guests cannot upload banners or the logo', async () => {
    for (const p of ['banners/a.png', 'logo/a.png']) {
      await assertFails(
        uploadBytes(ref(env.authenticatedContext('staff').storage(), p), image, {
          contentType: 'image/png',
        }),
      );
      await assertFails(
        uploadBytes(ref(env.unauthenticatedContext().storage(), p), image, {
          contentType: 'image/png',
        }),
      );
    }
  });
});

describe('buy again', () => {
  test('a customer reads only their own history; nobody writes it', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'buyAgain/cust1'), {last: []});
    });
    await assertSucceeds(getDoc(doc(as('cust1'), 'buyAgain/cust1')));
    await assertFails(getDoc(doc(as('cust2'), 'buyAgain/cust1')));
    await assertFails(getDoc(doc(guest(), 'buyAgain/cust1')));
    await assertFails(setDoc(doc(as('cust1'), 'buyAgain/cust1'), {last: []}));
  });
});

describe('customer reviews', () => {
  const review = (extra = {}) => ({
    name: 'Ali',
    business: 'Kedai Ali',
    phone: '',
    rating: 5,
    text: 'Good prices and fast delivery.',
    status: 'pending',
    createdAt: serverTimestamp(),
    ...extra,
  });
  test('anyone can send a review, only as pending', async () => {
    await assertSucceeds(addDoc(collection(guest(), 'reviews'), review()));
    await assertFails(addDoc(collection(guest(), 'reviews'), review({status: 'approved'})));
    await assertFails(addDoc(collection(guest(), 'reviews'), review({rating: 6})));
    await assertFails(addDoc(collection(guest(), 'reviews'), review({text: 'short'})));
    await assertFails(addDoc(collection(guest(), 'reviews'), review({extra: 1})));
  });
  test('only approved reviews are public; only admins approve', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'reviews/ok'), {...review(), status: 'approved'});
      await setDoc(doc(ctx.firestore(), 'reviews/wait'), {...review()});
    });
    await assertSucceeds(getDoc(doc(guest(), 'reviews/ok')));
    await assertFails(getDoc(doc(guest(), 'reviews/wait')));
    await assertSucceeds(
      getDocs(query(collection(guest(), 'reviews'), where('status', '==', 'approved'))),
    );
    await assertFails(updateDoc(doc(guest(), 'reviews/wait'), {status: 'approved'}));
    await assertFails(updateDoc(doc(as('staff'), 'reviews/wait'), {status: 'approved'}));
    await assertSucceeds(updateDoc(doc(as('admin'), 'reviews/wait'), {status: 'approved'}));
    await assertFails(updateDoc(doc(as('admin'), 'reviews/wait'), {text: 'changed by admin'}));
  });
});

describe('product reviews', () => {
  test('written by the server; approved ones are public; admins approve', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'productReviews/o1_P1'), {
        productId: 'P1',
        rating: 5,
        text: '',
        name: 'Ali',
        status: 'approved',
      });
      await setDoc(doc(d, 'productReviews/o2_P1'), {
        productId: 'P1',
        rating: 1,
        text: '',
        name: 'Abu',
        status: 'pending',
      });
      await setDoc(doc(d, 'productRatings/P1'), {count: 1, avg: 5});
    });
    await assertSucceeds(getDoc(doc(guest(), 'productReviews/o1_P1')));
    await assertFails(getDoc(doc(guest(), 'productReviews/o2_P1')));
    await assertSucceeds(
      getDocs(
        query(
          collection(guest(), 'productReviews'),
          where('productId', '==', 'P1'),
          where('status', '==', 'approved'),
        ),
      ),
    );
    await assertFails(
      setDoc(doc(customer(), 'productReviews/o3_P1'), {
        productId: 'P1',
        rating: 5,
        text: '',
        name: 'Me',
        status: 'approved',
      }),
      'only through reviewProduct',
    );
    await assertFails(updateDoc(doc(as('staff'), 'productReviews/o2_P1'), {status: 'approved'}));
    await assertSucceeds(updateDoc(doc(as('admin'), 'productReviews/o2_P1'), {status: 'approved'}));
    await assertFails(
      updateDoc(doc(as('admin'), 'productReviews/o2_P1'), {rating: 5}),
      "the stars stay the customer's",
    );
    await assertSucceeds(getDoc(doc(guest(), 'productRatings/P1')));
    await assertFails(setDoc(doc(as('admin'), 'productRatings/P1'), {count: 9, avg: 5}));
  });
});

describe('best sellers', () => {
  test('anyone reads the sales counts; nobody writes them', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'productStats/ACTIVE1'), {sold: 5});
    });
    await assertSucceeds(getDoc(doc(guest(), 'productStats/ACTIVE1')));
    await assertFails(setDoc(doc(as('admin'), 'productStats/ACTIVE1'), {sold: 999}));
  });
});

describe('payment receipts and QR', () => {
  const image = new Uint8Array([137, 80, 78, 71]);
  test('a shopper can upload a receipt photo but not read it back', async () => {
    const s = env.unauthenticatedContext().storage();
    await assertSucceeds(
      uploadBytes(ref(s, 'receipts/abcdef0123456789abcdef01.png'), image, {
        contentType: 'image/png',
      }),
    );
    await assertFails(getBytes(ref(s, 'receipts/abcdef0123456789abcdef01.png')));
    await assertFails(
      uploadBytes(ref(s, 'receipts/x.png'), image, {contentType: 'image/png'}),
      'short name',
    );
    await assertFails(
      uploadBytes(ref(s, 'receipts/abcdef0123456789abcdef02.html'), image, {
        contentType: 'text/html',
      }),
    );
  });
  test('guests and staff cannot change the QR code', async () => {
    for (const ctx of [env.unauthenticatedContext(), env.authenticatedContext('staff')])
      await assertFails(
        uploadBytes(ref(ctx.storage(), 'payment/qr.png'), image, {contentType: 'image/png'}),
      );
  });
});

describe('order problem reports', () => {
  const image = new Uint8Array([137, 80, 78, 71]);
  test('written by the server; staff read; an admin decides one the ERP has not taken', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      const base = {orderId: 'o1', orderRef: 'WEB-ABCDE12345', lines: [], resolution: 'refund'};
      await setDoc(doc(d, 'orderProblems/p1'), {...base, status: 'new'});
      await setDoc(doc(d, 'orderProblems/p2'), {...base, status: 'received'});
    });
    await assertFails(getDoc(doc(guest(), 'orderProblems/p1')));
    await assertFails(getDoc(doc(as('cust1'), 'orderProblems/p1')));
    await assertSucceeds(getDoc(doc(as('staff'), 'orderProblems/p1')));
    await assertFails(
      setDoc(doc(guest(), 'orderProblems/p3'), {status: 'new'}),
      'only through reportOrderProblem',
    );
    const decision = {
      status: 'rejected',
      decisionNote: 'Not on this order',
      decidedBy: 'admin',
      decidedAt: 'x',
    };
    await assertFails(
      updateDoc(doc(as('staff'), 'orderProblems/p1'), {...decision, decidedBy: 'staff'}),
    );
    await assertFails(updateDoc(doc(as('admin'), 'orderProblems/p2'), decision), 'the ERP has it');
    await assertFails(
      updateDoc(doc(as('admin'), 'orderProblems/p1'), {...decision, lines: [{sku: 'X', qty: 9}]}),
      "the items stay the customer's",
    );
    await assertSucceeds(updateDoc(doc(as('admin'), 'orderProblems/p1'), decision));
  });
  test('a shopper can upload a photo but not read it back; staff can', async () => {
    const s = env.unauthenticatedContext().storage();
    await assertSucceeds(
      uploadBytes(ref(s, 'problems/abcdef0123456789abcdef01.jpg'), image, {
        contentType: 'image/jpeg',
      }),
    );
    await assertFails(getBytes(ref(s, 'problems/abcdef0123456789abcdef01.jpg')));
    // Staff reads use firestore.get(), which the emulator cannot do behind a proxy.
    if (!(process.env.HTTPS_PROXY || process.env.https_proxy))
      await assertSucceeds(
        getBytes(
          ref(env.authenticatedContext('staff').storage(), 'problems/abcdef0123456789abcdef01.jpg'),
        ),
      );
    await assertFails(
      uploadBytes(ref(s, 'problems/abcdef0123456789abcdef01.jpg'), image, {
        contentType: 'image/jpeg',
      }),
      'never replaced',
    );
    await assertFails(
      uploadBytes(ref(s, 'problems/abcdef0123456789abcdef02.svg'), image, {
        contentType: 'image/svg+xml',
      }),
    );
  });
});

describe('staff job roles and chats', () => {
  const ID = 'k3j9x8w7v6u5t4s3r2q1p0bb';
  test('SRs and office staff read and answer chats; storemen cannot', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `chats/${ID}`), {
        name: 'Ali',
        phone: '0123',
        // A logged-in customer's chat: only they and chat staff open it.
        uid: 'cust1',
        status: 'open',
        createdAt: new Date(),
      });
    });
    const reply = (db) =>
      addDoc(collection(db, `chats/${ID}/messages`), {
        from: 'staff',
        text: 'Yes we have it',
        by: 'Staff',
        at: serverTimestamp(),
      });
    for (const uid of ['salesRep', 'staff', 'admin']) {
      await assertSucceeds(getDocs(collection(as(uid), 'chats')));
      await assertSucceeds(reply(as(uid)));
    }
    await assertFails(getDocs(collection(as('storeman'), 'chats')));
    await assertFails(getDoc(doc(as('storeman'), `chats/${ID}`)));
    await assertFails(reply(as('storeman')));
    // Storemen still see orders.
    await assertSucceeds(getDoc(doc(as('storeman'), 'orders/order1')));
  });
});

describe('my usual lists', () => {
  test('a customer saves and reads only their own lists', async () => {
    const lists = [{id: 'a1', name: 'Weekly', items: [{sku: 'ACTIVE1', unit: 'PCS', qty: 3}]}];
    await assertSucceeds(
      setDoc(doc(as('cust1'), 'savedLists/cust1'), {lists, updatedAt: serverTimestamp()}),
    );
    await assertSucceeds(getDoc(doc(as('cust1'), 'savedLists/cust1')));
    await assertFails(getDoc(doc(as('cust2'), 'savedLists/cust1')));
    await assertFails(
      setDoc(doc(as('cust2'), 'savedLists/cust1'), {lists, updatedAt: serverTimestamp()}),
    );
    await assertFails(
      setDoc(doc(guest(), 'savedLists/cust1'), {lists, updatedAt: serverTimestamp()}),
    );
    await assertFails(
      setDoc(doc(as('cust1'), 'savedLists/cust1'), {
        lists: Array.from({length: 11}, (_, i) => ({...lists[0], id: `l${i}`})),
        updatedAt: serverTimestamp(),
      }),
    );
  });
});

describe('favourites, standing orders and cart reminders', () => {
  test('a customer keeps only their own favourites', async () => {
    const fav = (skus) => ({skus, updatedAt: serverTimestamp()});
    await assertSucceeds(setDoc(doc(as('cust1'), 'favourites/cust1'), fav(['ACTIVE1'])));
    await assertSucceeds(getDoc(doc(as('cust1'), 'favourites/cust1')));
    await assertFails(getDoc(doc(as('cust2'), 'favourites/cust1')));
    await assertFails(setDoc(doc(as('cust2'), 'favourites/cust1'), fav(['ACTIVE1'])));
    await assertFails(
      setDoc(
        doc(as('cust1'), 'favourites/cust1'),
        fav(Array.from({length: 301}, (_, i) => `S${i}`)),
      ),
    );
    await assertFails(setDoc(doc(as('cust1'), 'favourites/cust1'), {...fav([]), admin: true}));
  });
  test('standing orders: their own, at most 5', async () => {
    const plan = {
      id: 'p1',
      name: 'Weekly',
      items: [{sku: 'ACTIVE1', unit: 'PCS', qty: 3}],
      weekday: 1,
      every: 1,
      nextDate: '2026-12-21',
      active: true,
    };
    const so = (plans) => ({plans, updatedAt: serverTimestamp()});
    await assertSucceeds(setDoc(doc(as('cust1'), 'standingOrders/cust1'), so([plan])));
    await assertFails(getDoc(doc(as('cust2'), 'standingOrders/cust1')));
    await assertFails(setDoc(doc(guest(), 'standingOrders/cust1'), so([plan])));
    await assertFails(
      setDoc(
        doc(as('cust1'), 'standingOrders/cust1'),
        so(Array.from({length: 6}, (_, i) => ({...plan, id: `p${i}`}))),
      ),
    );
  });
  test('the cart size: written by its owner only, read by nobody', async () => {
    const cart = (count, extra = {}) => ({count, updatedAt: serverTimestamp(), ...extra});
    await assertSucceeds(
      setDoc(
        doc(as('cust1'), 'carts/cust1'),
        cart(3, {remindAfter: Timestamp.fromMillis(Date.now() + 3 * 3600000)}),
      ),
    );
    await assertSucceeds(setDoc(doc(as('cust1'), 'carts/cust1'), cart(0)));
    await assertFails(getDoc(doc(as('cust1'), 'carts/cust1')), 'the server reads it');
    await assertFails(setDoc(doc(as('cust2'), 'carts/cust1'), cart(1)));
    await assertFails(
      setDoc(doc(as('cust1'), 'carts/cust1'), cart(1, {remindedAt: 'x'})),
      'not its reminder',
    );
    await assertFails(setDoc(doc(as('cust1'), 'carts/cust1'), cart(101)));
  });
});

describe('vouchers', () => {
  test('only admins read and change voucher codes; nobody writes their uses', async () => {
    await assertSucceeds(
      setDoc(doc(as('admin'), 'vouchers/SAVE10'), {type: 'percent', value: 10, active: true}),
    );
    await assertSucceeds(getDoc(doc(as('admin'), 'vouchers/SAVE10')));
    for (const db of [guest(), customer(), as('staff')]) {
      await assertFails(getDoc(doc(db, 'vouchers/SAVE10')));
      await assertFails(
        setDoc(doc(db, 'vouchers/FREE'), {type: 'amount', value: 999, active: true}),
      );
    }
    await assertFails(setDoc(doc(as('admin'), 'voucherUses/x'), {code: 'X'}));
  });
});

describe('notify me when back in stock', () => {
  test('anyone leaves their number for a product; only admins read the list', async () => {
    const alert = (extra = {}) => ({
      sku: 'ACTIVE1',
      name: 'Ali',
      phone: '0123456789',
      status: 'waiting',
      createdAt: serverTimestamp(),
      ...extra,
    });
    await assertSucceeds(addDoc(collection(guest(), 'stockAlerts'), alert()));
    await assertFails(addDoc(collection(guest(), 'stockAlerts'), alert({status: 'sent'})));
    await assertFails(addDoc(collection(guest(), 'stockAlerts'), alert({sku: 'NOPE'})));
    await assertFails(addDoc(collection(guest(), 'stockAlerts'), alert({phone: '123'})));
    await assertFails(getDocs(collection(guest(), 'stockAlerts')));
    await assertSucceeds(getDocs(collection(as('admin'), 'stockAlerts')));
  });
});

describe('chat: the latest message is stamped on the chat', () => {
  const ID = 'k3j9x8w7v6u5t4s3r2q1p0cc';
  test('the customer stamps their message; nothing else; staff stamp replies', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `chats/${ID}`), {
        name: 'Ali',
        phone: '0123',
        uid: '',
        status: 'closed',
        createdAt: new Date(),
      });
    });
    const stamp = (extra = {}) => ({
      lastAt: serverTimestamp(),
      lastText: 'Hello?',
      lastFrom: 'customer',
      staffUnread: true,
      status: 'open',
      ...extra,
    });
    await assertSucceeds(updateDoc(doc(guest(), `chats/${ID}`), stamp()));
    await assertFails(updateDoc(doc(guest(), `chats/${ID}`), stamp({lastFrom: 'staff'})));
    await assertFails(updateDoc(doc(guest(), `chats/${ID}`), stamp({staffUnread: false})));
    await assertFails(updateDoc(doc(guest(), `chats/${ID}`), {...stamp(), name: 'Someone else'}));
    await assertSucceeds(
      updateDoc(doc(as('staff'), `chats/${ID}`), {
        lastAt: serverTimestamp(),
        lastText: 'Yes',
        lastFrom: 'staff',
        customerUnread: true,
        staffUnread: false,
      }),
    );
  });
});

describe('push notifications', () => {
  test('device tokens are never read or written from a browser', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'pushDevices/d1'), {token: 'secret', promos: true});
    });
    for (const d of [guest(), as('customer'), as('staff'), as('admin')]) {
      await assertFails(getDoc(doc(d, 'pushDevices/d1')));
      await assertFails(setDoc(doc(d, 'pushDevices/d2'), {token: 'x', promos: true}));
    }
  });

  test('only admins read the promotion log; nobody writes it', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'pushCampaigns/c1'), {title: 'Sale', sent: 3});
    });
    await assertSucceeds(getDoc(doc(as('admin'), 'pushCampaigns/c1')));
    for (const d of [guest(), as('customer'), as('staff'), as('inactiveAdmin')])
      await assertFails(getDoc(doc(d, 'pushCampaigns/c1')));
    await assertFails(setDoc(doc(as('admin'), 'pushCampaigns/c2'), {title: 'x'}));
  });
});

describe('account deletion', () => {
  const request = (extra = {}) => ({
    name: 'Kedai Ali',
    phone: '0123456789',
    note: '',
    status: 'new',
    createdAt: serverTimestamp(),
    ...extra,
  });
  test('anyone can ask, only as new; only admins see and handle requests', async () => {
    await assertSucceeds(addDoc(collection(guest(), 'deletionRequests'), request()));
    await assertFails(addDoc(collection(guest(), 'deletionRequests'), request({status: 'done'})));
    await assertFails(addDoc(collection(guest(), 'deletionRequests'), request({phone: '123'})));
    await assertFails(addDoc(collection(guest(), 'deletionRequests'), request({extra: 1})));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'deletionRequests/r1'), {...request()});
    });
    await assertFails(getDoc(doc(guest(), 'deletionRequests/r1')));
    await assertFails(getDoc(doc(customer(), 'deletionRequests/r1')));
    await assertFails(getDoc(doc(as('staff'), 'deletionRequests/r1')));
    await assertSucceeds(getDoc(doc(as('admin'), 'deletionRequests/r1')));
    await assertFails(updateDoc(doc(as('staff'), 'deletionRequests/r1'), {status: 'rejected'}));
    await assertSucceeds(updateDoc(doc(as('admin'), 'deletionRequests/r1'), {status: 'rejected'}));
    await assertFails(updateDoc(doc(as('admin'), 'deletionRequests/r1'), {phone: '0199999999'}));
  });
  test('closed accounts: admins read, nobody writes', async () => {
    await assertFails(setDoc(doc(as('admin'), 'deletedAccounts/m60123456789'), {by: 'x'}));
    await assertFails(getDoc(doc(customer(), 'deletedAccounts/customer')));
    await assertSucceeds(getDoc(doc(as('admin'), 'deletedAccounts/m60123456789')));
  });
});

describe('account credit (functions/store-credit.js)', () => {
  test('only that ERP account and staff read it; nobody writes it from the browser', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/credCust'), {role: 'customer', active: true, erpOutletId: 'o1'});
      await setDoc(doc(d, 'users/credOther'), {role: 'customer', active: true, erpOutletId: 'o2'});
      await setDoc(doc(d, 'users/credNew'), {
        role: 'customer',
        active: true,
        erpOutletId: 'o1',
        signupPending: true,
      });
      await setDoc(doc(d, 'customerCredit/o1'), {available: 50, pending: {}});
    });
    await assertSucceeds(getDoc(doc(as('credCust'), 'customerCredit/o1')));
    await assertFails(getDoc(doc(as('credOther'), 'customerCredit/o1')));
    await assertFails(getDoc(doc(as('credNew'), 'customerCredit/o1')), 'not approved yet');
    await assertFails(getDoc(doc(guest(), 'customerCredit/o1')));
    await assertSucceeds(getDoc(doc(as('staff'), 'customerCredit/o1')));
    await assertFails(
      updateDoc(doc(as('credCust'), 'customerCredit/o1'), {available: 9999}),
      'only the ERP and checkout',
    );
    await assertFails(updateDoc(doc(as('admin'), 'customerCredit/o1'), {pending: {}}));
  });
});

describe('loyalty points (functions/loyalty.js)', () => {
  test('the customer and staff read them; nobody writes them from the browser', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/ptsCust'), {role: 'customer', active: true});
      await setDoc(doc(d, 'users/ptsOther'), {role: 'customer', active: true});
      await setDoc(doc(d, 'loyalty/ptsCust'), {balance: 700, held: {}});
      await setDoc(doc(d, 'loyalty/ptsCust/history/earn_o1'), {type: 'earn', points: 700});
    });
    await assertSucceeds(getDoc(doc(as('ptsCust'), 'loyalty/ptsCust')));
    await assertSucceeds(getDoc(doc(as('ptsCust'), 'loyalty/ptsCust/history/earn_o1')));
    await assertFails(getDoc(doc(as('ptsOther'), 'loyalty/ptsCust')));
    await assertFails(getDoc(doc(guest(), 'loyalty/ptsCust')));
    await assertSucceeds(getDoc(doc(as('staff'), 'loyalty/ptsCust')));
    await assertFails(updateDoc(doc(as('ptsCust'), 'loyalty/ptsCust'), {balance: 99999}));
    await assertFails(setDoc(doc(as('ptsCust'), 'loyalty/ptsCust/history/x'), {points: 5}));
    await assertFails(updateDoc(doc(as('admin'), 'loyalty/ptsCust'), {balance: 1}));
  });
});

describe('referrals (functions/referrals.js)', () => {
  test('the referrer and staff read them; nobody writes them; codes are hidden', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/refA'), {role: 'customer', active: true});
      await setDoc(doc(d, 'users/refB'), {role: 'customer', active: true});
      await setDoc(doc(d, 'referrals/refNew'), {
        referrer: 'refA',
        company: 'New',
        status: 'signed_up',
      });
      await setDoc(doc(d, 'referralCodes/ABCDEF'), {uid: 'refA'});
    });
    await assertSucceeds(getDoc(doc(as('refA'), 'referrals/refNew')));
    await assertSucceeds(
      getDocs(query(collection(as('refA'), 'referrals'), where('referrer', '==', 'refA'))),
    );
    await assertFails(getDoc(doc(as('refB'), 'referrals/refNew')));
    await assertFails(getDocs(collection(as('refB'), 'referrals')));
    await assertSucceeds(getDoc(doc(as('staff'), 'referrals/refNew')));
    await assertFails(updateDoc(doc(as('refA'), 'referrals/refNew'), {status: 'rewarded'}));
    await assertFails(setDoc(doc(as('refB'), 'referrals/refB'), {referrer: 'refB'}));
    await assertFails(getDoc(doc(as('refA'), 'referralCodes/ABCDEF')));
    await assertFails(getDoc(doc(as('admin'), 'referralCodes/ABCDEF')));
  });
});

describe('reorder reminders (functions/reorder.js)', () => {
  test('a customer reads only their own watch; nobody writes it; nudges are hidden', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/reoA'), {role: 'customer', active: true});
      await setDoc(doc(d, 'users/reoB'), {role: 'customer', active: true});
      await setDoc(doc(d, 'reorderWatch/reoA'), {gap: 7, dueAt: 1});
      await setDoc(doc(d, 'reorderNudges/reoA_1'), {uid: 'reoA', phone: '60123'});
    });
    await assertSucceeds(getDoc(doc(as('reoA'), 'reorderWatch/reoA')));
    await assertFails(getDoc(doc(as('reoB'), 'reorderWatch/reoA')));
    await assertFails(updateDoc(doc(as('reoA'), 'reorderWatch/reoA'), {off: true}));
    await assertFails(getDoc(doc(as('reoA'), 'reorderNudges/reoA_1')));
    await assertFails(getDoc(doc(as('admin'), 'reorderNudges/reoA_1')));
  });
});

describe('order by photo or voice note (functions/list-orders.js)', () => {
  const image = new Uint8Array([137, 80, 78, 71]);
  test('the customer who sent a list and staff read it; nobody writes it', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/listA'), {role: 'customer', active: true});
      await setDoc(doc(d, 'users/listB'), {role: 'customer', active: true});
      await setDoc(doc(d, 'listOrders/l1'), {uid: 'listA', ref: 'L-L1', status: 'new'});
    });
    await assertSucceeds(getDoc(doc(as('listA'), 'listOrders/l1')));
    await assertSucceeds(
      getDocs(query(collection(as('listA'), 'listOrders'), where('uid', '==', 'listA'))),
    );
    await assertFails(getDoc(doc(as('listB'), 'listOrders/l1')));
    await assertFails(getDocs(collection(as('listB'), 'listOrders')));
    await assertSucceeds(
      getDocs(query(collection(as('staff'), 'listOrders'), where('status', '==', 'new'))),
    );
    await assertFails(updateDoc(doc(as('listA'), 'listOrders/l1'), {status: 'ready'}));
    await assertFails(updateDoc(doc(as('staff'), 'listOrders/l1'), {status: 'ready'}));
    await assertFails(setDoc(doc(as('listB'), 'listOrders/l2'), {uid: 'listB', status: 'new'}));
  });
  test('a logged-in customer uploads a photo or voice note; shoppers cannot', async () => {
    const s = env.authenticatedContext('listA').storage();
    await assertSucceeds(
      uploadBytes(ref(s, 'lists/abcdef0123456789abcdef01.jpg'), image, {contentType: 'image/jpeg'}),
    );
    await assertSucceeds(
      uploadBytes(ref(s, 'lists/abcdef0123456789abcdef02.webm'), image, {
        contentType: 'audio/webm',
      }),
    );
    await assertFails(getBytes(ref(s, 'lists/abcdef0123456789abcdef01.jpg')), 'staff only');
    await assertFails(
      uploadBytes(ref(s, 'lists/abcdef0123456789abcdef01.jpg'), image, {contentType: 'image/jpeg'}),
      'never replaced',
    );
    await assertFails(
      uploadBytes(ref(s, 'lists/abcdef0123456789abcdef03.pdf'), image, {
        contentType: 'application/pdf',
      }),
    );
    await assertFails(
      uploadBytes(
        ref(env.unauthenticatedContext().storage(), 'lists/abcdef0123456789abcdef04.jpg'),
        image,
        {contentType: 'image/jpeg'},
      ),
      'log in first',
    );
  });
});

describe('several buyers per business (functions/buyers.js)', () => {
  test('the owner reads their buyers and approvals; buyers do not see the credit', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const d = ctx.firestore();
      await setDoc(doc(d, 'users/byOwner'), {role: 'customer', active: true, erpOutletId: 'BO1'});
      await setDoc(doc(d, 'users/byBuyer'), {
        role: 'customer',
        active: true,
        erpOutletId: 'BO1',
        buyerOf: 'byOwner',
      });
      await setDoc(doc(d, 'users/byOther'), {role: 'customer', active: true, erpOutletId: 'BO2'});
      await setDoc(doc(d, 'customerCredit/BO1'), {balance: 50});
      await setDoc(doc(d, 'orderApprovals/a1'), {
        ownerUid: 'byOwner',
        buyerUid: 'byBuyer',
        status: 'waiting',
        total: 900,
      });
    });
    await assertSucceeds(getDoc(doc(as('byOwner'), 'users/byBuyer')));
    await assertSucceeds(
      getDocs(query(collection(as('byOwner'), 'users'), where('buyerOf', '==', 'byOwner'))),
    );
    await assertFails(getDoc(doc(as('byOther'), 'users/byBuyer')));
    await assertFails(getDoc(doc(as('byBuyer'), 'users/byOwner')));
    await assertSucceeds(getDoc(doc(as('byOwner'), 'customerCredit/BO1')));
    await assertFails(getDoc(doc(as('byBuyer'), 'customerCredit/BO1')), 'no balance for buyers');
    await assertSucceeds(getDoc(doc(as('byOwner'), 'orderApprovals/a1')));
    await assertSucceeds(getDoc(doc(as('byBuyer'), 'orderApprovals/a1')));
    await assertFails(getDoc(doc(as('byOther'), 'orderApprovals/a1')));
    await assertFails(updateDoc(doc(as('byOwner'), 'orderApprovals/a1'), {status: 'approved'}));
    await assertFails(updateDoc(doc(as('byOwner'), 'users/byBuyer'), {orderLimit: 1}));
    await assertFails(
      setDoc(doc(as('byOwner'), 'users/byNew'), {role: 'customer', buyerOf: 'byOwner'}),
    );
  });
});
