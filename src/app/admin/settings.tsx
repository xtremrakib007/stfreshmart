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
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {ref, uploadBytes, getDownloadURL} from 'firebase/storage';
import {db, storage} from '@/lib/firebase';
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
