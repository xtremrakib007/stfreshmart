'use client';
// Make a banner in the shop: take or choose a photo, add a headline and
// products with their prices, and it draws a finished banner (1600×600) that
// is saved as one picture, so it looks the same on every phone and computer.
import {useEffect, useMemo, useRef, useState} from 'react';
import {addDoc, collection} from 'firebase/firestore';
import {ref, uploadBytes, getDownloadURL} from 'firebase/storage';
import {db, storage} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {errorMessage, reportError} from '@/lib/errors';
import type {Product} from '@/lib/types';

const W = 1600;
const H = 600;
const THEMES = {
  green: {name: 'Green', from: 'rgba(20,52,56,0.92)', solid: '#1F5C63', tag: '#C8352B'},
  red: {name: 'Red', from: 'rgba(120,24,18,0.9)', solid: '#C8352B', tag: '#14272B'},
  dark: {name: 'Dark', from: 'rgba(10,18,20,0.9)', solid: '#14272B', tag: '#C8352B'},
} as const;
type Theme = keyof typeof THEMES;
type Item = {id: string; name: string; price: string};

const money = (cur: string, p: Product) => {
  const promo = p.promoPrice && p.promoPrice > 0 && p.promoPrice < p.retailPrice;
  return `${cur}${(promo ? p.promoPrice! : p.retailPrice).toFixed(2)}`;
};

function roundRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** Text cut to fit a width, with … */
function fit(c: CanvasRenderingContext2D, text: string, max: number) {
  if (c.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && c.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}

/** Words wrapped into at most `lines` lines. */
function wrap(c: CanvasRenderingContext2D, text: string, max: number, lines: number) {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? line + ' ' + word : word;
    if (c.measureText(next).width <= max || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    kept[lines - 1] = fit(c, out.slice(lines - 1).join(' '), max);
    return kept;
  }
  return out;
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = fail;
    im.src = src;
  });

export function BannerMaker({
  nextOrder,
  onDone,
}: {
  nextOrder: number;
  onDone: (msg: string) => void;
}) {
  const {products, settings} = useStore();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [focus, setFocus] = useState<'left' | 'center' | 'right'>('center');
  const [tag, setTag] = useState('PROMOTION');
  const [headline, setHeadline] = useState('');
  const [sub, setSub] = useState('');
  const [theme, setTheme] = useState<Theme>('green');
  const [items, setItems] = useState<Item[]>([]);
  const [find, setFind] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadImage(settings.logoUrl || '/logo.png')
      .then(setLogo)
      .catch(() => setLogo(null));
  }, [settings.logoUrl]);

  const matches = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => p.status !== 'hidden' && !items.some((i) => i.id === p.id))
      .filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q))
      .slice(0, 8);
  }, [find, products, items]);

  // Draw the banner whenever something changes.
  useEffect(() => {
    const cv = canvas.current;
    const c = cv?.getContext('2d');
    if (!cv || !c) return;
    const t = THEMES[theme];
    const font = getComputedStyle(document.body).fontFamily || 'sans-serif';
    c.clearRect(0, 0, W, H);
    // Photo, filling the banner (cover), or the theme colour.
    if (photo) {
      const s = Math.max(W / photo.width, H / photo.height);
      const w = photo.width * s;
      const h = photo.height * s;
      const x = focus === 'left' ? 0 : focus === 'right' ? W - w : (W - w) / 2;
      c.drawImage(photo, x, (H - h) / 2, w, h);
    } else {
      const g = c.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, t.solid);
      g.addColorStop(1, '#14272B');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
    // Shade on the left so the words read well on any photo.
    const shade = c.createLinearGradient(0, 0, W * 0.75, 0);
    shade.addColorStop(0, t.from);
    shade.addColorStop(0.55, t.from.replace(/[\d.]+\)$/, '0.55)'));
    shade.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = shade;
    c.fillRect(0, 0, W, H);

    const left = 70;
    let y = 64;
    // Logo on a white pill
    if (logo) {
      const lh = 70;
      const lw = Math.min(220, (logo.width / logo.height) * lh);
      c.fillStyle = 'rgba(255,255,255,0.95)';
      roundRect(c, left - 14, y - 10, lw + 28, lh + 20, 18);
      c.fill();
      c.drawImage(logo, left, y, lw, lh);
      y += lh + 44;
    }
    // Tag
    if (tag.trim()) {
      c.font = `800 30px ${font}`;
      const tw = c.measureText(tag.trim().toUpperCase()).width;
      c.fillStyle = t.tag;
      roundRect(c, left, y, tw + 36, 48, 24);
      c.fill();
      c.fillStyle = '#fff';
      c.textBaseline = 'middle';
      c.fillText(tag.trim().toUpperCase(), left + 18, y + 25);
      y += 72;
    }
    // Headline and line under it
    c.textBaseline = 'top';
    c.fillStyle = '#fff';
    c.shadowColor = 'rgba(0,0,0,0.35)';
    c.shadowBlur = 12;
    const big = items.length > 2 ? 72 : 88;
    c.font = `800 ${big}px ${font}`;
    for (const line of wrap(c, headline.trim() || 'Your headline here', 860, 2)) {
      c.fillText(line, left, y);
      y += big * 1.08;
    }
    if (sub.trim()) {
      c.font = `500 34px ${font}`;
      c.fillStyle = 'rgba(255,255,255,0.9)';
      for (const line of wrap(c, sub.trim(), 860, 2)) {
        y += 6;
        c.fillText(line, left, y);
        y += 40;
      }
    }
    c.shadowBlur = 0;
    // Products with their prices, as white cards along the bottom.
    if (items.length) {
      const cols = items.length > 2 ? 2 : items.length;
      const cw = cols === 1 ? 560 : 430;
      const ch = 74;
      const gap = 16;
      const rows = Math.ceil(items.length / cols);
      const top = H - 44 - rows * ch - (rows - 1) * gap;
      items.forEach((it, i) => {
        const x = left + (i % cols) * (cw + gap);
        const yy = top + Math.floor(i / cols) * (ch + gap);
        c.fillStyle = 'rgba(255,255,255,0.96)';
        roundRect(c, x, yy, cw, ch, 16);
        c.fill();
        c.font = `800 32px ${font}`;
        const pw = c.measureText(it.price).width + 30;
        c.fillStyle = THEMES[theme].tag;
        roundRect(c, x + cw - pw - 12, yy + 12, pw, ch - 24, 12);
        c.fill();
        c.fillStyle = '#fff';
        c.textBaseline = 'middle';
        c.fillText(it.price, x + cw - pw + 3, yy + ch / 2 + 1);
        c.fillStyle = '#14272B';
        c.font = `700 28px ${font}`;
        c.fillText(fit(c, it.name, cw - pw - 48), x + 20, yy + ch / 2 + 1);
        c.textBaseline = 'top';
      });
    }
  }, [photo, logo, focus, tag, headline, sub, theme, items]);

  function pickPhoto(file?: File) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    loadImage(url)
      .then(setPhoto)
      .catch(() => onDone('That photo could not be opened. Try a JPG or PNG.'));
  }

  async function save() {
    const cv = canvas.current;
    if (!cv) return;
    if (!headline.trim()) return onDone('Add a headline first.');
    setSaving(true);
    try {
      const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/jpeg', 0.88));
      if (!blob) throw new Error('Could not make the picture.');
      const r = ref(storage, `banners/made-${Date.now()}.jpg`);
      await uploadBytes(r, blob, {contentType: 'image/jpeg'});
      await addDoc(collection(db, 'banners'), {
        imageUrl: await getDownloadURL(r),
        title: headline.trim().slice(0, 120),
        active: true,
        order: nextOrder,
        createdAt: new Date(),
      });
      onDone('Banner made and added to the shop!');
      setHeadline('');
      setSub('');
      setItems([]);
      setPhoto(null);
    } catch (e) {
      reportError('admin:banner-maker', e);
      onDone('Could not save the banner: ' + errorMessage(e, 'check your connection.'));
    } finally {
      setSaving(false);
    }
  }

  const fileBtn = 'btn-alt cursor-pointer px-3 py-1.5 text-sm';
  return (
    <div className="space-y-3 rounded-xl border border-brine/30 bg-white p-4">
      <p className="font-bold">✨ Make a banner</p>
      <canvas
        ref={canvas}
        width={W}
        height={H}
        className="w-full rounded-lg border border-line bg-frost"
        aria-label="Banner preview"
      />
      <div className="flex flex-wrap items-center gap-2">
        <label className={fileBtn}>
          📷 Take photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => pickPhoto(e.target.files?.[0])}
          />
        </label>
        <label className={fileBtn}>
          🖼️ Choose photo
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => pickPhoto(e.target.files?.[0])}
          />
        </label>
        {photo && (
          <>
            <select
              className="inp w-auto py-1.5 text-sm"
              value={focus}
              onChange={(e) => setFocus(e.target.value as typeof focus)}
              aria-label="Photo position"
            >
              <option value="left">Photo: left side</option>
              <option value="center">Photo: middle</option>
              <option value="right">Photo: right side</option>
            </select>
            <button className="text-sm text-label hover:underline" onClick={() => setPhoto(null)}>
              Remove photo
            </button>
          </>
        )}
        <select
          className="inp w-auto py-1.5 text-sm"
          value={theme}
          onChange={(e) => setTheme(e.target.value as Theme)}
          aria-label="Colour"
        >
          {Object.entries(THEMES).map(([k, v]) => (
            <option key={k} value={k}>
              {`Colour: ${v.name}`}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
        <input
          className="inp"
          placeholder="Tag, e.g. PROMOTION"
          maxLength={20}
          value={tag}
          onChange={(e) => setTag(e.target.value)}
        />
        <input
          className="inp"
          placeholder="Headline, e.g. Weekend Chicken Deals"
          maxLength={60}
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
        />
      </div>
      <input
        className="inp"
        placeholder="Extra line (optional), e.g. While stocks last · Free delivery above RM300"
        maxLength={90}
        value={sub}
        onChange={(e) => setSub(e.target.value)}
      />
      <div className="space-y-2">
        <p className="text-sm font-semibold">Products on the banner (up to 4)</p>
        {items.map((it, i) => (
          <div key={it.id} className="flex items-center gap-2">
            <input
              className="inp flex-1 py-1.5 text-sm"
              value={it.name}
              maxLength={40}
              aria-label="Product name on the banner"
              onChange={(e) =>
                setItems(items.map((x, j) => (j === i ? {...x, name: e.target.value} : x)))
              }
            />
            <input
              className="inp w-28 py-1.5 text-sm"
              value={it.price}
              maxLength={14}
              aria-label="Price on the banner"
              onChange={(e) =>
                setItems(items.map((x, j) => (j === i ? {...x, price: e.target.value} : x)))
              }
            />
            <button
              className="px-2 text-label"
              aria-label="Remove product"
              onClick={() => setItems(items.filter((_, j) => j !== i))}
            >
              ✕
            </button>
          </div>
        ))}
        {items.length < 4 && (
          <div className="relative">
            <input
              className="inp text-sm"
              placeholder="🔍 Find a product to add…"
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
            {matches.length > 0 && (
              <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-line bg-white shadow-lg">
                {matches.map((p) => (
                  <button
                    key={p.id}
                    className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-frost"
                    onClick={() => {
                      setItems([
                        ...items,
                        {id: p.id, name: p.name, price: money(settings.currency, p)},
                      ]);
                      setFind('');
                    }}
                  >
                    <span className="truncate" translate="no">
                      {p.name}
                    </span>
                    <span className="shrink-0 font-semibold">{money(settings.currency, p)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <button className="btn w-full sm:w-auto" disabled={saving} onClick={save}>
        {saving ? 'Saving…' : 'Add this banner to the shop'}
      </button>
    </div>
  );
}
