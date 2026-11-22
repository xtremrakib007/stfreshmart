'use client';
// Customer reviews: anyone may write one; it shows only once an admin approved
// it (Admin → Reviews). Rules: firestore.rules match /reviews.
import {useState} from 'react';
import {addDoc, collection, serverTimestamp} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {reportError} from '@/lib/errors';
import {PageHead} from '../info';
import {ReviewCard, Stars, useReviews} from '../reviews-lib';

export default function Reviews() {
  const list = useReviews();
  const avg = list.length ? list.reduce((s, r) => s + r.rating, 0) / list.length : 0;
  const [f, setF] = useState({name: '', business: '', phone: '', rating: 5, text: ''});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    if (!f.name.trim() || f.text.trim().length < 10) {
      setMsg('Enter your name and a review of at least 10 characters.');
      return;
    }
    setBusy(true);
    try {
      await addDoc(collection(db, 'reviews'), {
        name: f.name.trim().slice(0, 60),
        business: f.business.trim().slice(0, 80),
        phone: f.phone.trim().slice(0, 30),
        rating: Math.min(5, Math.max(1, Math.round(f.rating))),
        text: f.text.trim().slice(0, 1000),
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      setF({name: '', business: '', phone: '', rating: 5, text: ''});
      setMsg('Thank you! Your review will appear here once we have checked it.');
    } catch (err) {
      reportError('reviews:send', err);
      setMsg('Could not send your review. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHead title="Customer reviews" sub="What businesses say about ordering with us." />
      {list.length > 0 ? (
        <>
          <div className="flex items-center gap-3">
            <span className="text-4xl font-extrabold">{avg.toFixed(1)}</span>
            <div>
              <Stars n={avg} size="text-xl" />
              <p className="text-sm text-ink/60">{`${list.length} reviews`}</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((r) => (
              <ReviewCard key={r.id} r={r} />
            ))}
          </div>
        </>
      ) : (
        <p className="rounded-xl border border-dashed border-line bg-white p-8 text-center text-ink/60">
          No reviews yet. Be the first to tell others about us!
        </p>
      )}
      <form onSubmit={send} className="space-y-3 rounded-xl border border-line bg-white p-5">
        <h2 className="text-lg font-extrabold">Write a review</h2>
        <div>
          <span className="lbl">Your rating</span>
          <div className="flex gap-1 text-3xl">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`${n} / 5`}
                onClick={() => setF({...f, rating: n})}
                className={n <= f.rating ? 'text-amber-500' : 'text-ink/20'}
              >
                ★
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            className="inp"
            placeholder="Your name"
            value={f.name}
            maxLength={60}
            onChange={(e) => setF({...f, name: e.target.value})}
          />
          <input
            className="inp"
            placeholder="Business name (optional)"
            value={f.business}
            maxLength={80}
            onChange={(e) => setF({...f, business: e.target.value})}
          />
          <input
            className="inp"
            placeholder="Phone (optional, not shown)"
            value={f.phone}
            maxLength={30}
            inputMode="tel"
            onChange={(e) => setF({...f, phone: e.target.value})}
          />
        </div>
        <textarea
          className="inp"
          rows={4}
          maxLength={1000}
          placeholder="Tell others about our products, prices and delivery…"
          value={f.text}
          onChange={(e) => setF({...f, text: e.target.value})}
        />
        {msg && <p className="text-sm text-brine">{msg}</p>}
        <button className="btn" disabled={busy}>
          {busy ? 'Sending…' : 'Send review'}
        </button>
        <p className="text-xs text-ink/50">
          Reviews appear after we have checked them. By sending, you agree to our{' '}
          <a href="/terms" target="_blank" className="underline">
            Terms & Privacy
          </a>
          .
        </p>
      </form>
    </div>
  );
}
