// Photos, videos, documents and product cards in "Chat with us" (the
// customer's chat, src/app/chat.tsx, and Admin → Chats).
//
// A message may carry, besides (or instead of) its text:
//   file: {url, name, type, size, kind}           kind = image | video | audio | doc
//   card: {type: 'product', id, name, imageUrl}   id = a product's id here
//         {type: 'promotions'}                    the Promotions page
// The same shapes are checked in firestore.rules, by the ERP
// (stfm-sales functions/shop-extras.js) and in tests/chat-attach.test.mjs.
// No imports, so tests/chat-attach.test.mjs runs it as is (uploads: chat-upload.ts).

export type ChatFile = {url: string; name: string; type: string; size: number; kind: FileKind};
export type FileKind = 'image' | 'video' | 'audio' | 'doc';
export type ChatCard =
  {type: 'product'; id: string; name: string; imageUrl: string} | {type: 'promotions'};

export const MAX_FILE = 20 * 1024 * 1024;
const SHRINK_OVER = 1.5 * 1024 * 1024;
const MAX_SIDE = 2048;

/** The same list as storage.rules and firestore.rules. */
export const FILE_TYPES =
  /^(image\/(jpeg|png|webp|gif|heic|heif)|video\/(mp4|quicktime|webm|3gpp)|audio\/(mpeg|mp4|aac|ogg|webm|wav|x-m4a)|application\/(pdf|zip|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))|text\/(plain|csv))$/;
/** What the file picker offers for documents. */
export const DOC_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip';
const URL_RE =
  /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[A-Za-z0-9._-]+\/o\/[^\s"'<>]+$/;
const ID_RE = /^[A-Za-z0-9._-]{1,100}$/;

// Some phones give no type for a file: guess it from the name.
const BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  '3gp': 'video/3gpp',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
  zip: 'application/zip',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
};
export function typeOf(name: string, type?: string): string {
  const t = String(type || '')
    .toLowerCase()
    .trim();
  if (t && t !== 'application/octet-stream') return t;
  return (
    BY_EXT[
      String(name || '')
        .toLowerCase()
        .split('.')
        .pop() || ''
    ] ||
    t ||
    'application/octet-stream'
  );
}
export function kindOf(type: string): FileKind {
  if (/^image\//.test(type)) return 'image';
  if (/^video\//.test(type)) return 'video';
  if (/^audio\//.test(type)) return 'audio';
  return 'doc';
}
export function iconFor(type: string): string {
  if (/pdf$/.test(type)) return '📕';
  if (/sheet|excel|csv/.test(type)) return '📊';
  if (/presentation|powerpoint/.test(type)) return '📽️';
  if (/zip/.test(type)) return '🗜️';
  return {image: '🖼️', video: '🎬', audio: '🎵', doc: '📄'}[kindOf(type)];
}
export function sizeText(n: number): string {
  const b = Math.max(0, Number(n) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;
}
export function cleanName(name: string): string {
  const n = String(name || '')
    .replace(/[\\/]/g, '_')
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .trim();
  return (n || 'file').slice(-120);
}

/** Why a file cannot be sent ('' when it can). */
export function fileProblem(file: {name: string; type?: string; size: number} | null): string {
  if (!file) return 'No file chosen.';
  const t = typeOf(file.name, file.type);
  if (!FILE_TYPES.test(t))
    return `"${cleanName(file.name)}" can't be sent here. Send photos, videos, voice notes, PDF, Word, Excel, PowerPoint, text or ZIP files.`;
  if (!(file.size > 0)) return 'That file is empty.';
  if (file.size > MAX_FILE)
    return `"${cleanName(file.name)}" is ${sizeText(file.size)}. The most is ${sizeText(MAX_FILE)}.`;
  return '';
}

/** A message's file, checked (null when none or not allowed). */
export function fileOf(f: unknown): ChatFile | null {
  if (!f || typeof f !== 'object') return null;
  const o = f as Record<string, unknown>;
  const url = typeof o.url === 'string' ? o.url : '';
  if (url.length > 2000 || !URL_RE.test(url)) return null;
  const type = typeOf(String(o.name || ''), String(o.type || ''));
  const size = Math.floor(Number(o.size) || 0);
  if (!FILE_TYPES.test(type) || !(size > 0 && size <= MAX_FILE)) return null;
  return {url, name: cleanName(String(o.name || '')), type, size, kind: kindOf(type)};
}

/** A message's product / Promotions card, checked (null when none). */
export function cardOf(c: unknown): ChatCard | null {
  if (!c || typeof c !== 'object') return null;
  const o = c as Record<string, unknown>;
  if (o.type === 'promotions') return {type: 'promotions'};
  const id = String(o.id || '');
  const name = String(o.name || '')
    .trim()
    .slice(0, 200);
  if (o.type !== 'product' || !ID_RE.test(id) || !name) return null;
  const img =
    typeof o.imageUrl === 'string' && /^https:\/\//.test(o.imageUrl) && o.imageUrl.length <= 2000
      ? o.imageUrl
      : '';
  return {type: 'product', id, name, imageUrl: img};
}

/** A card for one of this shop's products. */
export function productCard(p: {id: string; name: string; imageUrl?: string}): ChatCard | null {
  return cardOf({type: 'product', id: p.id, name: p.name, imageUrl: p.imageUrl || ''});
}

/** The line a chat list shows for a message. */
export function summary(m: {text?: string; file?: unknown; card?: unknown}): string {
  const t = String(m.text || '').trim();
  if (t) return t.slice(0, 140);
  const f = fileOf(m.file);
  if (f)
    return (
      ({image: '📷 Photo', video: '🎬 Video', audio: '🎵 Voice note'} as Record<string, string>)[
        f.kind
      ] || `📄 ${f.name}`.slice(0, 140)
    );
  const c = cardOf(m.card);
  if (c && c.type === 'product') return `🛒 ${c.name}`.slice(0, 140);
  if (c) return '🏷️ Promotions';
  return '';
}

/** A big photo made smaller (JPEG, longest side 2048) before it is sent. */
export async function shrinkImage(file: File): Promise<File> {
  try {
    if (
      !/^image\/(jpeg|png|webp)$/.test(typeOf(file.name, file.type)) ||
      typeof createImageBitmap !== 'function'
    )
      return file;
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size <= SHRINK_OVER) {
      bmp.close();
      return file;
    }
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * scale);
    cv.height = Math.round(bmp.height * scale);
    cv.getContext('2d')?.drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], cleanName(file.name).replace(/\.[^.]+$/, '') + '.jpg', {
      type: 'image/jpeg',
    });
  } catch {
    return file;
  }
}
