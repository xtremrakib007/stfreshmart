'use client';
import {staffRoleOf} from './staff-roles';
import {createContext, useContext, useEffect, useMemo, useState, ReactNode} from 'react';
import {onAuthStateChanged, User} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import {auth, db} from './firebase';
import {takeSsoTicket, redeemSso} from './sso';
import {reportError} from './errors';
import {track} from './analytics';
import {LOC} from './country';
import {usable as loyaltyUsable} from './loyalty';
import {
  CTN,
  PCS,
  piecesFor,
  priceBreaks,
  sellsCartons,
  sellsPieces,
  unitPrice,
  type PriceList,
  type StaffPrice,
  type Tier,
  type Unit,
} from './pricing';
import type {Product, Role, Settings} from './types';
import {apply as applyOffers, hints as offerHints, isLive as isOfferLive} from './offers';
const DEF: Settings = {
  companyName: 'Sairah Trading Sdn Bhd',
  whatsappNumber: '',
  lowStockThreshold: 10,
  currency: LOC.symbol,
};
/**
 * Quantities by cart key: the product id for pieces, `${id}@CTN` for cartons.
 * Carts saved before cartons existed hold piece keys only, so they still work.
 */
type Cart = Record<string, number>;
export const cartKey = (id: string, unit: Unit = PCS) => (unit === CTN ? `${id}@${CTN}` : id);
const parseKey = (key: string): {id: string; unit: Unit} =>
  key.endsWith(`@${CTN}`) ? {id: key.slice(0, -(CTN.length + 1)), unit: CTN} : {id: key, unit: PCS};

/** One cart line, priced. */
export interface CartLine {
  key: string;
  product: Product;
  unit: Unit;
  qty: number;
  /** Price of one piece or one carton. */
  price: number;
  /** Pieces the line takes from stock. */
  pieces: number;
}

/** A shop offer (ERP → Shop offers), as functions/offers.js reads it. */
export interface Offer {
  id: string;
  name: string;
  kind: 'single' | 'mix';
  skus: string[];
  unit: 'CTN' | 'PCS';
  steps: {minQty: number; pct?: number; off?: number}[];
  tiers?: string[];
  startDate?: string;
  endDate?: string;
  active: boolean;
}
/** An offer on the cart, and what it takes off. */
export interface AppliedOffer {
  id: string;
  name: string;
  label: string;
  amount: number;
}
/** "Add N more" for an offer's next step. */
export interface OfferHint {
  id: string;
  name: string;
  kind: 'single' | 'mix';
  unit: string;
  need: number;
  label: string;
  reached: string;
  skus: string[];
}

/** One product in the cart: its cartons and pieces together (e.g. 2 CTN + 5 BTL). */
export interface CartItem {
  product: Product;
  ctnQty: number;
  pcsQty: number;
  /** Price of one carton / one piece at these quantities (0 when that part is empty). */
  ctnPrice: number;
  pcsPrice: number;
  total: number;
  /** Pieces it takes from stock. */
  pieces: number;
}

type ListMap<T> = Record<string, T>;
const NO_LISTS: ListMap<never> = {};
const NO_PRODUCTS: Product[] = [];

/** Reads a price list collection (staffPrices, memberPrices, wholesalePrices) by SKU. */
function listMap<T>(docs: {id: string; data: () => unknown}[]): ListMap<T> {
  const m: ListMap<T> = {};
  for (const d of docs) m[d.id] = d.data() as T;
  return m;
}
export interface CreditEntry {
  date: string;
  ref: string;
  detail: string;
  amount: number;
}
export interface StoreCredit {
  /** What can be spent now (held credit for orders on their way taken off). */
  usable: number;
  entries: CreditEntry[];
  /** Whether cash on delivery is allowed now (the ERP's checks; functions/pay-guard.js). */
  account?: AccountStanding | null;
}
export interface AccountStanding {
  payLater: boolean;
  reason: string;
  limit?: number;
  outstanding?: number;
  room?: number | null;
  overdueAmount?: number;
  overdueBills?: number;
  oldest?: string;
}
export interface PointsEntry {
  type: 'earn' | 'spend' | 'adjust' | 'referral';
  points: number;
  ref?: string;
  note?: string;
  at?: string;
}
export interface Points {
  balance: number;
  /** What can be spent now (points held for orders on their way taken off). */
  usable: number;
  history: PointsEntry[];
}
/** Credit in hand, less what is held for orders the ERP has not taken yet. */
export function usableCredit(d: {available?: number; pending?: Record<string, number>} | null) {
  if (!d) return 0;
  const held = Object.values(d.pending || {}).reduce((s, v) => s + Math.max(0, Number(v) || 0), 0);
  return Math.max(0, Math.round(((Number(d.available) || 0) - held) * 100) / 100);
}
interface Ctx {
  user: User | null;
  role: Role;
  /** Staff job role (sr, office, rm, storeman, delivery); '' for admins and customers. */
  staffRole: string;
  /** Which prices this visitor gets (see functions/pricing.js). */
  tier: Tier;
  member: boolean;
  mustChangePassword: boolean;
  /** Signed up on the shop; visitor prices until staff approve the business. */
  pendingApproval: boolean;
  portalUrl: string;
  /** A buyer of a business account (functions/buyers.js): their order limit (null = none). */
  buyer: {limit: number | null; businessName: string} | null;
  /** Account credit from the ERP (functions/store-credit.js); null when none. */
  credit: StoreCredit | null;
  /** Loyalty points (functions/loyalty.js); null when not logged in as a customer. */
  points: Points | null;
  products: Product[];
  settings: Settings;
  cart: Cart;
  /** Lines in the cart whose product is in the catalogue, priced for this visitor. */
  lines: CartLine[];
  /** The cart by product: one entry per product with its cartons and pieces. */
  items: CartItem[];
  /** Price of one piece (or one carton) at a quantity; the cart's quantity when left out. */
  price: (p: Product, qty?: number, unit?: Unit) => number;
  /** Whether the price comes from the customer's own ERP price list (lower than without it). */
  ownPrice: (p: Product, qty?: number, unit?: Unit) => boolean;
  /** The customer's own ERP prices, by SKU, with the price list's name. */
  ownPrices: Record<string, {price: number; ctnPrice?: number; listName: string}>;
  /** Where the price changes with quantity, for this visitor: [{minQty, price}]. */
  breaks: (p: Product, unit?: Unit) => {minQty: number; price: number}[];
  stockState: (p: Product) => 'In Stock' | 'Low Stock' | 'Out Of Stock';
  qtyOf: (id: string, unit?: Unit) => number;
  setQty: (id: string, q: number, unit?: Unit) => void;
  clear: () => void;
  count: number;
  /** Live shop offers (mix and match, quantity steps) for this visitor. */
  offers: Offer[];
  /** What the offers take off this cart. */
  offerDiscount: {amount: number; applied: AppliedOffer[]};
  /** "Add N more" for the cart's offers; with a sku, that product's offers. */
  hintsFor: (sku?: string) => OfferHint[];
  /** Problems loading the account, catalogue or prices, worded for the shopper. */
  problems: string[];
}
type ProblemKey =
  | 'account'
  | 'sso'
  | 'products'
  | 'staffPrices'
  | 'memberPrices'
  | 'wholesalePrices'
  | 'customerPrices';
// Only the STSB customer portal may be shown (the link is written by the ERP link).
const PORTAL_RE =
  /^https:\/\/(sales\.stfreshmart\.my|stfm-sales\.web\.app)\/customer\?t=[a-f0-9]{32}$/;
const C = createContext<Ctx>(null as unknown as Ctx);
export const useStore = () => useContext(C);
export function Providers({children}: {children: ReactNode}) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<Role>('customer');
  const [staffRole, setStaffRole] = useState('');
  // Snapshot data is tagged with the role or account it was loaded for, so after
  // a log in or out nothing from the previous account is shown or priced with.
  const [productData, setProductData] = useState<{role: Role; items: Product[]} | null>(null);
  const [staffData, setStaffData] = useState<{role: Role; lists: ListMap<StaffPrice>} | null>(null);
  const [settings, setSettings] = useState<Settings>(DEF);
  const [cart, setCart] = useState<Cart>({});
  // Registered customers (accounts made from ERP outlets) see member prices;
  // those the ERP marked wholesale also see wholesale prices.
  const [member, setMember] = useState(false);
  const [wholesale, setWholesale] = useState(false);
  const [mustChangePassword, setMustChange] = useState(false);
  const [pendingApproval, setPendingApproval] = useState(false);
  // The customer's own portal in the STSB system (orders, deliveries, invoices, balance).
  const [portalUrl, setPortalUrl] = useState('');
  const [buyer, setBuyer] = useState<{limit: number | null; businessName: string} | null>(null);
  const [memberData, setMemberData] = useState<{uid: string; lists: ListMap<PriceList>} | null>(
    null,
  );
  const [wholesaleData, setWholesaleData] = useState<{
    uid: string;
    lists: ListMap<PriceList>;
  } | null>(null);
  // The customer's own ERP price list (customerPrices for their outlet), by SKU.
  const [outletId, setOutletId] = useState('');
  const [customerData, setCustomerData] = useState<{
    uid: string;
    lists: ListMap<PriceList>;
    names: Record<string, string>;
  } | null>(null);
  const [problemMap, setProblemMap] = useState<Partial<Record<ProblemKey, string>>>({});
  const fail = (key: ProblemKey, message: string, error: unknown) => {
    reportError(`store:${key}`, error);
    setProblemMap((m) => ({...m, [key]: message}));
  };
  const recover = (key: ProblemKey) =>
    setProblemMap((m) => {
      if (!(key in m)) return m;
      const next = {...m};
      delete next[key];
      return next;
    });
  useEffect(() => {
    // The saved cart is read after the first render so the static HTML and the
    // first client render match.
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
      setCart(JSON.parse(localStorage.getItem('fh-cart') || '{}'));
    } catch {}
  }, []);
  // Opened from the STSB Sales App Catalogue: log in as staff.
  useEffect(() => {
    const t = takeSsoTicket();
    if (t)
      redeemSso(t).catch((e) =>
        fail('sso', 'Could not log you in from the Sales App. Open the catalogue again.', e),
      );
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem('fh-cart', JSON.stringify(cart));
    } catch {}
  }, [cart]);
  // A signed-in customer's cart size, for one reminder a few hours after they
  // leave it (functions/repeat-orders.js). Written only when the cart changes,
  // so opening the site again does not start the wait over.
  const cartUid = user && role === 'customer' ? user.uid : '';
  useEffect(() => {
    if (!cartUid) return;
    const count = Object.keys(cart).length;
    const sig = `${cartUid}:${JSON.stringify(cart)}`;
    let last = '';
    try {
      last = localStorage.getItem('fh-cart-sent') || '';
    } catch {}
    if (sig === last) return;
    const t = setTimeout(() => {
      setDoc(doc(db, 'carts', cartUid), {
        count: Math.min(100, count),
        updatedAt: serverTimestamp(),
        ...(count > 0 ? {remindAfter: Timestamp.fromMillis(Date.now() + 3 * 3600000)} : {}),
      })
        .then(() => {
          try {
            localStorage.setItem('fh-cart-sent', sig);
          } catch {}
        })
        .catch((e) => reportError('cart:save', e));
    }, 8000);
    return () => clearTimeout(t);
  }, [cart, cartUid]);
  useEffect(
    () =>
      onAuthStateChanged(auth, async (u) => {
        setUser(u);
        setRole('customer');
        setStaffRole('');
        setMember(false);
        setWholesale(false);
        setOutletId('');
        setMustChange(false);
        setPendingApproval(false);
        setPortalUrl('');
        setBuyer(null);
        recover('account');
        if (u) {
          let s;
          try {
            s = await getDoc(doc(db, 'users', u.uid));
          } catch (e) {
            fail(
              'account',
              'Could not load your account, so visitor prices are shown. Reload the page to try again.',
              e,
            );
            return;
          }
          // Ignore a lookup that finishes after the user has changed (logged out or switched).
          if (auth.currentUser?.uid !== u.uid) return;
          const d = s.data();
          if (s.exists() && d?.active) {
            setRole(d.role);
            setStaffRole(staffRoleOf(d));
            // A business that signed up on the shop sees visitor prices until approved.
            const approved = d.role === 'customer' && d.signupPending !== true;
            setPendingApproval(d.role === 'customer' && d.signupPending === true);
            setMember(approved);
            setWholesale(approved && d.priceTier === 'wholesale');
            setOutletId(approved ? String(d.erpOutletId || '') : '');
            setMustChange(d.role === 'customer' && d.mustChangePassword === true);
            setBuyer(
              d.role === 'customer' && d.buyerOf
                ? {
                    limit: d.orderLimit == null ? null : Number(d.orderLimit),
                    businessName: String(d.businessName || ''),
                  }
                : null,
            );
            setPortalUrl(
              d.role === 'customer' &&
                d.mustChangePassword !== true &&
                PORTAL_RE.test(String(d.portalUrl || ''))
                ? d.portalUrl
                : '',
            );
          }
        }
      }),
    [],
  );
  const uid = user?.uid || '';
  useEffect(() => {
    if (!member || !uid) return;
    return onSnapshot(
      collection(db, 'memberPrices'),
      (s) => {
        recover('memberPrices');
        setMemberData({uid, lists: listMap<PriceList>(s.docs)});
      },
      (e) =>
        fail(
          'memberPrices',
          'Could not load your member prices. The checkout total will still be correct.',
          e,
        ),
    );
  }, [member, uid]);
  // Loyalty points: the balance and the latest changes.
  const [points, setPoints] = useState<Points | null>(null);
  useEffect(() => {
    if (!uid || role !== 'customer') {
      setPoints(null);
      return;
    }
    let history: PointsEntry[] = [];
    let main: {balance?: number; held?: Record<string, number>} | null = null;
    const show = () =>
      setPoints({
        balance: Math.max(0, Math.floor(Number(main?.balance) || 0)),
        usable: loyaltyUsable(main),
        history,
      });
    const offMain = onSnapshot(
      doc(db, 'loyalty', uid),
      (s) => {
        main = s.exists() ? (s.data() as typeof main) : null;
        show();
      },
      () => setPoints(null),
    );
    const offHistory = onSnapshot(
      query(collection(db, 'loyalty', uid, 'history'), orderBy('at', 'desc'), limit(10)),
      (s) => {
        history = s.docs.map((d) => {
          const x = d.data();
          const at = x.at && typeof x.at.toDate === 'function' ? x.at.toDate() : null;
          return {
            type: x.type,
            points: Number(x.points) || 0,
            ref: x.ref,
            note: x.note,
            at: at ? LOC.dayStr(at) : '',
          };
        });
        show();
      },
      () => {},
    );
    return () => {
      offMain();
      offHistory();
    };
  }, [uid, role]);
  // Account credit (credit notes and payments beyond the bills), kept by the ERP.
  const [credit, setCredit] = useState<StoreCredit | null>(null);
  useEffect(() => {
    // Buyers do not see the business's balance or credit (functions/buyers.js).
    if (!member || !uid || !outletId || buyer) {
      setCredit(null);
      return;
    }
    return onSnapshot(
      doc(db, 'customerCredit', outletId),
      (s) => {
        const d = s.exists() ? s.data() : null;
        setCredit(
          d
            ? {
                usable: usableCredit(d),
                entries: Array.isArray(d.entries) ? (d.entries as CreditEntry[]).slice(0, 20) : [],
                account:
                  d.account && typeof d.account === 'object'
                    ? (d.account as AccountStanding)
                    : null,
              }
            : null,
        );
      },
      () => setCredit(null),
    );
  }, [member, uid, outletId, buyer]);
  useEffect(() => {
    if (!member || !uid || !outletId) return;
    return onSnapshot(
      query(collection(db, 'customerPrices'), where('outletId', '==', outletId)),
      (s) => {
        recover('customerPrices');
        const m: ListMap<PriceList> = {};
        const names: Record<string, string> = {};
        for (const d of s.docs) {
          const x = d.data() as PriceList & {sku?: string; listName?: string};
          if (x.sku) {
            m[x.sku] = {price: x.price, ctnPrice: x.ctnPrice};
            names[x.sku] = String(x.listName || '');
          }
        }
        setCustomerData({uid, lists: m, names});
      },
      (e) =>
        fail(
          'customerPrices',
          'Could not load your own prices. The checkout total will still be correct.',
          e,
        ),
    );
  }, [member, uid, outletId]);
  useEffect(() => {
    if (!wholesale || !uid) return;
    return onSnapshot(
      collection(db, 'wholesalePrices'),
      (s) => {
        recover('wholesalePrices');
        setWholesaleData({uid, lists: listMap<PriceList>(s.docs)});
      },
      (e) =>
        fail(
          'wholesalePrices',
          'Could not load your wholesale prices. The checkout total will still be correct.',
          e,
        ),
    );
  }, [wholesale, uid]);
  useEffect(
    () =>
      onSnapshot(
        role === 'admin'
          ? collection(db, 'products')
          : query(collection(db, 'products'), where('status', '==', 'active')),
        (s) => {
          recover('products');
          setProductData({
            role,
            items: s.docs.map((d) => {
              const data = d.data();
              if (role !== 'admin') {
                delete data.purchasePrice;
                delete data.minPricePcs;
                delete data.minPriceCtn;
              }
              return {id: d.id, ...data} as Product;
            }),
          });
        },
        (e) =>
          fail(
            'products',
            'Could not load the product list. Check your connection and reload the page.',
            e,
          ),
      ),
    [role],
  );
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'settings', 'main'),
        (s) => s.exists() && setSettings({...DEF, ...s.data()} as Settings),
        // The built-in defaults stay in use; nothing the shopper needs to act on.
        (e) => reportError('store:settings', e),
      ),
    [],
  );
  // Shop offers (from the ERP). Nothing the shopper needs to act on when they fail.
  const [offers, setOffers] = useState<Offer[]>([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'offers'), where('active', '==', true)),
        (s) => setOffers(s.docs.map((d) => ({...(d.data() as Offer), id: d.id}))),
        (e) => reportError('store:offers', e),
      ),
    [],
  );
  useEffect(() => {
    if (role === 'customer') return;
    return onSnapshot(
      collection(db, 'staffPrices'),
      (s) => {
        recover('staffPrices');
        setStaffData({role, lists: listMap<StaffPrice>(s.docs)});
      },
      (e) =>
        fail(
          'staffPrices',
          'Could not load staff prices, so visitor prices are shown. Reload the page to try again.',
          e,
        ),
    );
  }, [role]);
  const products = productData?.role === role ? productData.items : NO_PRODUCTS;
  const tier: Tier =
    role !== 'customer' ? 'staff' : wholesale ? 'wholesale' : member ? 'member' : 'visitor';
  const staffLists: ListMap<StaffPrice> =
    tier === 'staff' && staffData?.role === role ? staffData.lists : NO_LISTS;
  const memberLists: ListMap<PriceList> =
    member && memberData?.uid === uid ? memberData.lists : NO_LISTS;
  const wholesaleLists: ListMap<PriceList> =
    wholesale && wholesaleData?.uid === uid ? wholesaleData.lists : NO_LISTS;
  const customerLists: ListMap<PriceList> =
    member && outletId && customerData?.uid === uid ? customerData.lists : NO_LISTS;
  // Price problems only matter while the account still uses those prices.
  const problems = useMemo(
    () =>
      (Object.entries(problemMap) as [ProblemKey, string][])
        .filter(([k]) =>
          k === 'staffPrices'
            ? role !== 'customer'
            : k === 'memberPrices' || k === 'customerPrices'
              ? member
              : k === 'wholesalePrices'
                ? wholesale
                : true,
        )
        .map(([, message]) => message),
    [problemMap, role, member, wholesale],
  );
  const v = useMemo<Ctx>(() => {
    // The rule in functions/pricing.js, the same one checkout charges by.
    const args = (p: Product) => ({
      product: p,
      tier,
      member: memberLists[p.id] || null,
      wholesale: wholesaleLists[p.id] || null,
      staff: staffLists[p.id] || null,
      customer: customerLists[p.id] || null,
    });
    const qtyOf = (id: string, unit: Unit = PCS) => cart[cartKey(id, unit)] || 0;
    const price = (p: Product, q?: number, unit: Unit = PCS) =>
      unitPrice({...args(p), unit, qty: q ?? (qtyOf(p.id, unit) || 1)});
    const byId = new Map(products.map((p) => [p.id, p]));
    const lines: CartLine[] = [];
    for (const [key, qty] of Object.entries(cart)) {
      const {id, unit} = parseKey(key);
      const product = byId.get(id);
      // Cartons no longer sold online, and pieces of carton-only products, drop
      // out (checkout would refuse them).
      if (
        !product ||
        qty <= 0 ||
        (unit === CTN && !sellsCartons(product)) ||
        (unit === PCS && !sellsPieces(product))
      )
        continue;
      lines.push({
        key,
        product,
        unit,
        qty,
        price: price(product, qty, unit),
        pieces: piecesFor(product, unit, qty),
      });
    }
    // One entry per product, in the order products were first added.
    const itemMap = new Map<string, CartItem>();
    for (const l of lines) {
      const it = itemMap.get(l.product.id) || {
        product: l.product,
        ctnQty: 0,
        pcsQty: 0,
        ctnPrice: 0,
        pcsPrice: 0,
        total: 0,
        pieces: 0,
      };
      if (l.unit === CTN) {
        it.ctnQty = l.qty;
        it.ctnPrice = l.price;
      } else {
        it.pcsQty = l.qty;
        it.pcsPrice = l.price;
      }
      it.total += l.qty * l.price;
      it.pieces += l.pieces;
      itemMap.set(l.product.id, it);
    }
    const items = [...itemMap.values()];
    // Offers: the same rule checkout charges by (functions/offers.js).
    const offerLines = lines.map((l) => ({
      sku: l.product.id,
      unit: l.unit,
      qty: l.qty,
      price: l.price,
      pieces: l.pieces,
    }));
    const offerCtx = {tier, date: LOC.dayStr(new Date()), currency: settings.currency};
    const offerDiscount = applyOffers(offers, offerLines, offerCtx);
    return {
      offers: offers.filter((o) => isOfferLive(o, offerCtx)),
      offerDiscount,
      hintsFor: (sku?: string) =>
        offerHints(offers, offerLines, sku ? {...offerCtx, sku} : offerCtx),
      user,
      role,
      staffRole,
      tier,
      member,
      mustChangePassword,
      pendingApproval,
      portalUrl,
      buyer,
      credit,
      points,
      products,
      settings,
      cart,
      lines,
      items,
      price,
      ownPrice: (p, q, unit = PCS) => {
        if (!customerLists[p.id]) return false;
        const qty = q ?? (qtyOf(p.id, unit) || 1);
        const own = unitPrice({...args(p), unit, qty});
        const without = unitPrice({...args(p), customer: null, unit, qty});
        return Number.isFinite(own) && own < without;
      },
      ownPrices: Object.fromEntries(
        Object.entries(customerLists).map(([sku, l]) => [
          sku,
          {
            price: Number(l.price),
            ...(l.ctnPrice ? {ctnPrice: Number(l.ctnPrice)} : {}),
            listName: (customerData?.names || {})[sku] || '',
          },
        ]),
      ),
      breaks: (p, unit = PCS) => priceBreaks({...args(p), unit}),
      stockState: (p) =>
        p.stock <= 0
          ? 'Out Of Stock'
          : p.stock <= settings.lowStockThreshold
            ? 'Low Stock'
            : 'In Stock',
      qtyOf,
      setQty: (id, q, unit = PCS) =>
        setCart((c) => {
          const n = {...c};
          const key = cartKey(id, unit);
          if (q > (c[key] || 0)) {
            const p = products.find((x) => x.id === id);
            const added = q - (c[key] || 0);
            if (p)
              track('add_to_cart', {
                item_id: id,
                quantity: added,
                value: Math.round(unitPrice({...args(p), unit, qty: q}) * added * 100) / 100,
                currency: settings.currency,
              });
          }
          if (q <= 0) delete n[key];
          else n[key] = q;
          return n;
        }),
      clear: () => setCart({}),
      count: items.length,
      problems,
    };
  }, [
    user,
    role,
    staffRole,
    tier,
    member,
    mustChangePassword,
    pendingApproval,
    portalUrl,
    buyer,
    credit,
    points,
    products,
    settings,
    cart,
    staffLists,
    memberLists,
    wholesaleLists,
    customerLists,
    customerData,
    problems,
    offers,
  ]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
