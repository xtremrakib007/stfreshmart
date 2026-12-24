'use client';
import {useEffect, useState} from 'react';
import {
  doc,
  setDoc,
  collection,
  addDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {ref, uploadBytes, getDownloadURL} from 'firebase/storage';
import {db, fns, storage} from '@/lib/firebase';
import {httpsCallable} from 'firebase/functions';
import {config as loyaltyConfig} from '@/lib/loyalty';
import {useStore} from '@/lib/store';
import {LOC} from '@/lib/country';
import {errorMessage, reportError} from '@/lib/errors';
import type {Banner, Settings} from '@/lib/types';
import {loadLanguages, type Language, type Languages} from '@/lib/lang';
import {WEEKDAYS} from '@/lib/delivery';
import {BannerMaker} from './banner-maker';
import {OnlinePay} from './online-pay';
import {ONLINE_BANKING, QR_NAME} from '@/lib/local';
export function SettingsTab() {
  const {settings} = useStore();
  const [f, setF] = useState<Settings>(settings);
  const [msg, setMsg] = useState('');
  const [langs, setLangs] = useState<Language[]>([]);
  const [engine, setEngine] = useState<Languages | null>(null);
  useEffect(() => setF(settings), [settings]);
  useEffect(() => {
    loadLanguages()
      .then((I) => {
        setEngine(I);
        setLangs(I.choices([], true).filter((l) => l.code !== 'en'));
      })
      .catch(() => setLangs([]));
  }, []);
  const toggleLang = (code: string, on: boolean) =>
    setF({
      ...f,
      languages: on
        ? [...(f.languages || []).filter((c) => c !== code), code]
        : (f.languages || []).filter((c) => c !== code),
    });
  const k = (n: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({...f, [n]: n === 'lowStockThreshold' ? +e.target.value : e.target.value});
  async function logo(file: File) {
    try {
      const r = ref(storage, `logo/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`);
      await uploadBytes(r, file);
      setF({...f, logoUrl: await getDownloadURL(r)});
    } catch (e) {
      reportError('admin:settings:logo', e);
      setMsg('Logo upload failed (images under 5 MB only).');
    }
  }
  async function uploadQr(file: File) {
    try {
      const r = ref(storage, `payment/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`);
      await uploadBytes(r, file);
      setF({...f, qrImageUrl: await getDownloadURL(r)});
    } catch (e) {
      reportError('admin:settings:qr', e);
      setMsg('QR upload failed (images under 5 MB only).');
    }
  }
  async function save() {
    if (!/^\d{9,15}$/.test(String(f.whatsappNumber).replace(/\D/g, ''))) {
      setMsg(
        `Enter the WhatsApp number with country code, e.g. ${LOC.intl(LOC.mobileHint) || '60123456789'}.`,
      );
      return;
    }
    try {
      await setDoc(doc(db, 'settings', 'main'), f);
      setMsg('Settings saved.');
    } catch (e) {
      reportError('admin:settings:save', e);
      setMsg(`Could not save settings: ${errorMessage(e, 'check your connection.')}`);
    }
  }
  const L: [keyof Settings, string][] = [
    ['companyName', 'Company name'],
    ['whatsappNumber', 'WhatsApp number (with country code)'],
    ['supportEmail', 'Support email'],
    ['supportPhone', 'Support phone'],
    ['address', 'Address (shown in the footer)'],
    ['mapUrl', 'Google Maps link (for “Get directions”)'],
    ['hours', 'Opening hours (shown on Contact, e.g. Mon–Sat 8am–6pm)'],
    ['currency', 'Currency'],
    ['lowStockThreshold', 'Low stock threshold'],
  ];
  return (
    <div className="space-y-8">
      {/* General Settings */}
      <div className="max-w-md space-y-3">
        <h2 className="font-bold text-lg">General Settings</h2>
        {L.map(([n, l]) => (
          <div key={n}>
            <label className="lbl">{l}</label>
            <input
              className="inp"
              type={n === 'lowStockThreshold' ? 'number' : 'text'}
              value={String(f[n] ?? '')}
              onChange={k(n)}
            />
          </div>
        ))}
        <div>
          <label className="lbl">Company logo</label>
          {f.logoUrl && <img src={f.logoUrl} alt="" className="mb-2 h-12" />}
          <input
            type="file"
            accept="image/*"
            onChange={(e) => e.target.files && logo(e.target.files[0])}
          />
        </div>
        {ONLINE_BANKING && <OnlinePay />}
        <div className="space-y-2 rounded-lg border border-line p-3">
          <p className="font-semibold">Marketing: Google Analytics and Meta Pixel</p>
          <p className="text-xs text-ink/60">
            Paste the IDs to see visits, add to cart and purchases in Google Analytics and Meta
            (Facebook/Instagram) Ads. Leave blank to switch off.
          </p>
          <input
            className="inp font-mono"
            placeholder="Google Analytics 4 ID, e.g. G-ABC123XYZ"
            value={String(f.gaId ?? '')}
            onChange={(e) => setF({...f, gaId: e.target.value.trim().toUpperCase()})}
          />
          <input
            className="inp font-mono"
            placeholder="Meta Pixel ID, e.g. 123456789012345"
            value={String(f.metaPixelId ?? '')}
            onChange={(e) => setF({...f, metaPixelId: e.target.value.replace(/\D/g, '')})}
          />
        </div>
        <div className="space-y-2 rounded-lg border border-line p-3">
          <p className="font-semibold">{`${QR_NAME} payment`}</p>
          <p className="text-xs text-ink/60">
            Shown at checkout when a customer chooses QR payment. They enter the reference from
            their banking app and can add a photo of the receipt; check it in Orders.
          </p>
          {f.qrImageUrl && (
            <div className="flex items-center gap-3">
              <img
                src={f.qrImageUrl}
                alt="QR"
                className="h-28 w-28 rounded border border-line object-contain"
              />
              <button
                type="button"
                className="text-xs text-label hover:underline"
                onClick={() => setF({...f, qrImageUrl: ''})}
              >
                Remove
              </button>
            </div>
          )}
          <input
            type="file"
            accept="image/*"
            onChange={(e) => e.target.files && uploadQr(e.target.files[0])}
          />
          {(
            [
              ['bankName', 'Bank (e.g. Maybank)'],
              ['accountName', 'Account name'],
              ['bankAccount', 'Account number'],
            ] as const
          ).map(([n, l]) => (
            <div key={n}>
              <label className="lbl">{l}</label>
              <input
                className="inp"
                value={f[n] || ''}
                maxLength={80}
                onChange={(e) => setF({...f, [n]: e.target.value})}
              />
            </div>
          ))}
        </div>
        <div>
          <label className="lbl">About us text (blank: the standard text)</label>
          <textarea
            className="inp"
            rows={4}
            maxLength={3000}
            value={f.aboutText || ''}
            onChange={(e) => setF({...f, aboutText: e.target.value})}
          />
        </div>
        <div className="space-y-2 rounded-lg border border-line p-3">
          <p className="font-semibold">Delivery</p>
          <p className="text-xs text-ink/60">
            Checked at checkout for Standard and Urgent delivery (Pickup is never limited). Leave
            the minimum at 0 and no day ticked for no rules.
          </p>
          <label className="lbl">Minimum order for delivery ({f.currency || 'RM'})</label>
          <input
            className="inp"
            type="number"
            min={0}
            step="0.01"
            value={f.minOrder ?? 0}
            onChange={(e) => setF({...f, minOrder: Math.max(0, Number(e.target.value) || 0)})}
          />
          <label className="lbl">Delivery days (none ticked = every day)</label>
          <div className="flex flex-wrap gap-3 text-sm">
            {WEEKDAYS.map((d, i) => (
              <label key={d} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={(f.deliveryDays || []).includes(i)}
                  onChange={(e) =>
                    setF({
                      ...f,
                      deliveryDays: e.target.checked
                        ? [...(f.deliveryDays || []).filter((x) => x !== i), i].sort()
                        : (f.deliveryDays || []).filter((x) => x !== i),
                    })
                  }
                />
                {d}
              </label>
            ))}
          </div>
          <label className="lbl">Order cut-off for next-day delivery</label>
          <select
            className="inp"
            value={f.cutoffHour ?? 16}
            onChange={(e) => setF({...f, cutoffHour: Number(e.target.value)})}
          >
            {Array.from({length: 24}, (_, h) => (
              <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
            ))}
          </select>
          <DeliveryExtras f={f} setF={setF} />
        </div>
        <LoyaltySettings f={f} setF={setF} />
        <div className="space-y-2 rounded-lg border border-line p-3">
          <p className="font-semibold">🔔 Reorder reminders</p>
          <p className="text-xs text-ink/60">
            From its third order, the shop learns how often each business orders. When one is late
            by a fifth of its usual gap, it gets one reminder at 10 am with its last order ready to
            add to the cart. Customers can turn them off on My account.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.reorder?.enabled !== false}
              onChange={(e) => setF({...f, reorder: {...f.reorder, enabled: e.target.checked}})}
            />
            Send reorder reminders (notification on their phone)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.reorder?.whatsapp === true}
              onChange={(e) => setF({...f, reorder: {...f.reorder, whatsapp: e.target.checked}})}
            />
            Also by WhatsApp (sent by the ERP, when its WhatsApp is set up)
          </label>
        </div>
        {langs.length > 0 && (
          <div>
            <label className="lbl">Languages customers can choose</label>
            <p className="mb-1 text-xs text-ink/60">
              English is always there. Turn a language on once a native speaker has checked it;
              until then only admins see it in the top bar, to review it.
            </p>
            {langs.map((l) => (
              <label key={l.code} className="mr-4 inline-flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={(f.languages || []).includes(l.code)}
                  onChange={(e) => toggleLang(l.code, e.target.checked)}
                />
                <span translate="no">{l.native}</span>
              </label>
            ))}
            {engine && (
              <p className="mt-2 text-sm">
                Review the shop in a language:{' '}
                <select
                  translate="no"
                  className="rounded border border-line bg-white px-1 py-1 text-sm"
                  value={engine.lang}
                  onChange={(e) => engine.set(e.target.value)}
                >
                  {engine.choices([], true).map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.native}
                    </option>
                  ))}
                </select>
              </p>
            )}
          </div>
        )}
        <button className="btn" onClick={save}>
          Save settings
        </button>
        {msg && (
          <p role="status" className="text-sm">
            {msg}
          </p>
        )}
      </div>

      {/* Banner Management */}
      <BannerManager />
    </div>
  );
}

function BannerManager() {
  const [banners, setBanners] = useState<Banner[]>([]);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'banners'), orderBy('order', 'asc')),
      (s) => setBanners(s.docs.map((d) => ({id: d.id, ...d.data()}) as Banner)),
      (e) => {
        reportError('admin:banners', e);
        setMsg('Could not load banners. Reload the page to try again.');
      },
    );
  }, []);

  async function addBanner(file: File) {
    setUploading(true);
    setMsg('Uploading banner...');
    try {
      const r = ref(storage, `banners/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`);
      await uploadBytes(r, file);
      const url = await getDownloadURL(r);
      await addDoc(collection(db, 'banners'), {
        imageUrl: url,
        title: '',
        active: true,
        order: banners.length,
        createdAt: new Date(),
      });
      setMsg('Banner added!');
    } catch (e) {
      reportError('admin:banners:upload', e);
      setMsg('Upload failed: ' + errorMessage(e, 'Image under 5 MB only.'));
    } finally {
      setUploading(false);
    }
  }

  /** Runs a banner change and says so when it does not save. */
  async function change(what: string, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (e) {
      reportError(`admin:banners:${what}`, e);
      setMsg(`Could not ${what}: ${errorMessage(e, 'check your connection and permissions.')}`);
    }
  }

  const toggleActive = (id: string, current: boolean) =>
    change('update the banner', () => updateDoc(doc(db, 'banners', id), {active: !current}));

  const removeBanner = (id: string) => {
    if (!confirm('Delete this banner?')) return;
    return change('delete the banner', () => deleteDoc(doc(db, 'banners', id)));
  };

  const updateTitle = (id: string, title: string) =>
    change('save the banner title', () => updateDoc(doc(db, 'banners', id), {title}));

  const moveUp = (idx: number) => {
    if (idx <= 0) return;
    const b = banners;
    return change('reorder the banners', async () => {
      // Both positions change together, so a failure cannot leave two banners in one slot.
      const batch = writeBatch(db);
      batch.update(doc(db, 'banners', b[idx].id), {order: b[idx - 1].order});
      batch.update(doc(db, 'banners', b[idx - 1].id), {order: b[idx].order});
      await batch.commit();
    });
  };

  return (
    <div className="space-y-3">
      <h2 className="font-bold text-lg">🖼️ Promotion Banners</h2>
      <p className="text-sm text-ink/70">
        Upload banner images that will appear as a carousel on the main storefront page. Recommended
        size: <strong>1200×400px</strong> or wider.
      </p>

      <BannerMaker nextOrder={banners.length} onDone={setMsg} />

      <p className="text-sm text-ink/70">Or upload a banner you made elsewhere:</p>
      <div className="flex items-center gap-3">
        <label className={`btn cursor-pointer ${uploading ? 'opacity-50' : ''}`}>
          {uploading ? 'Uploading...' : '+ Upload Banner'}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={uploading}
            onChange={(e) => e.target.files && addBanner(e.target.files[0])}
          />
        </label>
      </div>

      {banners.length === 0 && (
        <p className="text-sm text-ink/50 py-4">
          No banners yet. Upload your first promotion banner above.
        </p>
      )}

      <div className="space-y-3">
        {banners.map((b, i) => (
          <div
            key={b.id}
            className={
              'flex items-center gap-3 rounded-lg border p-3 ' +
              (b.active ? 'border-brine/30 bg-white' : 'border-line bg-frost/50 opacity-60')
            }
          >
            <img
              src={b.imageUrl}
              alt={b.title || 'Banner'}
              className="h-16 w-28 rounded border border-line object-cover bg-white"
            />
            <div className="flex-1 min-w-0 space-y-1">
              <input
                className="inp text-sm py-1"
                placeholder="Banner title (optional)"
                value={b.title || ''}
                onChange={(e) => updateTitle(b.id, e.target.value)}
              />
              <div className="flex flex-wrap gap-2 text-xs">
                <span
                  className={
                    'rounded px-2 py-0.5 font-medium ' +
                    (b.active ? 'bg-brine/10 text-brine' : 'bg-gray-100 text-gray-500')
                  }
                >
                  {b.active ? '✓ Active' : 'Hidden'}
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <button
                onClick={() => moveUp(i)}
                disabled={i === 0}
                className="text-xs btn-alt py-0.5 px-2 disabled:opacity-30"
                title="Move up"
              >
                ↑
              </button>
              <button
                onClick={() => toggleActive(b.id, b.active)}
                className="text-xs btn-alt py-0.5 px-2"
              >
                {b.active ? 'Hide' : 'Show'}
              </button>
              <button
                onClick={() => removeBanner(b.id)}
                className="text-xs text-label hover:underline py-0.5 px-2"
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>

      {msg && (
        <p role="status" className="text-sm font-medium">
          {msg}
        </p>
      )}
    </div>
  );
}

/** Delivery time slots, the delivery fee by postcode area and free delivery (functions/delivery.js). */
function DeliveryExtras({f, setF}: {f: Settings; setF: (v: Settings) => void}) {
  const slots = f.deliverySlots || [];
  const zones = f.feeZones || [];
  const cur = f.currency || 'RM';
  const setSlot = (i: number, patch: Partial<(typeof slots)[number]>) =>
    setF({...f, deliverySlots: slots.map((x, j) => (j === i ? {...x, ...patch} : x))});
  const setZone = (i: number, patch: Partial<(typeof zones)[number]>) =>
    setF({...f, feeZones: zones.map((x, j) => (j === i ? {...x, ...patch} : x))});
  return (
    <>
      <p className="pt-2 font-semibold">Delivery times</p>
      <p className="text-xs text-ink/60">
        Customers choosing Standard delivery pick one of these times. A limit stops a time taking
        more orders a day; leave it at 0 for no limit. No times: customers only pick the day.
      </p>
      {slots.map((x, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
          <input
            type="time"
            className="inp w-28"
            aria-label="From"
            value={x.from || ''}
            onChange={(e) => setSlot(i, {from: e.target.value})}
          />
          <span>to</span>
          <input
            type="time"
            className="inp w-28"
            aria-label="To"
            value={x.to || ''}
            onChange={(e) => setSlot(i, {to: e.target.value})}
          />
          <label className="inline-flex items-center gap-1">
            Limit
            <input
              type="number"
              min={0}
              className="inp w-20"
              value={x.max ?? 0}
              onChange={(e) =>
                setSlot(i, {max: Math.max(0, Math.floor(Number(e.target.value) || 0))})
              }
            />
          </label>
          <button
            type="button"
            className="text-red-700 underline"
            onClick={() => setF({...f, deliverySlots: slots.filter((_, j) => j !== i)})}
          >
            Remove
          </button>
        </div>
      ))}
      {slots.length < 12 && (
        <button
          type="button"
          className="btn-alt text-sm"
          onClick={() =>
            setF({...f, deliverySlots: [...slots, {from: '09:00', to: '12:00', max: 0}]})
          }
        >
          + Add a delivery time
        </button>
      )}
      <p className="pt-2 font-semibold">Delivery fee</p>
      <p className="text-xs text-ink/60">
        Added to Standard and Urgent orders (never Pickup). An area&apos;s fee applies when the
        postcode matches it; otherwise the standard fee. Postcodes: 50000-50999, 52100, 47*.
      </p>
      <label className="lbl">{`Standard delivery fee (${cur})`}</label>
      <input
        className="inp"
        type="number"
        min={0}
        step="0.01"
        value={f.deliveryFee ?? 0}
        onChange={(e) => setF({...f, deliveryFee: Math.max(0, Number(e.target.value) || 0)})}
      />
      <label className="lbl">{`Free delivery when the order is at least (${cur}, 0 = never)`}</label>
      <input
        className="inp"
        type="number"
        min={0}
        step="0.01"
        value={f.freeDeliveryOver ?? 0}
        onChange={(e) => setF({...f, freeDeliveryOver: Math.max(0, Number(e.target.value) || 0)})}
      />
      {zones.map((z, i) => (
        <div key={i} className="space-y-1 rounded-md border border-line p-2 text-sm">
          <div className="flex gap-2">
            <input
              className="inp flex-1"
              placeholder="Area name, e.g. Kuala Lumpur"
              value={z.name || ''}
              onChange={(e) => setZone(i, {name: e.target.value})}
            />
            <input
              className="inp w-24"
              type="number"
              min={0}
              step="0.01"
              aria-label="Fee"
              value={z.fee ?? 0}
              onChange={(e) => setZone(i, {fee: Math.max(0, Number(e.target.value) || 0)})}
            />
          </div>
          <input
            className="inp"
            placeholder="Postcodes: 50000-50999, 52100, 47*"
            value={z.postcodes || ''}
            onChange={(e) => setZone(i, {postcodes: e.target.value})}
          />
          <button
            type="button"
            className="text-red-700 underline"
            onClick={() => setF({...f, feeZones: zones.filter((_, j) => j !== i)})}
          >
            Remove area
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn-alt text-sm"
        onClick={() => setF({...f, feeZones: [...zones, {name: '', postcodes: '', fee: 0}]})}
      >
        + Add an area with its own fee
      </button>
      {zones.length > 0 && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.zonesOnly === true}
            onChange={(e) => setF({...f, zonesOnly: e.target.checked})}
          />
          Only deliver to the postcodes in these areas
        </label>
      )}
    </>
  );
}

// Loyalty points (functions/loyalty.js): saved with the settings above; an
// admin can also give or take a customer's points, with a reason.
function LoyaltySettings({f, setF}: {f: Settings; setF: (v: Settings) => void}) {
  const cfg = loyaltyConfig(f);
  const l = f.loyalty || {};
  const set = (k: keyof NonNullable<Settings['loyalty']>, v: number | boolean) =>
    setF({...f, loyalty: {...l, [k]: v}});
  const num = (
    k: 'earnRate' | 'redeemRate' | 'minRedeem' | 'maxShare' | 'referralPoints',
    label: string,
  ) => (
    <div>
      <label className="lbl">{label}</label>
      <input
        className="inp"
        type="number"
        min={0}
        value={String(l[k] ?? cfg[k])}
        onChange={(e) => set(k, Math.max(0, Number(e.target.value) || 0))}
      />
    </div>
  );
  const [phone, setPhone] = useState('');
  const [pts, setPts] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function adjust() {
    setBusy(true);
    setMsg('');
    try {
      const r = await httpsCallable<unknown, {balance: number; name: string}>(
        fns,
        'adjustPoints',
      )({phone, points: Math.trunc(Number(pts)), note});
      setMsg(`Done. ${r.data.name || 'The customer'} now has ${r.data.balance} points.`);
      setPts('');
      setNote('');
    } catch (e) {
      setMsg(errorMessage(e, 'Could not change the points. Try again.'));
    }
    setBusy(false);
  }
  return (
    <div className="space-y-3 rounded-lg border border-line p-3">
      <p className="font-semibold">⭐ Loyalty points</p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={l.enabled === true}
          onChange={(e) => set('enabled', e.target.checked)}
        />
        Customers with an account earn and use points
      </label>
      <div className="grid grid-cols-2 gap-3">
        {num('earnRate', `Points earned per ${f.currency || ''}1`)}
        {num('redeemRate', `Points for ${f.currency || ''}1 off`)}
        {num('minRedeem', 'Fewest points to use')}
        {num('maxShare', 'Most of the goods points can pay (%)')}
        {num('referralPoints', 'Referral: points for each side')}
      </div>
      <p className="text-xs text-ink/60">
        {`Points are added when an order is delivered, on the goods paid for (not delivery). ${cfg.redeemRate} points = ${f.currency || ''}1 off. Save the settings to apply.`}
      </p>
      <div className="space-y-2 border-t border-line pt-3">
        <p className="text-sm font-semibold">{"Give or take a customer's points"}</p>
        <div className="grid grid-cols-2 gap-2">
          <input
            className="inp"
            placeholder="Customer's mobile number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <input
            className="inp"
            type="number"
            placeholder="Points (minus to take off)"
            value={pts}
            onChange={(e) => setPts(e.target.value)}
          />
        </div>
        <input
          className="inp"
          placeholder="Reason (the customer sees it)"
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
        />
        <button
          type="button"
          className="btn-alt"
          disabled={busy || !phone.trim() || !Number(pts) || note.trim().length < 3}
          onClick={adjust}
        >
          {busy ? 'Saving…' : 'Change points'}
        </button>
        {msg && <p className="text-sm">{msg}</p>}
      </div>
      <ReferralsAdmin />
    </div>
  );
}

// Who referred whom (functions/referrals.js): cancel one before the points are given.
function ReferralsAdmin() {
  type Row = {
    id: string;
    referrerName: string;
    company: string;
    status: string;
    points?: number;
    reason?: string;
  };
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'referrals'), orderBy('createdAt', 'desc'), limit(50)),
        (s) => setRows(s.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Row, 'id'>)}))),
        () => setRows([]),
      ),
    [],
  );
  async function cancel(r: Row) {
    const reason = window.prompt(`Cancel the referral of ${r.company}? Reason:`);
    if (!reason || reason.trim().length < 3) return;
    try {
      await httpsCallable(fns, 'cancelReferral')({id: r.id, reason: reason.trim()});
      setMsg('Referral cancelled.');
    } catch (e) {
      setMsg(errorMessage(e, 'Could not cancel it. Try again.'));
    }
  }
  const label: Record<string, string> = {
    signed_up: 'Signed up, waiting for the first delivery',
    rewarded: 'Points given',
    cancelled: 'Cancelled',
  };
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-semibold">🤝 Referrals</p>
      {rows.length === 0 ? (
        <p className="text-xs text-ink/60">
          No referrals yet. Customers find their link on My account.
        </p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className="min-w-0">
                <span className="font-medium" translate="no">
                  {r.company}
                </span>
                <span className="block text-xs text-ink/60">
                  <span translate="no">{`by ${r.referrerName || '?'}`}</span>
                  {` · ${label[r.status] || r.status}`}
                  {r.points ? ` · ${r.points} points each` : ''}
                  {r.reason ? ` · ${r.reason}` : ''}
                </span>
              </span>
              {r.status === 'signed_up' && (
                <button type="button" className="btn-alt text-xs" onClick={() => cancel(r)}>
                  Cancel
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  );
}
