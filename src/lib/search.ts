// Product search that understands the shop's languages: "ayam", "মুরগি" or
// "ไก่" find chicken, "beras" finds rice. Each word typed must match the
// product's name, code, category or barcode, directly or through a word
// with the same meaning.
import type {Product} from './types';

/** Words that mean the same thing (English, Malay, Bengali, Hindi, Urdu, Nepali, Thai). */
const GROUPS: string[][] = [
  ['chicken', 'ayam', 'মুরগি', 'মুরগী', 'चिकन', 'मुर्गी', 'مرغی', 'چکن', 'कुखुरा', 'ไก่'],
  ['beef', 'lembu', 'daging lembu', 'গরু', 'বিফ', 'बीफ', 'بیف', 'گائے', 'गाई', 'เนื้อวัว', 'วัว'],
  [
    'mutton',
    'lamb',
    'goat',
    'kambing',
    'biri',
    'খাসি',
    'মাটন',
    'मटन',
    'बकरी',
    'مٹن',
    'بکرا',
    'खसी',
    'แกะ',
    'แพะ',
  ],
  ['duck', 'itik', 'হাঁস', 'बत्तख', 'بطخ', 'हाँस', 'เป็ด'],
  ['fish', 'ikan', 'মাছ', 'मछली', 'مچھلی', 'माछा', 'ปลา'],
  ['prawn', 'shrimp', 'udang', 'চিংড়ি', 'झींगा', 'جھینگا', 'झिंगा', 'กุ้ง'],
  ['squid', 'sotong', 'calamari', 'স্কুইড', 'स्क्विड', 'سکویڈ', 'ปลาหมึก'],
  ['meat', 'daging', 'মাংস', 'मांस', 'گوشت', 'मासु', 'เนื้อ'],
  ['wing', 'wings', 'kepak', 'sayap', 'উইং', 'विंग', 'ونگ', 'ปีก'],
  ['breast', 'dada', 'ব্রেস্ট', 'ब्रेस्ट', 'بریسٹ', 'อก'],
  ['drumstick', 'thigh', 'peha', 'paha', 'ড্রামস্টিক', 'ड्रमस्टिक', 'ڈرم سٹک', 'น่อง'],
  ['rice', 'beras', 'nasi', 'চাল', 'ভাত', 'चावल', 'چاول', 'चामल', 'ข้าว'],
  ['sugar', 'gula', 'চিনি', 'चीनी', 'چینی', 'चिनी', 'น้ำตาล'],
  ['flour', 'tepung', 'ময়দা', 'আটা', 'आटा', 'मैदा', 'آٹا', 'میدہ', 'पीठो', 'แป้ง'],
  ['oil', 'minyak', 'তেল', 'तेल', 'تیل', 'น้ำมัน'],
  ['salt', 'garam', 'লবণ', 'নুন', 'नमक', 'نمک', 'नुन', 'เกลือ'],
  ['egg', 'eggs', 'telur', 'ডিম', 'अंडा', 'انڈا', 'अण्डा', 'ไข่'],
  ['milk', 'susu', 'দুধ', 'दूध', 'دودھ', 'นม'],
  ['butter', 'mentega', 'মাখন', 'मक्खन', 'مکھن', 'नौनी', 'เนย'],
  ['cheese', 'keju', 'পনির', 'चीज़', 'پنیر', 'ชีส'],
  ['water', 'air', 'পানি', 'জল', 'पानी', 'پانی', 'น้ำ'],
  ['drink', 'drinks', 'minuman', 'পানীয়', 'पेय', 'مشروب', 'เครื่องดื่ม'],
  ['tea', 'teh', 'চা', 'चाय', 'چائے', 'चिया', 'ชา'],
  ['coffee', 'kopi', 'কফি', 'कॉफी', 'کافی', 'कफी', 'กาแฟ'],
  ['chilli', 'chili', 'cili', 'lada', 'মরিচ', 'লঙ্কা', 'मिर्च', 'مرچ', 'खुर्सानी', 'พริก'],
  ['onion', 'bawang', 'পেঁয়াজ', 'प्याज', 'پیاز', 'หัวหอม'],
  ['garlic', 'bawang putih', 'রসুন', 'लहसुन', 'لہسن', 'लसुन', 'กระเทียม'],
  ['spice', 'spices', 'rempah', 'মসলা', 'मसाला', 'مسالہ', 'मसला', 'เครื่องเทศ'],
  ['curry', 'kari', 'তরকারি', 'करी', 'کری', 'แกง'],
  ['noodle', 'noodles', 'mee', 'mi', 'নুডলস', 'नूडल्स', 'نوڈلز', 'चाउचाउ', 'บะหมี่', 'ก๋วยเตี๋ยว'],
  ['bread', 'roti', 'রুটি', 'ব্রেড', 'ब्रेड', 'روٹی', 'ขนมปัง'],
  ['soy sauce', 'kicap', 'সয়া সস', 'सोया सॉस', 'سویا ساس', 'ซีอิ๊ว'],
  ['vegetable', 'vegetables', 'sayur', 'সবজি', 'सब्ज़ी', 'सब्जी', 'سبزی', 'तरकारी', 'ผัก'],
  ['frozen', 'sejuk beku', 'beku', 'হিমায়িত', 'फ्रोजन', 'فروزن', 'แช่แข็ง'],
  ['sausage', 'sosej', 'সসেজ', 'सॉसेज', 'ساسیج', 'ไส้กรอก'],
  ['fries', 'kentang goreng', 'ফ্রাই', 'फ्राइज़', 'فرائز', 'เฟรนช์ฟรายส์'],
  ['potato', 'kentang', 'আলু', 'आलू', 'آلو', 'มันฝรั่ง'],
];

const norm = (s: string) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const BY_WORD = new Map<string, string[]>();
for (const g of GROUPS) {
  const words = g.map(norm);
  for (const w of words) BY_WORD.set(w, words);
}

/** What one typed word may match: itself and the words meaning the same. */
function alternatives(word: string): string[] {
  return BY_WORD.get(word) || [word];
}

/** Splits a search into words, keeping two-word phrases we know ("soy sauce", "bawang putih"). */
function words(q: string): string[] {
  const parts = norm(q).split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const pair = parts[i + 1] ? `${parts[i]} ${parts[i + 1]}` : '';
    if (pair && BY_WORD.has(pair)) {
      out.push(pair);
      i++;
    } else out.push(parts[i]);
  }
  return out;
}

/** The text a product is searched in. */
export function haystack(p: Product): string {
  return norm(
    [p.name, p.id, p.sku, p.category, p.brand, ...(p.barcodes || [])].filter(Boolean).join(' '),
  );
}

/** A matcher for one search: true when the product has every word (or a word meaning the same). */
export function matcher(q: string): (p: Product) => boolean {
  const ws = words(q);
  if (!ws.length) return () => true;
  const digits = q.replace(/\D/g, '');
  return (p) => {
    // A scanned or typed barcode matches exactly.
    if (digits.length >= 8 && (p.barcodes || []).includes(digits)) return true;
    const h = haystack(p);
    return ws.every((w) => alternatives(w).some((a) => h.includes(a)));
  };
}

/** Edit distance between two short words, stopping once it passes `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      low = Math.min(low, cur[j]);
    }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** How close one typed word comes to a product's words (0 = not at all). */
function closeness(word: string, tokens: string[], h: string): number {
  let best = 0;
  for (const a of alternatives(word)) {
    if (a.length < 2) continue;
    if (h.includes(a)) return 3;
    const max = a.length >= 7 ? 2 : 1;
    for (const t of tokens) {
      if (a.length >= 3 && t.length >= 3 && distance(a, t, max) <= max) best = Math.max(best, 2);
      else if (
        a.length >= 3 &&
        t.length >= 3 &&
        (t.startsWith(a.slice(0, 3)) || a.startsWith(t.slice(0, 3)))
      )
        best = Math.max(best, 1);
    }
  }
  return best;
}

/**
 * When a search finds nothing: products that come close (a word spelt a
 * little differently, part of the words, or some of them), best first,
 * in stock first. Empty when nothing comes close.
 */
export function related(q: string, list: Product[], limit = 8): Product[] {
  const ws = words(q).filter((w) => w.length >= 2);
  if (!ws.length) return [];
  const scored: {p: Product; score: number}[] = [];
  for (const p of list) {
    const h = haystack(p);
    const tokens = h.split(' ').filter(Boolean);
    const score = ws.reduce((s, w) => s + closeness(w, tokens, h), 0);
    if (score > 0) scored.push({p, score});
  }
  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.p.stock > 0) - Number(a.p.stock > 0) ||
        a.p.name.localeCompare(b.p.name),
    )
    .slice(0, limit)
    .map((x) => x.p);
}
