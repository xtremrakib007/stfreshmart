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
  const {user} = useStore();
  const [openId, setOpenId] = useState('');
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

  async function reply() {
    const text = draft.trim();
    if (!text || !openId) return;
    setMsg('');
    try {
      await addDoc(collection(db, 'chats', openId, 'messages'), {
        from: 'staff',
        text: text.slice(0, 1000),
        by: (user?.displayName || user?.email || 'Staff').slice(0, 80),
        at: serverTimestamp(),
      });
      await updateDoc(doc(db, 'chats', openId), {
        lastAt: serverTimestamp(),
        lastText: text.slice(0, 140),
        lastFrom: 'staff',
        customerUnread: true,
        staffUnread: false,
      }).catch((e) => reportError('admin:chat:last', e));
      pingErp();
      setDraft('');
    } catch (e) {
      reportError('admin:chat:reply', e);
      setMsg('Could not send the reply. Check your connection and try again.');
    }
  }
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
                    <span translate="no">{m.text}</span>
                    <span className="mt-0.5 block text-[10px] opacity-60">
                      {m.from === 'staff' && m.by ? `${m.by} · ` : ''}
                      {when(m.at)}
                    </span>
                  </div>
                </div>
              ))}
              <div ref={end} />
            </div>
            <div className="flex gap-2 border-t border-line p-2">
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
              <button className="btn px-4" disabled={!draft.trim()} onClick={reply}>
                Send
              </button>
            </div>
            {msg && <p className="px-3 pb-2 text-xs text-red-700">{msg}</p>}
          </>
        )}
      </div>
    </div>
  );
}
