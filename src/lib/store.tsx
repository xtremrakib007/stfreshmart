'use client';
import {createContext, useContext, useEffect, useMemo, useState, ReactNode} from 'react';
import {onAuthStateChanged, User} from 'firebase/auth';
import {collection, doc, getDoc, onSnapshot, query, where} from 'firebase/firestore';
import {auth, db} from './firebase';
import {takeSsoTicket, redeemSso} from './sso';
import {reportError} from './errors';
import type {PriceSlab, Product, Role, Settings} from './types';
const DEF: Settings = {
  companyName: 'Sairah Trading Sdn Bhd',
  whatsappNumber: '',
  lowStockThreshold: 10,
  currency: 'RM',
};
type Cart = Record<string, number>;
type PriceMap = Record<string, number>;
const NO_PRICES: PriceMap = {};
const NO_PRODUCTS: Product[] = [];

/** Reads a {price} collection (staffPrices, memberPrices) into a SKU -> price map. */
function priceMap(docs: {id: string; data: () => {price?: number}}[]): PriceMap {
  const m: PriceMap = {};
  for (const d of docs) {
    const price = d.data().price;
    if (typeof price === 'number') m[d.id] = price;
  }
  return m;
}
interface Ctx {
  user: User | null;
  role: Role;
  member: boolean;
  mustChangePassword: boolean;
  portalUrl: string;
  products: Product[];
  settings: Settings;
  cart: Cart;
  price: (p: Product, qty?: number) => number;
  stockState: (p: Product) => 'In Stock' | 'Low Stock' | 'Out Of Stock';
  setQty: (id: string, q: number) => void;
  clear: () => void;
  count: number;
  /** Problems loading the account, catalogue or prices, worded for the shopper. */
  problems: string[];
}
type ProblemKey = 'account' | 'sso' | 'products' | 'staffPrices' | 'memberPrices';
// Only the STSB customer portal may be shown (the link is written by the ERP link).
const PORTAL_RE =
  /^https:\/\/(sales\.stfreshmart\.my|stfm-sales\.web\.app)\/customer\?t=[a-f0-9]{32}$/;
const C = createContext<Ctx>(null as unknown as Ctx);
export const useStore = () => useContext(C);
export function Providers({children}: {children: ReactNode}) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<Role>('customer');
  // Snapshot data is tagged with the role or account it was loaded for, so after
  // a log in or out nothing from the previous account is shown or priced with.
  const [productData, setProductData] = useState<{role: Role; items: Product[]} | null>(null);
  const [staffData, setStaffData] = useState<{role: Role; prices: PriceMap} | null>(null);
  const [settings, setSettings] = useState<Settings>(DEF);
  const [cart, setCart] = useState<Cart>({});
  // Registered customers (accounts made from ERP outlets) see member prices.
  const [member, setMember] = useState(false);
  const [mustChangePassword, setMustChange] = useState(false);
  // The customer's own portal in the STSB system (orders, deliveries, invoices, balance).
  const [portalUrl, setPortalUrl] = useState('');
  const [memberData, setMemberData] = useState<{uid: string; prices: PriceMap} | null>(null);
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
  useEffect(
    () =>
      onAuthStateChanged(auth, async (u) => {
        setUser(u);
        setRole('customer');
        setMember(false);
        setMustChange(false);
        setPortalUrl('');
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
            setMember(d.role === 'customer');
            setMustChange(d.role === 'customer' && d.mustChangePassword === true);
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
        setMemberData({uid, prices: priceMap(s.docs)});
      },
      (e) =>
        fail(
          'memberPrices',
          'Could not load your member prices. The checkout total will still be correct.',
          e,
        ),
    );
  }, [member, uid]);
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
  useEffect(() => {
    if (role === 'customer') return;
    return onSnapshot(
      collection(db, 'staffPrices'),
      (s) => {
        recover('staffPrices');
        setStaffData({role, prices: priceMap(s.docs)});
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
  const staff = role !== 'customer' && staffData?.role === role ? staffData.prices : NO_PRICES;
  const memberPrices = member && memberData?.uid === uid ? memberData.prices : NO_PRICES;
  // Price problems only matter while the account still uses those prices.
  const problems = useMemo(
    () =>
      (Object.entries(problemMap) as [ProblemKey, string][])
        .filter(([k]) =>
          k === 'staffPrices' ? role !== 'customer' : k === 'memberPrices' ? member : true,
        )
        .map(([, message]) => message),
    [problemMap, role, member],
  );
  // Quantity tiers, highest first, worked out once per catalogue update rather than per price.
  const tiers = useMemo(() => {
    const m = new Map<string, PriceSlab[]>();
    for (const p of products)
      if (Array.isArray(p.priceSlabs) && p.priceSlabs.length)
        m.set(
          p.id,
          p.priceSlabs
            .filter((s) => s.minQty > 0 && s.price > 0)
            .sort((a, b) => b.minQty - a.minQty),
        );
    return m;
  }, [products]);
  const v = useMemo<Ctx>(
    () => ({
      user,
      role,
      member,
      mustChangePassword,
      portalUrl,
      products,
      settings,
      cart,
      price: (p, q) => {
        if (role !== 'customer' && staff[p.id] != null) return staff[p.id];
        const quantity = q ?? (cart[p.id] || 1);
        let price = p.retailPrice;
        const match = tiers.get(p.id)?.find((s) => quantity >= s.minQty);
        if (match) price = match.price;
        else if (p.promoPrice && p.promoPrice > 0) price = p.promoPrice;
        // Same rule as the createOrder function: the member price when lower.
        const mp = member ? memberPrices[p.id] : undefined;
        if (mp != null && mp > 0) price = Math.min(price, mp);
        return price;
      },
      stockState: (p) =>
        p.stock <= 0
          ? 'Out Of Stock'
          : p.stock <= settings.lowStockThreshold
            ? 'Low Stock'
            : 'In Stock',
      setQty: (id, q) =>
        setCart((c) => {
          const n = {...c};
          if (q <= 0) delete n[id];
          else n[id] = q;
          return n;
        }),
      clear: () => setCart({}),
      count: Object.keys(cart).length,
      problems,
    }),
    [
      user,
      role,
      member,
      mustChangePassword,
      portalUrl,
      products,
      settings,
      cart,
      staff,
      memberPrices,
      tiers,
      problems,
    ],
  );
  return <C.Provider value={v}>{children}</C.Provider>;
}
