'use client';
// Chats from the website's "Chat with us" button. Staff answer here; the ERP
// shows the same chats (its replies arrive here too).
import {useEffect, useRef, useState} from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {reportError} from '@/lib/errors';
import {pingErp} from '@/lib/erp-ping';
import type {TimestampLike} from '@/lib/types';
import {
  DOC_ACCEPT,
  fileProblem,
  iconFor,
  productCard,
  shrinkImage,
  sizeText,
  summary,
  typeOf,
  type ChatCard,
} from '@/lib/chat-attach';
import {uploadChatFile} from '@/lib/chat-upload';
import {ChatAttachment} from '../chat-attachment';

export type Chat = {
  id: string;
  name?: string;
  phone?: string;
  uid?: string;
  status?: 'open' | 'closed';
  lastAt?: TimestampLike | null;
  lastText?: string;
  lastFrom?: 'customer' | 'staff';
  staffUnread?: boolean;
  createdAt?: TimestampLike | null;
};
const millis = (t?: TimestampLike | null) => {
  try {
    return t?.toDate ? t.toDate().getTime() : 0;
  } catch {
    return 0;
  }
};
type Msg = {
  id: string;
  from: 'customer' | 'staff';
  text: string;
  by?: string;
  at?: TimestampLike | null;
  file?: unknown;
  card?: unknown;
};
const when = (t?: TimestampLike | null) => {
  try {
    return t?.toDate ? t.toDate().toLocaleString() : '';
  } catch {
    return '';
  }
};

/** Live list of the latest chats (also used for the tab's unread count). */
export function useChats(enabled: boolean) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      // By when the chat started (set by the customer's browser): "lastAt" is
      // filled in by a function, and a chat without it would never be listed.
      // Newest activity first, sorted here.
      query(collection(db, 'chats'), orderBy('createdAt', 'desc'), limit(100)),
      (s) => {
        setError('');
        setChats(
          s.docs
            .map((d) => ({id: d.id, ...d.data()}) as Chat)
            .sort((a, b) => millis(b.lastAt || b.createdAt) - millis(a.lastAt || a.createdAt)),
        );
      },
      (e) => {
        reportError('admin:chats', e);
        setError('Chats stopped updating. Reload this page.');
      },
    );
  }, [enabled]);
  return {chats, error};
}

export function Chats({chats, error}: {chats: Chat[]; error: string}) {
  const {user, products} = useStore();
  const [openId, setOpenId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [card, setCard] = useState<ChatCard | null>(null);
  const [menu, setMenu] = useState(false);
  const [picker, setPicker] = useState(false);
  const [pq, setPq] = useState('');
  const [promoOnly, setPromoOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const chat = chats.find((c) => c.id === openId) || null;

  useEffect(() => {
    if (!openId) return;
    return onSnapshot(
      query(collection(db, 'chats', openId, 'messages'), orderBy('at', 'asc')),
      (s) => setMsgs(s.docs.map((d) => ({id: d.id, ...d.data()}) as Msg)),
      (e) => reportError('admin:chat', e),
    );
  }, [openId]);
  useEffect(() => {
    if (chat?.staffUnread)
      updateDoc(doc(db, 'chats', chat.id), {staffUnread: false}).catch(() => {});
    end.current?.scrollIntoView({block: 'end'});
  }, [chat?.id, chat?.staffUnread, msgs.length]);

  function chooseFile(accept: string) {
    setMenu(false);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const picked = input.files && input.files[0];
      if (!picked) return;
      const f = await shrinkImage(picked);
      const bad = fileProblem(f);
      if (bad) {
        setMsg(bad);
        return;
      }
      setMsg('');
      setCard(null);
      setFile(f);
    };
    input.click();
  }

  async function reply() {
    const text = draft.trim();
    if ((!text && !file && !card) || !openId || busy) return;
    setMsg('');
    setBusy(true);
    try {
      const sentFile = file ? await uploadChatFile(openId, file) : null;
      const m = {
        from: 'staff',
        text: text.slice(0, 1000),
        by: (user?.displayName || user?.email || 'Staff').slice(0, 80),
        at: serverTimestamp(),
        ...(sentFile ? {file: sentFile} : {}),
        ...(card ? {card} : {}),
      };
      await addDoc(collection(db, 'chats', openId, 'messages'), m);
      await updateDoc(doc(db, 'chats', openId), {
        lastAt: serverTimestamp(),
        lastText: summary(m),
        lastFrom: 'staff',
        customerUnread: true,
        staffUnread: false,
      }).catch((e) => reportError('admin:chat:last', e));
      pingErp();
      setDraft('');
      setFile(null);
      setCard(null);
    } catch (e) {
      reportError('admin:chat:reply', e);
      setMsg(
        e instanceof Error && /can't be sent|The most is/.test(e.message)
          ? e.message
          : 'Could not send the reply. Check your connection and try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  const pickList = products
    .filter((p) => p.status === 'active')
    .filter(
      (p) => !promoOnly || (!!p.promoPrice && p.promoPrice > 0 && p.promoPrice < p.retailPrice),
    )
    .filter((p) => {
      const q = pq.trim().toLowerCase();
      return !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    })
    .slice(0, 60);
  async function setStatus(status: 'open' | 'closed') {
    if (!chat) return;
    await updateDoc(doc(db, 'chats', chat.id), {status}).catch((e) =>
      reportError('admin:chat:status', e),
    );
  }

  const waLink = (phone?: string) => {
    const d = String(phone || '').replace(/\D/g, '');
    return d.length >= 8 ? `https://wa.me/${d}` : '';
  };

  return (
    <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
      <div className="space-y-2">
        {error && (
          <p role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-sm">
            {error}
          </p>
        )}
        {chats.length === 0 && <p className="text-sm text-ink/60">No chats yet.</p>}
        {chats.map((c) => (
          <button
            key={c.id}
            onClick={() => setOpenId(c.id)}
            className={
              'block w-full rounded-lg border p-2 text-left text-sm ' +
              (c.id === openId ? 'border-brine bg-white' : 'border-line bg-white/70')
            }
          >
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold" translate="no">
                {c.name || 'Customer'}
              </span>
              {c.staffUnread && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />}
            </span>
            <span className="block truncate text-xs text-ink/60" translate="no">
              {c.lastFrom === 'staff' ? '↩ ' : ''}
              {c.lastText || 'New chat: open to read'}
            </span>
            <span className="block text-[10px] text-ink/50">
              {when(c.lastAt || c.createdAt)}
              {c.status === 'closed' ? ' · closed' : ''}
            </span>
          </button>
        ))}
      </div>
      <div className="flex min-h-[24rem] flex-col rounded-lg border border-line bg-white">
        {!chat ? (
          <p className="m-auto text-sm text-ink/60">Choose a chat.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
              <div>
                <p className="font-semibold" translate="no">
                  {chat.name}
                </p>
                <p className="text-xs text-ink/60" translate="no">
                  {chat.phone}
                  {chat.uid ? ' · logged in' : ''}
                </p>
              </div>
              <div className="flex gap-2">
                {waLink(chat.phone) && (
                  <a
                    className="btn-alt px-3 py-1 text-xs"
                    href={waLink(chat.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    WhatsApp
                  </a>
                )}
                <button
                  className="btn-alt px-3 py-1 text-xs"
                  onClick={() => setStatus(chat.status === 'closed' ? 'open' : 'closed')}
                >
                  {chat.status === 'closed' ? 'Reopen' : 'Close chat'}
                </button>
              </div>
            </div>
            <div className="max-h-[28rem] flex-1 space-y-2 overflow-y-auto bg-frost/60 p-3 text-sm">
              {msgs.map((m) => (
                <div key={m.id} className={m.from === 'staff' ? 'flex justify-end' : 'flex'}>
                  <div
                    className={
                      'max-w-[80%] whitespace-pre-wrap rounded-lg px-3 py-1.5 ' +
                      (m.from === 'staff' ? 'bg-brine text-white' : 'bg-white')
                    }
                  >
                    <ChatAttachment file={m.file} card={m.card} mine={m.from === 'staff'} />
                    {m.text && <span translate="no">{m.text}</span>}
                    <span className="mt-0.5 block text-[10px] opacity-60">
                      {m.from === 'staff' && m.by ? `${m.by} · ` : ''}
                      {when(m.at)}
                    </span>
                  </div>
                </div>
              ))}
              <div ref={end} />
            </div>
            {(file || card) && (
              <div className="flex items-center gap-2 border-t border-line bg-frost px-3 py-1.5 text-xs">
                <span className="min-w-0 truncate">
                  {file ? (
                    <>
                      {iconFor(typeOf(file.name, file.type))} <b translate="no">{file.name}</b> ·{' '}
                      {sizeText(file.size)}
                    </>
                  ) : card?.type === 'product' ? (
                    <>
                      🛒 <b translate="no">{card.name}</b>
                    </>
                  ) : (
                    '🏷️ Promotions page'
                  )}
                  {busy ? ' · sending…' : ' · add a message, then Send'}
                </span>
                <button
                  className="ml-auto text-ink/60"
                  aria-label="Remove"
                  onClick={() => {
                    setFile(null);
                    setCard(null);
                  }}
                >
                  ✕
                </button>
              </div>
            )}
            <div className="relative flex gap-2 border-t border-line p-2">
              <button
                className="px-1 text-lg"
                title="Send a photo, file, product or promotion"
                aria-label="Attach"
                onClick={() => setMenu(!menu)}
              >
                📎
              </button>
              {menu && (
                <div className="absolute bottom-full left-2 z-10 mb-1 w-52 overflow-hidden rounded-lg border border-line bg-white text-sm shadow-lg">
                  <button
                    className="block w-full px-3 py-2 text-left hover:bg-frost"
                    onClick={() => chooseFile('image/*,video/*')}
                  >
                    📷 Photo or video
                  </button>
                  <button
                    className="block w-full px-3 py-2 text-left hover:bg-frost"
                    onClick={() => chooseFile(DOC_ACCEPT)}
                  >
                    📄 Document
                  </button>
                  <button
                    className="block w-full px-3 py-2 text-left hover:bg-frost"
                    onClick={() => {
                      setMenu(false);
                      setPromoOnly(false);
                      setPicker(true);
                    }}
                  >
                    🛒 Product
                  </button>
                  <button
                    className="block w-full px-3 py-2 text-left hover:bg-frost"
                    onClick={() => {
                      setMenu(false);
                      setPromoOnly(true);
                      setPicker(true);
                    }}
                  >
                    🏷️ Product on promotion
                  </button>
                  <button
                    className="block w-full px-3 py-2 text-left hover:bg-frost"
                    onClick={() => {
                      setMenu(false);
                      setFile(null);
                      setCard({type: 'promotions'});
                    }}
                  >
                    📣 Promotions page
                  </button>
                </div>
              )}
              <textarea
                className="inp flex-1 resize-none text-sm"
                rows={2}
                placeholder="Type your reply…"
                value={draft}
                maxLength={1000}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    reply();
                  }
                }}
              />
              <button
                className="btn px-4"
                disabled={busy || (!draft.trim() && !file && !card)}
                onClick={reply}
              >
                Send
              </button>
            </div>
            {picker && (
              <div
                role="dialog"
                aria-label="Choose a product"
                className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4"
                onClick={() => setPicker(false)}
              >
                <div
                  className="mt-10 flex max-h-[80vh] w-full max-w-md flex-col gap-2 rounded-xl bg-white p-3 shadow-xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between">
                    <b>{promoOnly ? 'Products on promotion' : 'Send a product'}</b>
                    <button aria-label="Close" onClick={() => setPicker(false)}>
                      ✕
                    </button>
                  </div>
                  <input
                    className="inp text-sm"
                    placeholder="Search by name or SKU"
                    value={pq}
                    onChange={(e) => setPq(e.target.value)}
                    autoFocus
                  />
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={promoOnly}
                      onChange={(e) => setPromoOnly(e.target.checked)}
                    />{' '}
                    On promotion only
                  </label>
                  <div className="flex-1 space-y-1 overflow-y-auto">
                    {pickList.map((p) => (
                      <button
                        key={p.id}
                        className="flex w-full items-center gap-2 rounded-lg p-1.5 text-left text-sm hover:bg-frost"
                        onClick={() => {
                          setCard(productCard(p));
                          setFile(null);
                          setPicker(false);
                        }}
                      >
                        {p.imageUrl ? (
                          <img
                            src={p.imageUrl}
                            alt=""
                            className="h-10 w-10 flex-none rounded object-contain"
                          />
                        ) : (
                          <span className="w-10 text-center text-xl">🛒</span>
                        )}
                        <span className="min-w-0">
                          <b className="block truncate" translate="no">
                            {p.name}
                          </b>
                          <span className="text-xs text-ink/60">{p.sku}</span>
                        </span>
                      </button>
                    ))}
                    {pickList.length === 0 && (
                      <p className="p-3 text-sm text-ink/60">No products match.</p>
                    )}
                  </div>
                </div>
              </div>
            )}
            {msg && <p className="px-3 pb-2 text-xs text-red-700">{msg}</p>}
          </>
        )}
      </div>
    </div>
  );
}
