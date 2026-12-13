'use client';
// "Chat with us": a button on every page. Customers chat with the shop here
// (staff answer in the shop's admin or the ERP), or open WhatsApp.
import {useEffect, useRef, useState} from 'react';
import {usePathname} from 'next/navigation';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {reportError} from '@/lib/errors';
import {pingErp} from '@/lib/erp-ping';
import {linkPush} from '@/lib/push';
import {PushPrompt} from './push-prompt';
import {LOC} from '@/lib/country';
import type {TimestampLike} from '@/lib/types';
import {
  DOC_ACCEPT,
  fileProblem,
  iconFor,
  shrinkImage,
  sizeText,
  summary,
  typeOf,
  type ChatCard,
} from '@/lib/chat-attach';
import {uploadChatFile} from '@/lib/chat-upload';
import {ChatAttachment} from './chat-attachment';

/** Opens "Chat with us" with a product attached (the product page's "Ask about this"). */
export function askAboutProduct(card: ChatCard) {
  window.dispatchEvent(new CustomEvent('fh-chat-ask', {detail: card}));
}

const KEY = 'fh-chat';
type Msg = {
  id: string;
  from: 'customer' | 'staff';
  text: string;
  at?: TimestampLike | null;
  file?: unknown;
  card?: unknown;
};

/** A long random chat id: whoever holds it can read the chat (see firestore.rules). */
function newChatId() {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 28);
}
const savedChat = () => {
  try {
    return localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
};
const saveChat = (id: string) => {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {}
};
const timeOf = (m: Msg) => {
  try {
    return m.at?.toDate
      ? m.at.toDate().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})
      : '';
  } catch {
    return '';
  }
};

export function ChatButton() {
  const {settings, user} = useStore();
  const path = usePathname() || '';
  const [open, setOpen] = useState<'' | 'menu' | 'chat'>('');
  const [chatId, setChatId] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [unread, setUnread] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [failedText, setFailedText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [card, setCard] = useState<ChatCard | null>(null);
  const [attachMenu, setAttachMenu] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  // The chat this browser started before (read after the first render).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage
    setChatId(savedChat());
  }, []);
  useEffect(() => {
    if (!chatId) return;
    const stopChat = onSnapshot(
      doc(db, 'chats', chatId),
      (s) => setUnread(s.exists() && s.data().customerUnread === true),
      () => {
        // No longer readable (another account, or removed): start a new chat.
        saveChat('');
        setChatId('');
        setMsgs([]);
      },
    );
    const stopMsgs = onSnapshot(
      query(collection(db, 'chats', chatId, 'messages'), orderBy('at', 'asc')),
      (s) => setMsgs(s.docs.map((d) => ({id: d.id, ...d.data()}) as Msg)),
      (e) => reportError('chat:messages', e),
    );
    return () => {
      stopChat();
      stopMsgs();
    };
  }, [chatId]);
  // A reply notification opens the shop at /?chat=1: open the chat.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get('chat') !== '1') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- from the address
    setOpen('chat');
    q.delete('chat');
    const rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  }, []);
  // "Ask about this product": open the chat with the product attached.
  useEffect(() => {
    const ask = (e: Event) => {
      const c = (e as CustomEvent<ChatCard>).detail;
      if (!c) return;
      setCard(c);
      setFile(null);
      setOpen('chat');
    };
    window.addEventListener('fh-chat-ask', ask);
    return () => window.removeEventListener('fh-chat-ask', ask);
  }, []);
  // Reading the replies clears the dot on the button.
  useEffect(() => {
    if (open === 'chat' && chatId && unread)
      updateDoc(doc(db, 'chats', chatId), {customerUnread: false}).catch(() => {});
    end.current?.scrollIntoView({block: 'end'});
  }, [open, chatId, unread, msgs.length]);

  // Not on the staff pages.
  if (path.startsWith('/admin')) return null;
  const wa = String(settings.whatsappNumber || '').replace(/\D/g, '');
  const waHref = wa
    ? `https://wa.me/${wa}?text=${encodeURIComponent(`Hi ${settings.companyName}, I have a question.`)}`
    : '';

  async function chooseFile(accept: string) {
    setAttachMenu(false);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const picked = input.files && input.files[0];
      if (!picked) return;
      const f = await shrinkImage(picked);
      const bad = fileProblem(f);
      if (bad) {
        setErr(bad);
        return;
      }
      setErr('');
      setCard(null);
      setFile(f);
    };
    input.click();
  }

  async function send() {
    const text = draft.trim();
    if (!text && !file && !card) return;
    setErr('');
    setBusy(true);
    try {
      let id = chatId;
      if (!id) {
        if (!name.trim() || phone.replace(/\D/g, '').length < 8) {
          setErr('Enter your name and phone number so we can reply.');
          return;
        }
        id = newChatId();
        await setDoc(doc(db, 'chats', id), {
          name: name.trim().slice(0, 80),
          phone: phone.trim().slice(0, 40),
          uid: user?.uid || '',
          status: 'open',
          createdAt: serverTimestamp(),
        });
        saveChat(id);
        setChatId(id);
        // Notifications already on here: replies to this chat come too.
        linkPush({chatId: id});
      }
      // A file goes to chatFiles/{chat}/ first (storage.rules), then its link.
      const sentFile = file ? await uploadChatFile(id, file) : null;
      const msg = {
        from: 'customer',
        text: text.slice(0, 1000),
        at: serverTimestamp(),
        ...(sentFile ? {file: sentFile} : {}),
        ...(card ? {card} : {}),
      };
      await addDoc(collection(db, 'chats', id, 'messages'), msg);
      // The chat's latest message, so staff (shop admin and the ERP) see it
      // as new, then a ping so the ERP fetches it now.
      await updateDoc(doc(db, 'chats', id), {
        lastAt: serverTimestamp(),
        lastText: summary(msg),
        lastFrom: 'customer',
        staffUnread: true,
        status: 'open',
      }).catch((e) => reportError('chat:last', e));
      pingErp();
      setDraft('');
      setFile(null);
      setCard(null);
      setFailedText('');
    } catch (e) {
      reportError('chat:send', e);
      setErr('Could not send your message. Check your connection and try again.');
      // Still reachable: the same message on WhatsApp.
      setFailedText(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed bottom-4 right-4 z-30 flex flex-col items-end gap-2 print:hidden">
      {open === 'menu' && (
        <div className="w-60 overflow-hidden rounded-xl border border-line bg-white shadow-lg">
          <button
            className="block w-full px-4 py-3 text-left text-sm font-semibold hover:bg-frost"
            onClick={() => setOpen('chat')}
          >
            💬 Chat with us here
          </button>
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="block border-t border-line px-4 py-3 text-sm font-semibold hover:bg-frost"
              onClick={() => setOpen('')}
            >
              🟢 WhatsApp us
            </a>
          )}
        </div>
      )}
      {open === 'chat' && (
        <div
          role="dialog"
          aria-label="Chat with us"
          className="flex h-[28rem] max-h-[75vh] w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-line bg-white shadow-lg"
        >
          <div className="flex items-center justify-between bg-brine px-4 py-2.5 text-white">
            <p className="text-sm font-bold">Chat with us</p>
            <button aria-label="Close" onClick={() => setOpen('')} className="text-lg leading-none">
              ✕
            </button>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto bg-frost/60 p-3 text-sm">
            <p className="rounded-lg bg-white p-2 text-ink/70">
              Hello! Ask us about products, prices or your order. We reply during working hours.
            </p>
            {msgs.map((m) => (
              <div key={m.id} className={m.from === 'customer' ? 'flex justify-end' : 'flex'}>
                <div
                  className={
                    'max-w-[80%] whitespace-pre-wrap rounded-lg px-3 py-1.5 ' +
                    (m.from === 'customer' ? 'bg-brine text-white' : 'bg-white')
                  }
                >
                  <ChatAttachment file={m.file} card={m.card} mine={m.from === 'customer'} />
                  {m.text && <span translate="no">{m.text}</span>}
                  <span className="ml-2 text-[10px] opacity-60">{timeOf(m)}</span>
                </div>
              </div>
            ))}
            <div ref={end} />
          </div>
          <div className="space-y-2 border-t border-line p-2">
            {!chatId && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  className="inp text-sm"
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                />
                <input
                  className="inp text-sm"
                  placeholder={`Phone, e.g. ${LOC.mobileHint}`}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={40}
                  inputMode="tel"
                />
              </div>
            )}
            {!chatId && (
              <p className="text-[11px] text-ink/60">
                By chatting you agree to our{' '}
                <a href="/terms#privacy" target="_blank" className="underline">
                  Privacy Notice
                </a>
                .
              </p>
            )}
            {(file || card) && (
              <div className="flex items-center gap-2 rounded-lg bg-frost px-2 py-1.5 text-xs">
                {file ? (
                  <span className="min-w-0 truncate">
                    {iconFor(typeOf(file.name, file.type))} <b translate="no">{file.name}</b> ·{' '}
                    {sizeText(file.size)}
                  </span>
                ) : (
                  <span className="min-w-0 truncate">
                    {card?.type === 'product' ? (
                      <>
                        🛒 <b translate="no">{card.name}</b>
                      </>
                    ) : (
                      '🏷️ Promotions'
                    )}
                  </span>
                )}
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
            {chatId && msgs.length > 0 && (
              <PushPrompt
                link={{chatId}}
                label="🔔 Notify me when you reply"
                className="p-2 text-xs"
              />
            )}
            {err && <p className="text-xs text-red-700">{err}</p>}
            {failedText && wa && (
              <a
                className="block rounded-lg bg-green-600 px-3 py-2 text-center text-sm font-semibold text-white"
                href={`https://wa.me/${wa}?text=${encodeURIComponent(failedText)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Send it on WhatsApp instead
              </a>
            )}
            <div className="relative flex gap-2">
              <button
                className="px-1 text-lg"
                aria-label="Send a photo or file"
                title="Send a photo or file"
                onClick={() => setAttachMenu(!attachMenu)}
              >
                📎
              </button>
              {attachMenu && (
                <div className="absolute bottom-full left-0 mb-1 w-48 overflow-hidden rounded-lg border border-line bg-white text-sm shadow-lg">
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
                </div>
              )}
              <textarea
                className="inp min-h-0 flex-1 resize-none text-sm"
                rows={2}
                placeholder="Type your message…"
                value={draft}
                maxLength={1000}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <button
                className="btn px-3"
                disabled={busy || (!draft.trim() && !file && !card)}
                onClick={send}
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}
      <button
        className="relative rounded-full bg-brine px-4 py-3 text-sm font-bold text-white shadow-lg"
        aria-label="Chat with us"
        onClick={() => setOpen(open ? '' : 'menu')}
        aria-expanded={!!open}
      >
        {open ? (
          '✕ Close'
        ) : (
          <>
            💬<span className="ml-1 hidden sm:inline">Chat with us</span>
          </>
        )}
        {unread && !open && (
          <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-red-500 ring-2 ring-white" />
        )}
      </button>
    </div>
  );
}
