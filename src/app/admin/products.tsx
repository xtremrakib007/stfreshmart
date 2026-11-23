'use client';
import {useState, useEffect} from 'react';
import {
  addDoc,
  collection,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {ref, uploadBytes, getDownloadURL} from 'firebase/storage';
import {db, storage, fns} from '@/lib/firebase';
import {httpsCallable} from 'firebase/functions';
import {useStore} from '@/lib/store';
import {errorMessage, reportError} from '@/lib/errors';
import {UNITS, type PriceSlab, type Product} from '@/lib/types';

type PrivatePrices = {purchasePrice?: number; minPricePcs?: number; minPriceCtn?: number};
type MigrationResult = {
  scanned: number;
  migrated: number;
  staffPricesMigrated: number;
  privateFieldsFound: number;
};
/** The product editor's form: the public product plus staff and admin-only prices. */
type ProductForm = Omit<
  Product,
  'id' | 'promoPrice' | 'staffPrice' | 'priceSlabs' | 'ctnSize' | 'ctnPrice'
> & {
  id?: string;
  promoPrice: number;
  /** Pieces per carton (0 or 1 = not sold by the carton) and the visitor carton price. */
  ctnSize: number;
  ctnPrice: number;
  staffPrice: number;
  purchasePrice: number;
  minPricePcs: number;
  minPriceCtn: number;
  priceSlabs: PriceSlab[];
};
const NUMERIC_FIELDS = [
  'stock',
  'retailPrice',
  'promoPrice',
  'staffPrice',
  'purchasePrice',
  'minPricePcs',
  'minPriceCtn',
  'ctnSize',
  'ctnPrice',
] as const;
const blank: ProductForm = {
  sku: '',
  name: '',
  category: 'Beef',
  description: '',
  unit: 'KG',
  stock: 0,
  retailPrice: 0,
  promoPrice: 0,
  staffPrice: 0,
  ctnSize: 0,
  ctnPrice: 0,
  purchasePrice: 0,
  minPricePcs: 0,
  minPriceCtn: 0,
  priceSlabs: [],
  imageUrl: '',
  status: 'active',
};
export function Products() {
  const {products, role, user} = useStore();
  const [f, setF] = useState<ProductForm>(blank);
  const [msg, setMsg] = useState('');
  const [old, setOld] = useState<{stock: number; retail: number; staff: number} | null>(null);
  const [uploading, setUploading] = useState(false);
  const [adjustingStock, setAdjustingStock] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [migrationPreview, setMigrationPreview] = useState<MigrationResult | null>(null);
  const [privatePrices, setPrivatePrices] = useState<Record<string, PrivatePrices>>({});
  useEffect(() => {
    if (role !== 'admin') {
      setPrivatePrices({});
      return;
    }
    let active = true;
    getDocs(collection(db, 'productPrivate'))
      .then((s) => {
        if (active) {
          const next: Record<string, PrivatePrices> = {};
          s.docs.forEach((d) => {
            next[d.id] = d.data();
          });
          setPrivatePrices(next);
        }
      })
      .catch((e) => {
        reportError('admin:products:private-prices', e);
        if (active) setMsg('Could not load private product costs. Check admin permissions.');
      });
    return () => {
      active = false;
    };
  }, [role]);
  const k =
    (n: keyof ProductForm) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setF({
        ...f,
        [n]: (NUMERIC_FIELDS as readonly string[]).includes(n) ? +e.target.value : e.target.value,
      });

  const updateSlab = (idx: number, field: 'minQty' | 'price' | 'unit', val: number | string) => {
    const slabs = [...(f.priceSlabs || [])];
    slabs[idx] = {...slabs[idx], [field]: val};
    setF({...f, priceSlabs: slabs});
  };
  const addSlab = () => {
    setF({...f, priceSlabs: [...(f.priceSlabs || []), {minQty: 0, price: 0}]});
  };
  const removeSlab = (idx: number) => {
    const slabs = (f.priceSlabs || []).filter((_, i) => i !== idx);
    setF({...f, priceSlabs: slabs});
  };

  async function edit(p: Product) {
    const [staffSnap, privateSnap] = await Promise.all([
      getDoc(doc(db, 'staffPrices', p.id)),
      role === 'admin' ? getDoc(doc(db, 'productPrivate', p.id)) : Promise.resolve(null),
    ]);
    const sp = staffSnap.data()?.price ?? 0;
    const privateData = privateSnap?.exists() ? privateSnap.data() : {};
    setF({
      ...p,
      staffPrice: sp,
      promoPrice: p.promoPrice ?? 0,
      priceSlabs: Array.isArray(p.priceSlabs) ? p.priceSlabs : [],
      ctnSize: p.ctnSize ?? 0,
      ctnPrice: p.ctnPrice ?? 0,
      purchasePrice: privateData?.purchasePrice ?? 0,
      minPricePcs: privateData?.minPricePcs ?? 0,
      minPriceCtn: privateData?.minPriceCtn ?? 0,
    });
    setOld({stock: p.stock, retail: p.retailPrice, staff: sp});
  }
  async function save() {
    if (!f.sku.trim() || !f.name.trim()) {
      setMsg('SKU and name are required.');
      return;
    }
    const numericFields = NUMERIC_FIELDS.filter((key) => key !== 'stock');
    if (numericFields.some((key) => !Number.isFinite(Number(f[key])) || Number(f[key]) < 0)) {
      setMsg('Enter valid non-negative numbers for all prices and stock.');
      return;
    }
    try {
      const id = f.sku.trim().toUpperCase();
      const {staffPrice, purchasePrice, minPricePcs, minPriceCtn, ...publicProduct} = f;
      const ctnSize = Math.floor(Number(f.ctnSize)) >= 2 ? Math.floor(Number(f.ctnSize)) : 0;
      if (ctnSize && !(Number(f.ctnPrice) > 0)) {
        setMsg('Enter the carton price, or set pieces per carton to 0.');
        return;
      }
      const cleanSlabs = (publicProduct.priceSlabs || [])
        .filter(
          (s) =>
            Number.isFinite(Number(s.minQty)) &&
            Number(s.minQty) > 0 &&
            Number.isFinite(Number(s.price)) &&
            Number(s.price) > 0,
        )
        .map((s) => ({
          unit: s.unit === 'CTN' ? ('CTN' as const) : ('PCS' as const),
          minQty: Number(s.minQty),
          price: Number(s.price),
        }))
        .sort((a, b) => a.unit.localeCompare(b.unit) || a.minQty - b.minQty);
      if (!ctnSize && cleanSlabs.some((s) => s.unit === 'CTN')) {
        setMsg('Carton slabs need pieces per carton of 2 or more.');
        return;
      }
      const productData = {
        ...publicProduct,
        stock: old ? old.stock : 0,
        // Slabs the ERP manages are kept as they are (edit them in the ERP).
        priceSlabs: f.priceSlabsFrom === 'erp' ? f.priceSlabs : cleanSlabs,
        ctnSize,
        ctnPrice: ctnSize ? Number(f.ctnPrice) : 0,
        // Only meaningful with cartons; otherwise pieces must stay buyable.
        cartonOnly: !!f.cartonOnly && ctnSize > 0,
        sku: id,
        status: publicProduct.status || 'active',
      };
      // Keep the product, price records, private costs, and audit history consistent.
      // If any write fails, none of this save is committed.
      const batch = writeBatch(db);
      batch.set(doc(db, 'products', id), productData);
      batch.set(doc(db, 'staffPrices', id), {price: staffPrice});
      if (role === 'admin') {
        batch.set(doc(db, 'productPrivate', id), {
          purchasePrice: Number(purchasePrice) || 0,
          minPricePcs: Number(minPricePcs) || 0,
          minPriceCtn: Number(minPriceCtn) || 0,
        });
      }
      if (!old || old.retail !== productData.retailPrice || old.staff !== staffPrice)
        batch.set(doc(collection(db, 'priceHistory')), {
          sku: id,
          retailPrice: productData.retailPrice,
          staffPrice,
          at: serverTimestamp(),
        });
      await batch.commit();
      setF(blank);
      setOld(null);
      setMsg('Product saved.');
      if (role === 'admin')
        setPrivatePrices((prev) => ({
          ...prev,
          [id]: {
            purchasePrice: Number(purchasePrice) || 0,
            minPricePcs: Number(minPricePcs) || 0,
            minPriceCtn: Number(minPriceCtn) || 0,
          },
        }));
    } catch (e) {
      reportError('admin:products:save', e);
      setMsg('Could not save. Check your connection and permissions.');
    }
  }
  async function adjustStock(p: Product) {
    const rawDelta = prompt(
      `Stock change for ${p.sku} (use a negative number to remove stock):`,
      '0',
    );
    if (rawDelta === null) return;
    if (
      !/^-?\d+$/.test(rawDelta.trim()) ||
      Number(rawDelta) === 0 ||
      Math.abs(Number(rawDelta)) > 100000
    ) {
      setMsg('Enter a non-zero whole-number stock change within 100000 units.');
      return;
    }
    const reason = prompt('Reason (for example: supplier delivery, damaged goods, stock count):');
    if (reason === null) return;
    if (!reason.trim() || reason.trim().length > 200) {
      setMsg('A reason of 1–200 characters is required.');
      return;
    }
    setAdjustingStock(true);
    setMsg('Saving stock adjustment...');
    try {
      const adjust = httpsCallable(fns, 'adjustStock');
      const result = await adjust({sku: p.sku, delta: Number(rawDelta), reason: reason.trim()});
      const data = result.data as {from: number; to: number};
      setMsg(`${p.sku}: stock adjusted from ${data.from} to ${data.to} ${p.unit}.`);
    } catch (err) {
      reportError('admin:products:adjust-stock', err);
      setMsg(
        (err as {code?: string} | null)?.code === 'functions/failed-precondition'
          ? 'Adjustment rejected: stock cannot become negative.'
          : 'Stock adjustment failed. Check admin permissions and try again.',
      );
    } finally {
      setAdjustingStock(false);
    }
  }

  async function reconcileStockCount(p: Product) {
    const rawCount = prompt(
      `Physical quantity counted for ${p.sku} (system currently shows ${p.stock}):`,
      String(p.stock),
    );
    if (rawCount === null) return;
    if (
      !/^\d+$/.test(rawCount.trim()) ||
      !Number.isSafeInteger(Number(rawCount)) ||
      Number(rawCount) < 0
    ) {
      setMsg('Enter a non-negative whole-number counted quantity.');
      return;
    }
    const reason = prompt(
      'Count note (for example: monthly count, damaged stock found, shelf recount):',
    );
    if (reason === null) return;
    if (!reason.trim() || reason.trim().length > 200) {
      setMsg('A count note of 1–200 characters is required.');
      return;
    }
    setAdjustingStock(true);
    setMsg('Saving physical stock count...');
    try {
      const reconcile = httpsCallable(fns, 'reconcileStockCount');
      const response = await reconcile({
        sku: p.sku,
        expectedStock: Number(p.stock),
        countedStock: Number(rawCount),
        reason: reason.trim(),
      });
      const data = response.data as {from: number; to: number; variance: number};
      const varianceText =
        data.variance === 0
          ? 'no variance'
          : `variance ${data.variance > 0 ? '+' : ''}${data.variance}`;
      setMsg(`${p.sku}: count saved. System ${data.from}, counted ${data.to} (${varianceText}).`);
    } catch (err) {
      reportError('admin:products:stock-count', err);
      setMsg(
        (err as {code?: string} | null)?.code === 'functions/failed-precondition'
          ? 'Count not applied: stock changed since the list loaded. Refresh and recount.'
          : 'Stock count failed. Check admin permissions and try again.',
      );
    } finally {
      setAdjustingStock(false);
    }
  }

  async function receiveStock(p: Product) {
    const rawQuantity = prompt(`Quantity received for ${p.sku}:`, '1');
    if (rawQuantity === null) return;
    if (
      !/^-?\d+$/.test(rawQuantity.trim()) ||
      Number(rawQuantity) < 1 ||
      Number(rawQuantity) > 100000
    ) {
      setMsg('Enter a whole-number quantity from 1 to 100000.');
      return;
    }
    const supplier = prompt('Supplier name:');
    if (supplier === null) return;
    if (!supplier.trim() || supplier.trim().length > 120) {
      setMsg('Supplier name is required (up to 120 characters).');
      return;
    }
    const reference = prompt('Delivery note / invoice reference:');
    if (reference === null) return;
    if (!reference.trim() || reference.trim().length > 80) {
      setMsg('Delivery note or invoice reference is required (up to 80 characters).');
      return;
    }
    setAdjustingStock(true);
    setMsg('Recording supplier delivery...');
    try {
      const receive = httpsCallable(fns, 'receiveStock');
      const response = await receive({
        sku: p.sku,
        quantity: Number(rawQuantity),
        supplier: supplier.trim(),
        reference: reference.trim(),
      });
      const data = response.data as {from: number; to: number; quantity: number; reference: string};
      setMsg(
        `${p.sku}: received ${data.quantity} ${p.unit}; stock ${data.from} → ${data.to} (ref ${data.reference}).`,
      );
    } catch (e) {
      reportError('admin:products:receive-stock', e);
      setMsg(
        'Could not record supplier delivery. Check admin permissions, product SKU, and stock balance.',
      );
    } finally {
      setAdjustingStock(false);
    }
  }

  // ERP products: the stock lives in the ERP (one stock for the shop, the
  // Sales App, RsPOS and WhatsApp). A change asked for here is sent to the ERP,
  // posted in its stock ledger (large ones wait for an ERP admin's approval)
  // and comes back here within a few minutes. Inventory → "Sent to the ERP".
  async function sendStockToErp(p: Product, kind: 'receive' | 'adjust' | 'count') {
    if (!p.erpProductId) {
      setMsg('This product has no ERP link. Change its stock in the ERP.');
      return;
    }
    let type: 'receipt' | 'adjust_in' | 'adjust_out' | 'count';
    let qty = 0,
      countedQty = 0,
      reason = '',
      supplier = '',
      reference = '';
    if (kind === 'receive') {
      const raw = prompt(`Quantity received for ${p.sku} (${p.unit}):`, '1');
      if (raw === null) return;
      if (!/^\d+$/.test(raw.trim()) || Number(raw) < 1 || Number(raw) > 100000) {
        setMsg('Enter a whole-number quantity from 1 to 100000.');
        return;
      }
      supplier = (prompt('Supplier name:') || '').trim().slice(0, 120);
      reference = (prompt('Delivery note / invoice reference (optional):') || '')
        .trim()
        .slice(0, 80);
      if (!supplier) {
        setMsg('Supplier name is required.');
        return;
      }
      type = 'receipt';
      qty = Number(raw);
      reason = `Received in the online shop from ${supplier}${reference ? ` (${reference})` : ''}`;
    } else if (kind === 'adjust') {
      const raw = prompt(
        `Stock change for ${p.sku} in ${p.unit} (use a negative number to remove stock):`,
        '0',
      );
      if (raw === null) return;
      if (!/^-?\d+$/.test(raw.trim()) || Number(raw) === 0 || Math.abs(Number(raw)) > 100000) {
        setMsg('Enter a non-zero whole-number stock change within 100000 units.');
        return;
      }
      reason = (prompt('Reason (for example: damaged goods, found stock):') || '').trim();
      if (!reason || reason.length > 200) {
        setMsg('A reason of 1–200 characters is required.');
        return;
      }
      type = Number(raw) > 0 ? 'adjust_in' : 'adjust_out';
      qty = Math.abs(Number(raw));
    } else {
      const raw = prompt(
        `Physical quantity on hand for ${p.sku} in ${p.unit} (the shop shows ${p.stock} available to sell):`,
        String(p.stock),
      );
      if (raw === null) return;
      if (!/^\d+$/.test(raw.trim()) || Number(raw) > 1000000) {
        setMsg('Enter a non-negative whole-number counted quantity.');
        return;
      }
      reason = (prompt('Count note (for example: monthly count, shelf recount):') || '').trim();
      if (!reason || reason.length > 200) {
        setMsg('A count note of 1–200 characters is required.');
        return;
      }
      type = 'count';
      countedQty = Number(raw);
    }
    setAdjustingStock(true);
    try {
      await addDoc(collection(db, 'erpStockRequests'), {
        sku: p.sku,
        erpProductId: p.erpProductId,
        name: p.name,
        type,
        ...(type === 'count' ? {countedQty} : {qty}),
        reason: reason.slice(0, 300),
        ...(supplier ? {supplier} : {}),
        ...(reference ? {reference} : {}),
        requestedBy: user?.uid || '',
        requestedByName: (user?.displayName || user?.email || 'Shop admin').slice(0, 80),
        status: 'new',
        createdAt: serverTimestamp(),
      });
      setMsg(
        `${p.sku}: sent to the ERP. The new stock shows here once the ERP has posted it (large changes wait for an ERP admin's approval). See Inventory → Sent to the ERP.`,
      );
    } catch (e) {
      reportError('admin:products:erp-stock', e);
      setMsg('Could not send the stock change to the ERP. Check your connection and try again.');
    } finally {
      setAdjustingStock(false);
    }
  }

  async function upload(file: File) {
    setUploading(true);
    setMsg('Uploading image...');
    try {
      const r = ref(storage, `products/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`);
      await uploadBytes(r, file);
      const url = await getDownloadURL(r);
      setF((prev) => ({...prev, imageUrl: url}));
      setMsg('Image uploaded! Click "Save product" to apply.');
    } catch (err) {
      reportError('admin:products:photo', err);
      setMsg('Photo upload failed: ' + errorMessage(err, 'Images under 5 MB only.'));
    } finally {
      setUploading(false);
    }
  }
  async function previewPrivateFields() {
    setMigrating(true);
    setMsg('Previewing legacy private price fields...');
    try {
      const runMigration = httpsCallable(fns, 'migratePrivateProductFields');
      const result = await runMigration({dryRun: true});
      const data = result.data as MigrationResult;
      setMigrationPreview(data);
      setMsg(
        `Preview only: ${data.scanned} products scanned; ${data.migrated} would be cleaned; ${data.privateFieldsFound} private fields found; ${data.staffPricesMigrated} staff prices would be migrated. No changes made.`,
      );
    } catch (e) {
      reportError('admin:products:migration-preview', e);
      setMsg('Migration preview failed. No changes were made.');
    } finally {
      setMigrating(false);
    }
  }

  async function migratePrivateFields() {
    if (
      !confirm(
        'Move legacy product cost and minimum-price fields into the admin-only collection? Back up Firestore and review the preview first.',
      )
    )
      return;
    setMigrating(true);
    setMsg('Migrating private product fields...');
    try {
      const runMigration = httpsCallable(fns, 'migratePrivateProductFields');
      const result = await runMigration({dryRun: false});
      const data = result.data as {scanned: number; migrated: number; staffPricesMigrated: number};
      const privateSnap = await getDocs(collection(db, 'productPrivate'));
      const next: Record<string, PrivatePrices> = {};
      privateSnap.docs.forEach((d) => {
        next[d.id] = d.data();
      });
      setPrivatePrices(next);
      setMigrationPreview(null);
      setMsg(
        `Migration complete: scanned ${data.scanned} products; cleaned ${data.migrated} products; staff prices migrated: ${data.staffPricesMigrated}. Verify sample documents before deploying rules.`,
      );
    } catch (e) {
      reportError('admin:products:migration', e);
      setMsg('Migration failed. Do not deploy the new security rules until this is resolved.');
    } finally {
      setMigrating(false);
    }
  }

  const [search, setSearch] = useState('');

  const filteredProducts = products.filter((p) =>
    (p.name + p.sku + (p.category || '')).toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      {/* Frozen / Sticky Form Panel */}
      <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-2 rounded-xl border border-line bg-white p-4 shadow-sm max-h-[calc(100vh-6rem)] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-line pb-2">
          <h2 className="font-bold text-base text-ink">
            {old ? '✏️ Edit Product' : '✨ New Product'}
          </h2>
          {old && (
            <span className="text-xs bg-brine/10 text-brine px-2 py-0.5 rounded font-mono font-bold">
              {f.sku}
            </span>
          )}
        </div>
        {(['sku', 'name', 'description', 'imageUrl'] as const).map((n) => (
          <input
            key={n}
            className="inp"
            placeholder={n}
            value={f[n]}
            disabled={!!old && n === 'sku'}
            onChange={k(n)}
          />
        ))}
        <div className="grid grid-cols-2 gap-2 rounded border border-line p-2">
          <p className="col-span-2 text-xs font-semibold text-ink/70">
            Details shown to shoppers (kept when the ERP syncs)
          </p>
          <input
            className="inp"
            placeholder="Brand"
            value={f.brand || ''}
            onChange={(e) => setF({...f, brand: e.target.value.slice(0, 60)})}
          />
          <input
            className="inp"
            placeholder="Pack size (e.g. 24 × 325ml)"
            value={f.packSize || ''}
            onChange={(e) => setF({...f, packSize: e.target.value.slice(0, 60)})}
          />
          <input
            className="inp"
            placeholder="Origin (e.g. Malaysia)"
            value={f.origin || ''}
            onChange={(e) => setF({...f, origin: e.target.value.slice(0, 60)})}
          />
          <select
            className="inp"
            value={f.storage || ''}
            onChange={(e) => setF({...f, storage: e.target.value as Product['storage']})}
          >
            <option value="">Storage: not set</option>
            <option value="frozen">❄️ Frozen</option>
            <option value="chilled">🧊 Chilled</option>
            <option value="ambient">📦 Room temperature</option>
          </select>
          <label className="col-span-2 block text-sm">
            <span className="text-xs text-ink/60">
              Minimum order (pieces; cartons count as their pieces; blank = none)
            </span>
            <input
              type="number"
              min={0}
              className="inp"
              value={f.minQty || ''}
              onChange={(e) => setF({...f, minQty: Math.max(0, Math.floor(+e.target.value || 0))})}
            />
          </label>
          <label className="col-span-2 inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!f.halal}
              onChange={(e) => setF({...f, halal: e.target.checked})}
            />
            Halal certified
          </label>
          <label className="col-span-2 inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!f.newArrival}
              onChange={(e) => setF({...f, newArrival: e.target.checked})}
            />
            Show in New arrivals
          </label>
        </div>
        <div className="space-y-1">
          <label className="lbl">Product photo</label>
          <input
            type="file"
            accept="image/*"
            disabled={uploading}
            onChange={(e) => e.target.files && upload(e.target.files[0])}
          />
          {uploading && (
            <p className="text-xs text-brine font-medium animate-pulse">
              Uploading photo, please wait...
            </p>
          )}
          {f.imageUrl && (
            <div className="mt-2 flex items-center gap-3 rounded border border-line bg-frost p-2">
              <img
                src={f.imageUrl}
                alt="preview"
                className="h-14 w-14 rounded border border-line bg-white object-contain"
              />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-ink truncate">Photo loaded</p>
                <button
                  type="button"
                  onClick={() => setF({...f, imageUrl: ''})}
                  className="text-xs text-label hover:underline"
                >
                  Remove
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="lbl">Category</label>
            <input
              list="category-options"
              className="inp"
              placeholder="Category (e.g. FROZEN)"
              value={f.category}
              onChange={k('category')}
            />
            <datalist id="category-options">
              {Array.from(
                new Set(
                  [
                    'FROZEN',
                    'SOFT DRINKS',
                    'RUNCHIT',
                    'DRY',
                    'FRUITS',
                    'FRESH',
                    'SPICES',
                    'COSMETICS',
                    'BEVERAGE',
                    'TOBACCO',
                    'MINYAK',
                    'Beef',
                    'Mutton',
                    'Fish',
                    'Poultry',
                    'Drinks',
                    'General',
                    ...products.map((p) => p.category),
                  ].filter(Boolean),
                ),
              ).map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="lbl">Unit</label>
            <input
              list="unit-options"
              className="inp"
              placeholder="Unit (e.g. PCS, CTN, KG)"
              value={f.unit}
              onChange={k('unit')}
            />
            <datalist id="unit-options">
              {Array.from(
                new Set(
                  [
                    ...UNITS,
                    'PCS',
                    'CTN',
                    'BOX',
                    'PACK',
                    'BTL',
                    'CAN',
                    'TIN',
                    ...products.map((p) => p.unit),
                  ].filter(Boolean),
                ),
              ).map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="lbl">Stock (managed separately)</label>
            <input type="number" className="inp" value={f.stock ?? 0} readOnly />
            <p className="mt-1 text-xs text-ink/60">
              Use Receive stock, Adjust stock, or Count stock to change inventory with an audit
              record.
            </p>
          </div>
          <div>
            <label className="lbl">Retail Price (RM)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              className="inp"
              value={f.retailPrice}
              onChange={k('retailPrice')}
            />
          </div>
          <div>
            <label className="lbl">
              🔥 Promo Price (RM) <span className="font-normal text-ink/50">0 = no promo</span>
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              className="inp text-red-700 font-semibold"
              value={f.promoPrice}
              onChange={k('promoPrice')}
            />
          </div>
          <div>
            <label className="lbl">Staff Price (RM)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              className="inp"
              value={f.staffPrice}
              onChange={k('staffPrice')}
            />
          </div>
          {role === 'admin' && (
            <>
              <div>
                <label className="lbl">Purchase Cost (RM) [Admin only]</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="inp text-emerald-800 font-semibold"
                  value={f.purchasePrice}
                  onChange={k('purchasePrice')}
                />
              </div>
              <div>
                <label className="lbl">Min Price PCS (RM) [Admin only]</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="inp text-amber-800 font-semibold"
                  value={f.minPricePcs}
                  onChange={k('minPricePcs')}
                />
              </div>
              <div>
                <label className="lbl">Min Price CTN (RM) [Admin only]</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="inp text-indigo-800 font-semibold"
                  value={f.minPriceCtn}
                  onChange={k('minPriceCtn')}
                />
              </div>
            </>
          )}
          <select className="inp self-end" value={f.status} onChange={k('status')}>
            <option value="active">Visible</option>
            <option value="hidden">Hidden</option>
          </select>
          <div>
            <label className="lbl">Pieces per carton</label>
            <input
              type="number"
              min={0}
              className="inp"
              value={f.ctnSize || ''}
              placeholder="0 = by the piece only"
              disabled={!!f.erpManaged}
              onChange={k('ctnSize')}
            />
          </div>
          <div>
            <label className="lbl">Carton price, visitors (RM)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              className="inp"
              value={f.ctnPrice || ''}
              disabled={!!f.erpManaged}
              onChange={k('ctnPrice')}
            />
          </div>
          <label className="col-span-full flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!f.cartonOnly}
              disabled={!!f.erpManaged}
              onChange={(e) => setF({...f, cartonOnly: e.target.checked})}
            />
            Carton only on the website (no single pieces, for anyone)
          </label>
          {f.erpManaged && (
            <p className="col-span-full text-[11px] text-ink/50">
              Carton size, carton only, carton prices and wholesale prices of ERP products are set
              in the ERP (product → Online shop prices).
            </p>
          )}
        </div>

        {/* Price Slabs UI */}
        <div className="rounded border border-line bg-frost/50 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <label className="lbl mb-0 font-bold text-xs">📊 Visitor price slabs</label>
            <button
              hidden={f.priceSlabsFrom === 'erp'}
              type="button"
              onClick={addSlab}
              className="text-xs btn-alt py-0.5 px-2 font-semibold text-brine border-brine/40 hover:bg-brine/10"
            >
              + Add
            </button>
          </div>
          {f.priceSlabsFrom === 'erp' ? (
            <p className="text-[11px] text-ink/60">
              Set in the ERP:{' '}
              {f.priceSlabs
                .map(
                  (s) =>
                    `${s.minQty}+ ${s.unit === 'CTN' ? 'CTN' : f.unit} @ RM${Number(s.price).toFixed(2)}`,
                )
                .join(' · ')}
              . Change them on the ERP product (Online shop prices).
            </p>
          ) : !f.priceSlabs || f.priceSlabs.length === 0 ? (
            <p className="text-[11px] text-ink/40 italic">
              No slabs. Click &ldquo;+ Add&rdquo; to add quantity tiers.
            </p>
          ) : (
            <div className="space-y-1.5">
              {f.priceSlabs.map((s, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-ink/70 w-8">T{idx + 1}:</span>
                  <select
                    className="inp text-xs py-1 w-20"
                    aria-label="Slab unit"
                    value={s.unit === 'CTN' ? 'CTN' : 'PCS'}
                    onChange={(e) => updateSlab(idx, 'unit', e.target.value)}
                  >
                    <option value="PCS">{f.unit || 'PCS'}</option>
                    <option value="CTN">CTN</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    className="inp text-xs py-1 w-20"
                    placeholder="Min"
                    value={s.minQty || ''}
                    onChange={(e) => updateSlab(idx, 'minQty', +e.target.value)}
                  />
                  <span className="text-[11px] text-ink/60">@ RM</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="inp text-xs py-1 flex-1 font-semibold text-brine"
                    placeholder="Price"
                    value={s.price || ''}
                    onChange={(e) => updateSlab(idx, 'price', +e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => removeSlab(idx)}
                    className="text-xs text-label hover:underline px-1"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-2 pt-1">
          <button className="btn flex-1" disabled={uploading} onClick={save}>
            {uploading ? 'Uploading...' : 'Save product'}
          </button>
          {old && (
            <button
              className="btn-alt"
              onClick={() => {
                setF(blank);
                setOld(null);
              }}
            >
              Cancel
            </button>
          )}
        </div>
        {role === 'admin' && (
          <>
            <button
              type="button"
              className="btn-alt w-full text-xs"
              disabled={migrating}
              onClick={previewPrivateFields}
            >
              {migrating
                ? 'Checking legacy fields...'
                : '🔎 Preview private price migration (read-only)'}
            </button>
            <button
              type="button"
              className="btn-alt w-full text-xs"
              disabled={migrating || !migrationPreview}
              onClick={migratePrivateFields}
            >
              {migrating ? 'Migrating private fields...' : '🔐 Run private price migration'}
            </button>
            {migrationPreview && (
              <p className="text-xs text-ink/60">
                Preview last run: {migrationPreview.scanned} scanned · {migrationPreview.migrated}{' '}
                public records to clean · {migrationPreview.privateFieldsFound} private fields ·{' '}
                {migrationPreview.staffPricesMigrated} staff prices to migrate. This preview is
                read-only and may become stale if products change.
              </p>
            )}
          </>
        )}
        {msg && (
          <p role="status" className="text-xs font-medium text-brine">
            {msg}
          </p>
        )}
      </div>

      {/* Scrollable Products List with Search */}
      <div className="lg:col-span-7 space-y-3">
        <div className="sticky top-20 z-10 bg-frost/95 pb-2 backdrop-blur">
          <div className="relative">
            <input
              type="text"
              className="inp pl-8"
              placeholder="Search products by name, SKU, or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="absolute left-2.5 top-2.5 text-xs text-ink/40">🔍</span>
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-2.5 text-xs text-ink/50 hover:text-ink"
              >
                ✕
              </button>
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs text-ink/60 px-1">
            <span>
              Showing <strong>{filteredProducts.length}</strong> of {products.length} products
            </span>
            {search && <span>Filtered by &quot;{search}&quot;</span>}
          </div>
        </div>

        <div className="max-h-[calc(100vh-10rem)] overflow-y-auto rounded-xl border border-line bg-white shadow-sm divide-y divide-line">
          {filteredProducts.length === 0 ? (
            <p className="p-8 text-center text-sm text-ink/50">No products match your search.</p>
          ) : (
            filteredProducts.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-3 p-3 text-sm hover:bg-frost/40 transition-colors"
              >
                {p.imageUrl ? (
                  <img
                    src={p.imageUrl}
                    alt=""
                    className="h-12 w-12 shrink-0 rounded border border-line bg-white object-contain p-0.5"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-frost text-base">
                    📦
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="truncate">
                    <span className="font-semibold">{p.sku}</span> · {p.name} ·{' '}
                    <span className="text-ink/70">
                      {p.stock} {p.unit}
                    </span>
                    {p.status === 'hidden' && (
                      <span className="text-xs text-label font-medium ml-1">(hidden)</span>
                    )}
                  </p>
                  <div className="flex flex-wrap gap-1.5 text-xs mt-1">
                    <span className="font-semibold text-ink">
                      Retail: RM{p.retailPrice?.toFixed(2)}
                    </span>
                    {p.promoPrice ? (
                      <span className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded font-medium border border-red-200">
                        🔥 Promo: RM{p.promoPrice.toFixed(2)}
                      </span>
                    ) : null}
                    {Array.isArray(p.priceSlabs) && p.priceSlabs.length > 0 && (
                      <span
                        className="bg-blue-50 text-blue-800 px-1.5 py-0.5 rounded font-medium border border-blue-200"
                        title={p.priceSlabs
                          .map((s) => `≥${s.minQty}: RM${s.price.toFixed(2)}`)
                          .join(' | ')}
                      >
                        📊 {p.priceSlabs.length} Slabs (from RM
                        {Math.min(...p.priceSlabs.map((s) => s.price)).toFixed(2)})
                      </span>
                    )}
                    {role === 'admin' && privatePrices[p.id]?.purchasePrice ? (
                      <span className="bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded font-medium border border-emerald-200">
                        Cost: RM{privatePrices[p.id]?.purchasePrice?.toFixed(2)}
                      </span>
                    ) : null}
                    {role === 'admin' && privatePrices[p.id]?.minPricePcs ? (
                      <span className="bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded font-medium border border-amber-200">
                        Min PCS: RM{privatePrices[p.id]?.minPricePcs?.toFixed(2)}
                      </span>
                    ) : null}
                    {role === 'admin' && privatePrices[p.id]?.minPriceCtn ? (
                      <span className="bg-indigo-50 text-indigo-800 px-1.5 py-0.5 rounded font-medium border border-indigo-200">
                        Min CTN: RM{privatePrices[p.id]?.minPriceCtn?.toFixed(2)}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => edit(p)}
                    className="text-xs font-semibold btn-alt py-1 px-2.5"
                  >
                    Edit
                  </button>
                  {role === 'admin' && !p.erpManaged && (
                    <button
                      disabled={adjustingStock}
                      onClick={() => adjustStock(p)}
                      className="text-xs font-semibold btn-alt py-1 px-2.5 disabled:opacity-50"
                    >
                      {adjustingStock ? 'Saving...' : 'Adjust stock'}
                    </button>
                  )}
                  {role === 'admin' && !p.erpManaged && (
                    <button
                      disabled={adjustingStock}
                      onClick={() => receiveStock(p)}
                      className="text-xs font-semibold btn-alt py-1 px-2.5 disabled:opacity-50"
                    >
                      {adjustingStock ? 'Saving...' : 'Receive stock'}
                    </button>
                  )}
                  {role === 'admin' && !p.erpManaged && (
                    <button
                      disabled={adjustingStock}
                      onClick={() => reconcileStockCount(p)}
                      className="text-xs font-semibold btn-alt py-1 px-2.5 disabled:opacity-50"
                    >
                      {adjustingStock ? 'Saving...' : 'Count stock'}
                    </button>
                  )}
                  {role === 'admin' && p.erpManaged && (
                    <>
                      <button
                        disabled={adjustingStock}
                        onClick={() => sendStockToErp(p, 'receive')}
                        title="Sent to the ERP and posted in its stock ledger"
                        className="text-xs font-semibold btn-alt py-1 px-2.5 disabled:opacity-50"
                      >
                        Receive stock
                      </button>
                      <button
                        disabled={adjustingStock}
                        onClick={() => sendStockToErp(p, 'adjust')}
                        title="Sent to the ERP and posted in its stock ledger"
                        className="text-xs font-semibold btn-alt py-1 px-2.5 disabled:opacity-50"
                      >
                        Adjust stock
                      </button>
                      <button
                        disabled={adjustingStock}
                        onClick={() => sendStockToErp(p, 'count')}
                        title="Sent to the ERP and posted in its stock ledger"
                        className="text-xs font-semibold btn-alt py-1 px-2.5 disabled:opacity-50"
                      >
                        Count stock
                      </button>
                    </>
                  )}
                  {p.erpManaged && role !== 'admin' && (
                    <span
                      className="text-xs text-ink/60"
                      title="Name, photo, price and stock come from the ERP"
                    >
                      Stock from ERP
                    </span>
                  )}
                  {role === 'admin' && (
                    <button
                      onClick={() =>
                        confirm('Delete this product?') && deleteDoc(doc(db, 'products', p.id))
                      }
                      className="text-xs text-label hover:underline p-1"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
