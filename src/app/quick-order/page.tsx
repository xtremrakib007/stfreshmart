'use client';
// Quick order: type or paste an order (code or name and quantity per line)
// and add it all to the cart, or reorder one of "My usual lists".
import {useEffect, useMemo, useRef, useState} from 'react';
import Link from 'next/link';
import {useStore} from '@/lib/store';
import {CTN, PCS, cartonSize, sellsCartons, sellsPieces} from '@/lib/pricing';
import {parseOrder, readReorder, unitFor, type ParsedLine, type Unit} from '@/lib/quick-order';
import {newListId, useSavedLists, type ListItem, type SavedList} from '@/lib/saved-lists';
import {
  MAX_PLANS,
  WEEKDAYS,
  firstDate,
  showDate,
  useStandingOrders,
  type Plan,
} from '@/lib/standing-orders';
import type {Product} from '@/lib/types';
import {PageHead} from '../info';

type Row = {key: string; text: string; options: Product[]; pick: string; unit: Unit; qty: number};

export default function QuickOrder() {
  const {products, settings, price, qtyOf, setQty, items, user} = useStore();
  const {lists, save, error: listError} = useSavedLists(user);
  const {plans, save: savePlans, error: planError} = useStandingOrders(user);
  const [repeatFor, setRepeatFor] = useState('');
  const [repeatDay, setRepeatDay] = useState(1);
  const [repeatEvery, setRepeatEvery] = useState<1 | 2>(1);
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState('');
  const [listName, setListName] = useState('');
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const money = (v: number) => `${settings.currency}${v.toFixed(2)}`;

  function show(parsed: ParsedLine[]) {
    setRows(
      parsed.map((l, i) => ({
        key: `${i}-${l.text}`,
        text: l.text,
        options: l.matches,
        pick: l.matches[0]?.id || '',
        unit: l.matches[0] ? unitFor(l.matches[0], l.wantsCarton) : PCS,
        qty: l.qty,
      })),
    );
  }
  // "Order again" from the account page: ?lines= (and ?from= the order
  // number) fills the order in once the products have loaded.
  const typed = useRef<HTMLElement>(null);
  const reorderDone = useRef(false);
  useEffect(() => {
    if (reorderDone.current || !products.length) return;
    const qs = new URLSearchParams(window.location.search);
    const lines = qs.get('lines');
    if (!lines) return;
    reorderDone.current = true;
    const parsed = readReorder(lines, products);
    if (!parsed.length) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the link
    setText(parsed.map((l) => l.text).join('\n'));
    show(parsed);
    const from = (qs.get('from') || '').slice(0, 40);
    setMsg(
      from
        ? `Your order ${from} is below: check it, then add it to your cart.`
        : 'Your order is below: check it, then add it to your cart.',
    );
    setTimeout(() => typed.current?.scrollIntoView({behavior: 'smooth', block: 'start'}), 100);
  }, [products]);

  // The reminder's link (?standing=<id>): put that standing order in the cart.
  const standingDone = useRef(false);
  useEffect(() => {
    if (standingDone.current || !products.length || !plans.length) return;
    const id = new URLSearchParams(window.location.search).get('standing');
    if (!id) return;
    const plan = plans.find((x) => x.id === id);
    if (!plan) return;
    standingDone.current = true;
    addItems(plan.items, `your standing order “${plan.name}”`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when both have loaded
  }, [products, plans]);

  async function repeatList(l: SavedList) {
    if (plans.length >= MAX_PLANS && !plans.some((p) => p.id === l.id))
      return setMsg(`You have ${MAX_PLANS} standing orders, the most. Stop one first.`);
    const plan: Plan = {
      id: l.id,
      name: l.name,
      items: l.items,
      weekday: repeatDay,
      every: repeatEvery,
      nextDate: firstDate(repeatDay),
      active: true,
    };
    await savePlans([...plans.filter((p) => p.id !== l.id), plan]);
    setRepeatFor('');
    setMsg(
      `“${l.name}” repeats every ${repeatEvery === 2 ? 'two weeks' : 'week'} on ${WEEKDAYS[repeatDay]}, from ${showDate(plan.nextDate)}. We remind you the day before.`,
    );
  }

  function check() {
    setMsg('');
    const parsed = parseOrder(text, products);
    show(parsed);
    if (!parsed.length)
      setMsg('Type one product per line, e.g. “S001 10” or “Chicken wings 5 ctn”.');
  }

  const ready = rows.filter((r) => r.pick && r.qty > 0 && (byId.get(r.pick)?.stock ?? 0) > 0);
  const total = ready.reduce((s, r) => {
    const p = byId.get(r.pick)!;
    return s + price(p, r.qty, r.unit) * r.qty;
  }, 0);

  function addItems(list: ListItem[], what: string) {
    let n = 0;
    const missing: string[] = [];
    for (const it of list) {
      const p = byId.get(it.sku);
      if (!p || p.stock <= 0) {
        missing.push(p ? p.name : it.sku);
        continue;
      }
      const unit: Unit = it.unit === CTN && sellsCartons(p) ? CTN : sellsPieces(p) ? PCS : CTN;
      setQty(p.id, qtyOf(p.id, unit) + it.qty, unit);
      n++;
    }
    setMsg(
      `${n} ${n === 1 ? 'product' : 'products'} from ${what} added to your cart.` +
        (missing.length ? ` Not available now: ${missing.slice(0, 5).join(', ')}.` : ''),
    );
  }

  const rowItems = (): ListItem[] =>
    ready.map((r) => ({sku: r.pick, unit: r.unit === CTN ? 'CTN' : 'PCS', qty: r.qty}));
  const cartItems = (): ListItem[] =>
    items.flatMap((i) => [
      ...(i.ctnQty ? [{sku: i.product.id, unit: 'CTN' as const, qty: i.ctnQty}] : []),
      ...(i.pcsQty ? [{sku: i.product.id, unit: 'PCS' as const, qty: i.pcsQty}] : []),
    ]);

  async function saveList(from: ListItem[]) {
    if (!from.length) return setMsg('Nothing to save yet.');
    const name = listName.trim() || `My list ${lists.length + 1}`;
    if (lists.length >= 10) return setMsg('You have 10 lists, the most. Delete one first.');
    await save([...lists, {id: newListId(), name, items: from}]);
    setListName('');
    setMsg(`Saved as “${name}”.`);
  }

  function edit(l: SavedList) {
    setText(l.items.map((i) => `${i.sku} ${i.qty}${i.unit === 'CTN' ? ' ctn' : ''}`).join('\n'));
    setRows([]);
    setListName(l.name);
    setMsg(`“${l.name}” is in the box above: change it, check it and save it again.`);
    window.scrollTo({top: 0, behavior: 'smooth'});
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHead
        title="Quick order"
        sub="Type or paste your order, or reorder one of your lists in one tap."
      />
      <Link
        href="/send-list"
        className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4 text-sm hover:border-brine/40"
      >
        <span>
          <span className="font-semibold">📸 Send a photo or voice note of your list</span>
          <span className="block text-ink/65">We turn it into an order for you to check.</span>
        </span>
        <span aria-hidden="true">→</span>
      </Link>

      {/* Standing orders (src/lib/standing-orders.ts) */}
      {user && plans.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-line bg-white p-4 sm:p-5">
          <h2 className="text-lg font-bold">🔁 Standing orders</h2>
          <p className="text-xs text-ink/60">
            We remind you the day before. The reminder puts the list in your cart to check and
            place.
          </p>
          {planError && <p className="text-sm text-red-700">{planError}</p>}
          <ul className="space-y-2">
            {plans.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold" translate="no">
                    {p.name}
                  </p>
                  <p className="text-xs text-ink/60">
                    {`Every ${p.every === 2 ? 'two weeks' : 'week'} on ${WEEKDAYS[p.weekday]} · `}
                    {p.active ? `next ${showDate(p.nextDate)}` : 'paused'}
                    {` · ${p.items.length} products`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn py-1 text-sm"
                    onClick={() => addItems(p.items, `“${p.name}”`)}
                  >
                    Add to cart
                  </button>
                  <button
                    className="btn-alt py-1 text-sm"
                    onClick={() =>
                      savePlans(
                        plans.map((x) =>
                          x.id === p.id
                            ? {
                                ...x,
                                active: !x.active,
                                ...(x.active ? {} : {nextDate: firstDate(x.weekday)}),
                              }
                            : x,
                        ),
                      )
                    }
                  >
                    {p.active ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    className="text-xs text-label hover:underline"
                    onClick={() =>
                      confirm(`Stop the standing order “${p.name}”?`) &&
                      savePlans(plans.filter((x) => x.id !== p.id))
                    }
                  >
                    Stop
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-sm">
        <Link href="/favourites" className="font-semibold text-brine underline">
          ♥ My favourites
        </Link>
        <span className="text-ink/60"> — products you hearted, ready to add.</span>
      </p>

      {/* My usual lists */}
      <section className="space-y-3 rounded-2xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">My usual lists</h2>
          {!user && (
            <p className="text-xs text-ink/60">
              Saved on this device.{' '}
              <Link href="/login" className="font-semibold text-brine underline">
                Log in
              </Link>{' '}
              to keep them on every device.
            </p>
          )}
        </div>
        {listError && <p className="text-sm text-red-700">{listError}</p>}
        {lists.length === 0 ? (
          <p className="text-sm text-ink/60">
            No lists yet. Make your order below (or fill your cart) and save it as a list, e.g.
            “Weekly order”.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {lists.map((l) => (
              <li key={l.id} className="space-y-2 rounded-xl border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold" translate="no">
                      {l.name}
                    </p>
                    <p className="text-xs text-ink/60">{`${l.items.length} products`}</p>
                  </div>
                  <button
                    className="text-xs text-label hover:underline"
                    onClick={() =>
                      confirm(`Delete “${l.name}”?`) && save(lists.filter((x) => x.id !== l.id))
                    }
                  >
                    Delete
                  </button>
                </div>
                <p className="line-clamp-2 text-xs text-ink/60" translate="no">
                  {l.items
                    .map(
                      (i) =>
                        `${byId.get(i.sku)?.name || i.sku} ×${i.qty}${i.unit === 'CTN' ? ' CTN' : ''}`,
                    )
                    .join(', ')}
                </p>
                <div className="flex gap-2">
                  <button
                    className="btn flex-1 py-1.5 text-sm"
                    onClick={() => addItems(l.items, `“${l.name}”`)}
                  >
                    Add to cart
                  </button>
                  <button className="btn-alt py-1.5 text-sm" onClick={() => edit(l)}>
                    Edit
                  </button>
                  {user && (
                    <button
                      className="btn-alt py-1.5 text-sm"
                      title="Repeat this list every week or two"
                      onClick={() => setRepeatFor(repeatFor === l.id ? '' : l.id)}
                    >
                      🔁 Repeat
                    </button>
                  )}
                </div>
                {repeatFor === l.id && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-frost p-2 text-sm">
                    <span>Every</span>
                    <select
                      className="inp w-auto py-1 text-sm"
                      value={repeatEvery}
                      onChange={(e) => setRepeatEvery(e.target.value === '2' ? 2 : 1)}
                    >
                      <option value={1}>week</option>
                      <option value={2}>two weeks</option>
                    </select>
                    <span>on</span>
                    <select
                      className="inp w-auto py-1 text-sm"
                      value={repeatDay}
                      onChange={(e) => setRepeatDay(Number(e.target.value))}
                    >
                      {WEEKDAYS.map((d, i) => (
                        <option key={d} value={i}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <button className="btn py-1 text-sm" onClick={() => repeatList(l)}>
                      Save
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <input
              className="inp w-auto flex-1 py-1.5 text-sm"
              placeholder="List name, e.g. Weekly order"
              maxLength={60}
              value={listName}
              onChange={(e) => setListName(e.target.value)}
            />
            <button className="btn-alt py-1.5 text-sm" onClick={() => saveList(cartItems())}>
              Save my cart as a list
            </button>
          </div>
        )}
      </section>

      {/* Type or paste */}
      <section
        ref={typed}
        className="scroll-mt-24 space-y-3 rounded-2xl border border-line bg-white p-4 sm:p-5"
      >
        <h2 className="text-lg font-bold">Type or paste your order</h2>
        <p className="text-sm text-ink/60">
          One product per line: the code or name, then the quantity. Add “ctn” for cartons.
        </p>
        <textarea
          className="inp min-h-40 font-mono text-sm"
          placeholder={'S001 10\nChicken wings 5 ctn\n3 x Milo can'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn" disabled={!text.trim()} onClick={check}>
          Check my order
        </button>

        {rows.length > 0 && (
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-sm">
                <thead className="bg-frost text-left text-xs text-ink/60">
                  <tr>
                    <th className="p-2">You typed</th>
                    <th className="p-2">Product</th>
                    <th className="p-2">Unit</th>
                    <th className="p-2">Qty</th>
                    <th className="p-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const p = byId.get(r.pick);
                    const set = (patch: Partial<Row>) =>
                      setRows(rows.map((x, j) => (j === i ? {...x, ...patch} : x)));
                    return (
                      <tr key={r.key} className="border-t border-line/60 align-top">
                        <td className="p-2 text-ink/60" translate="no">
                          {r.text}
                        </td>
                        <td className="p-2">
                          {r.options.length === 0 ? (
                            <span className="text-label">Not found</span>
                          ) : r.options.length === 1 ? (
                            <span translate="no">{r.options[0].name}</span>
                          ) : (
                            <select
                              className="inp py-1 text-sm"
                              value={r.pick}
                              onChange={(e) => {
                                const np = byId.get(e.target.value);
                                set({
                                  pick: e.target.value,
                                  unit: np ? unitFor(np, r.unit === CTN) : r.unit,
                                });
                              }}
                            >
                              {r.options.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.name}
                                </option>
                              ))}
                            </select>
                          )}
                          {p && p.stock <= 0 && <p className="text-xs text-label">Out of stock</p>}
                        </td>
                        <td className="p-2">
                          {p && sellsCartons(p) && sellsPieces(p) ? (
                            <select
                              className="inp w-auto py-1 text-sm"
                              value={r.unit}
                              onChange={(e) => set({unit: e.target.value as Unit})}
                            >
                              <option value={PCS}>{p.unit || 'PCS'}</option>
                              <option value={CTN}>{`CTN (${cartonSize(p)})`}</option>
                            </select>
                          ) : p ? (
                            <span>
                              {r.unit === CTN ? `CTN (${cartonSize(p)})` : p.unit || 'PCS'}
                            </span>
                          ) : null}
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            className="inp w-20 py-1 text-sm"
                            value={r.qty}
                            onChange={(e) =>
                              set({qty: Math.max(0, Math.floor(+e.target.value || 0))})
                            }
                          />
                        </td>
                        <td className="p-2 text-right">
                          {p ? money(price(p, r.qty, r.unit) * r.qty) : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto font-bold">
                {`${ready.length} of ${rows.length} ready · ${money(total)}`}
              </p>
              <button
                className="btn"
                disabled={!ready.length}
                onClick={() => addItems(rowItems(), 'your order')}
              >
                Add all to cart
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <input
                className="inp w-auto flex-1 py-1.5 text-sm"
                placeholder="List name, e.g. Weekly order"
                maxLength={60}
                value={listName}
                onChange={(e) => setListName(e.target.value)}
              />
              <button
                className="btn-alt py-1.5 text-sm"
                disabled={!ready.length}
                onClick={() => saveList(rowItems())}
              >
                Save as a list
              </button>
            </div>
          </div>
        )}
      </section>

      {msg && (
        <p
          role="status"
          className="sticky bottom-20 rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-lg"
        >
          {msg}{' '}
          <Link href="/cart" className="font-semibold underline">
            Go to cart
          </Link>
        </p>
      )}
    </div>
  );
}
