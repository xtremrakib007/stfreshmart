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
  const [photos, setPhotos] = useState<HTMLImageElement[]>([]);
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
    const cover = (
      im: HTMLImageElement,
      x: number,
      y: number,
      w: number,
      h: number,
      pos = 'center',
    ) => {
      const sc = Math.max(w / im.width, h / im.height);
      const dw = im.width * sc;
      const dh = im.height * sc;
      const dx = pos === 'left' ? x : pos === 'right' ? x + w - dw : x + (w - dw) / 2;
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      c.drawImage(im, dx, y + (h - dh) / 2, dw, dh);
      c.restore();
    };
    // One photo fills the banner; with more, the first fills it softly and
    // all of them sit as tiles on the right. No photo: the theme colour.
    if (photos.length) {
      cover(photos[0], 0, 0, W, H, focus);
    } else {
      const g = c.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, t.solid);
      g.addColorStop(1, '#14272B');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
    // Shade on the left so the words read well on any photo.
    const shade = c.createLinearGradient(0, 0, W * (photos.length > 1 ? 1 : 0.75), 0);
    shade.addColorStop(0, t.from);
    shade.addColorStop(0.55, t.from.replace(/[\d.]+\)$/, photos.length > 1 ? '0.75)' : '0.55)'));
    shade.addColorStop(
      1,
      photos.length > 1 ? t.from.replace(/[\d.]+\)$/, '0.45)') : 'rgba(0,0,0,0)',
    );
    c.fillStyle = shade;
    c.fillRect(0, 0, W, H);
    let textRight = 930;
    if (photos.length > 1) {
      const X = 990;
      const Y = 36;
      const TW = W - X - 36;
      const TH = H - 2 * Y;
      const g = 14;
      const boxes =
        photos.length === 2
          ? [
              [X, Y, (TW - g) / 2, TH],
              [X + (TW + g) / 2, Y, (TW - g) / 2, TH],
            ]
          : photos.length === 3
            ? [
                [X, Y, (TW - g) / 2, TH],
                [X + (TW + g) / 2, Y, (TW - g) / 2, (TH - g) / 2],
                [X + (TW + g) / 2, Y + (TH + g) / 2, (TW - g) / 2, (TH - g) / 2],
              ]
            : [0, 1, 2, 3].map((i) => [
                X + (i % 2) * ((TW + g) / 2),
                Y + Math.floor(i / 2) * ((TH + g) / 2),
                (TW - g) / 2,
                (TH - g) / 2,
              ]);
      photos.slice(0, 4).forEach((im, i) => {
        const [x, y, w, h] = boxes[i];
        c.fillStyle = '#fff';
        roundRect(c, x - 5, y - 5, w + 10, h + 10, 20);
        c.fill();
        c.save();
        roundRect(c, x, y, w, h, 16);
        c.clip();
        cover(im, x, y, w, h);
        c.restore();
      });
      textRight = X - 50;
    }

    const left = 64;
    const textW = textRight - left;
    // Top row: logo on a white pill, then the tag beside it.
    let x0 = left;
    const top = 44;
    if (logo) {
      const lh = 60;
      const lw = Math.min(190, (logo.width / logo.height) * lh);
      c.fillStyle = 'rgba(255,255,255,0.95)';
      roundRect(c, x0 - 12, top - 8, lw + 24, lh + 16, 16);
      c.fill();
      c.drawImage(logo, x0, top, lw, lh);
      x0 += lw + 34;
    }
    if (tag.trim()) {
      c.font = `800 28px ${font}`;
      const tw = c.measureText(tag.trim().toUpperCase()).width;
      c.fillStyle = t.tag;
      roundRect(c, x0, top + 8, tw + 34, 46, 23);
      c.fill();
      c.fillStyle = '#fff';
      c.textBaseline = 'middle';
      c.fillText(tag.trim().toUpperCase(), x0 + 17, top + 32);
    }
    let y = top + 96;

    // Product cards along the bottom: worked out first, so the words above
    // know how much room they have. Names are shown in full (up to 2 lines).
    const cols = items.length > 2 ? 2 : Math.max(1, items.length);
    const gap = 14;
    const cw = cols === 1 ? Math.min(600, textW) : (textW - gap) / 2;
    // Each card: the full name (up to 3 lines, smaller when long), the price
    // in a tag under it.
    type Card = {lines: string[]; size: number; price: string; pw: number};
    const room = cw - 36;
    const cards: Card[] = items.map((it) => {
      c.font = `800 28px ${font}`;
      const pw = c.measureText(it.price).width + 26;
      for (const [size, max] of [
        [27, 2],
        [24, 2],
        [21, 3],
        [19, 3],
      ] as const) {
        c.font = `700 ${size}px ${font}`;
        const lines = wrap(c, it.name, room, max);
        if (!lines.some((l) => l.endsWith('…')) || size === 19)
          return {lines, size, price: it.price, pw};
      }
      return {lines: [it.name], size: 19, price: it.price, pw};
    });
    const nameH = Math.max(0, ...cards.map((k) => k.lines.length * k.size * 1.15));
    const ch = Math.round(18 + nameH + 10 + 42 + 14);
    const rows = Math.ceil(items.length / cols);
    const cardsTop = items.length ? H - 32 - rows * ch - (rows - 1) * gap : H - 40;

    // Headline and the line under it, sized to fit above the cards.
    c.textBaseline = 'top';
    c.fillStyle = '#fff';
    c.shadowColor = 'rgba(0,0,0,0.35)';
    c.shadowBlur = 12;
    const subLines = (size: number) => {
      c.font = `500 ${size}px ${font}`;
      return sub.trim() ? wrap(c, sub.trim(), textW, 2) : [];
    };
    let big = 92;
    let sz = 34;
    for (; big >= 48; big -= 6) {
      c.font = `800 ${big}px ${font}`;
      const hl = wrap(c, headline.trim() || 'Your headline here', textW, 2).length;
      sz = Math.max(24, Math.round(big * 0.4));
      const need = hl * big * 1.06 + subLines(sz).length * (sz + 8) + 18;
      if (y + need <= cardsTop) break;
    }
    c.font = `800 ${big}px ${font}`;
    for (const line of wrap(c, headline.trim() || 'Your headline here', textW, 2)) {
      c.fillText(line, left, y);
      y += big * 1.06;
    }
    const sl = subLines(sz);
    c.fillStyle = 'rgba(255,255,255,0.92)';
    for (const line of sl) {
      y += 6;
      c.fillText(line, left, y);
      y += sz + 2;
    }
    c.shadowBlur = 0;

    cards.forEach((k, i) => {
      const x = left + (i % cols) * (cw + gap);
      const yy = cardsTop + Math.floor(i / cols) * (ch + gap);
      c.fillStyle = 'rgba(255,255,255,0.97)';
      roundRect(c, x, yy, cw, ch, 16);
      c.fill();
      c.fillStyle = '#14272B';
      c.font = `700 ${k.size}px ${font}`;
      c.textBaseline = 'top';
      k.lines.forEach((l, j) => c.fillText(l, x + 18, yy + 16 + j * k.size * 1.15));
      c.font = `800 28px ${font}`;
      c.fillStyle = t.tag;
      roundRect(c, x + 16, yy + ch - 14 - 42, k.pw, 42, 11);
      c.fill();
      c.fillStyle = '#fff';
      c.textBaseline = 'middle';
      c.fillText(k.price, x + 29, yy + ch - 14 - 20);
      c.textBaseline = 'top';
    });
  }, [photos, logo, focus, tag, headline, sub, theme, items]);

  /** Adds the chosen photos (up to 4 in all). */
  function pickPhotos(files: FileList | null) {
    const list = Array.from(files || []).slice(0, 4 - photos.length);
    if (!list.length) return onDone('Up to 4 photos: remove one to add another.');
    Promise.all(list.map((f) => loadImage(URL.createObjectURL(f))))
      .then((ims) => setPhotos((p) => [...p, ...ims].slice(0, 4)))
      .catch(() => onDone('A photo could not be opened. Try a JPG or PNG.'));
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
      setPhotos([]);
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
            onChange={(e) => {
              pickPhotos(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        <label className={fileBtn}>
          🖼️ Choose photos
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              pickPhotos(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        {photos.length === 1 && (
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
      {photos.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {photos.map((im, i) => (
            <div key={im.src} className="relative">
              <img
                src={im.src}
                alt=""
                className="h-14 w-20 rounded border border-line object-cover"
              />
              <button
                className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-label text-xs font-bold text-white"
                aria-label="Remove this photo"
                onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
              >
                ✕
              </button>
            </div>
          ))}
          <span className="text-xs text-ink/60">
            {photos.length < 4 ? `${photos.length} of 4 photos` : '4 photos (the most)'}
          </span>
        </div>
      )}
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
              maxLength={80}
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
