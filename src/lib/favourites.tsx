'use client';
// Favourites: products a customer hearts for quick repeat ordering.
// Signed-in customers keep them in favourites/{uid} (any device); guests in
// this browser. One listener for the whole site (FavouritesProvider in the
// layout); product cards read it with useFavourites().
import {createContext, useContext, useEffect, useMemo, useState, type ReactNode} from 'react';
import {doc, onSnapshot, serverTimestamp, setDoc} from 'firebase/firestore';
import {db} from './firebase';
import {reportError} from './errors';
import {useStore} from './store';

export const MAX_FAVOURITES = 300;
const KEY = 'fh-favs';

/** The list made safe to store: unique ids, newest first, at most MAX_FAVOURITES. */
export function cleanFavourites(skus: unknown): string[] {
  const out: string[] = [];
  for (const s of Array.isArray(skus) ? skus : []) {
    const v = String(s || '').slice(0, 100);
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, MAX_FAVOURITES);
}

/** The list with `sku` added (at the front) or taken out. */
export function toggled(list: string[], sku: string): string[] {
  return list.includes(sku) ? list.filter((x) => x !== sku) : cleanFavourites([sku, ...list]);
}

type Ctx = {
  favourites: string[];
  isFavourite: (sku: string) => boolean;
  toggle: (sku: string) => void;
};
const C = createContext<Ctx>({favourites: [], isFavourite: () => false, toggle: () => {}});
export const useFavourites = () => useContext(C);

export function FavouritesProvider({children}: {children: ReactNode}) {
  const {user} = useStore();
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    if (!user) {
      try {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage
        setList(cleanFavourites(JSON.parse(localStorage.getItem(KEY) || '[]')));
      } catch {
        setList([]);
      }
      return;
    }
    return onSnapshot(
      doc(db, 'favourites', user.uid),
      (s) => setList(s.exists() ? cleanFavourites(s.data().skus) : []),
      (e) => reportError('favourites:load', e),
    );
  }, [user]);
  const v = useMemo<Ctx>(() => {
    const set = new Set(list);
    return {
      favourites: list,
      isFavourite: (sku) => set.has(sku),
      toggle: (sku) => {
        const next = toggled(list, sku);
        setList(next);
        if (!user) {
          try {
            localStorage.setItem(KEY, JSON.stringify(next));
          } catch {}
          return;
        }
        setDoc(doc(db, 'favourites', user.uid), {skus: next, updatedAt: serverTimestamp()}).catch(
          (e) => reportError('favourites:save', e),
        );
      },
    };
  }, [list, user]);
  return <C.Provider value={v}>{children}</C.Provider>;
}

/** The heart on a product: tap to add to or take out of Favourites. */
export function FavouriteButton({
  sku,
  name,
  className = '',
}: {
  sku: string;
  name: string;
  className?: string;
}) {
  const {isFavourite, toggle} = useFavourites();
  const on = isFavourite(sku);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `Remove ${name} from favourites` : `Add ${name} to favourites`}
      title={on ? 'In your favourites' : 'Add to favourites'}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(sku);
      }}
      className={
        'flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-lg shadow-sm transition hover:scale-110 ' +
        className
      }
    >
      <span className={on ? 'text-label' : 'text-ink/40'}>{on ? '♥' : '♡'}</span>
    </button>
  );
}
