'use client';
import {canChat, tabsFor} from '@/lib/staff-roles';
import {ProductsView} from './products-view';
import {Vouchers} from './vouchers';
import {useEffect, useRef, useState} from 'react';
import {collection, onSnapshot, orderBy, query, limit} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import type {Order} from '@/lib/types';
import {reportError} from '@/lib/errors';
import {Products} from './products';
import {Suppliers} from './suppliers';
import {InventoryHistory} from './inventory-history';
import {Orders} from './orders';
import {Staff} from './staff';
import {ImportTab} from './import';
import {SettingsTab} from './settings';
import {Chats, useChats} from './chats';
import {ReviewsAdmin} from './reviews';
import {ListsAdmin} from './lists';
import {ProblemsAdmin} from './problems';
import {PushTab} from './push';
import {Deletions} from './deletions';
import {AdminHome, SECTIONS, SectionBar, useSection, useWaiting} from './dashboard';

function beep() {
  try {
    const a = new AudioContext(),
      o = a.createOscillator();
    o.connect(a.destination);
    o.frequency.value = 880;
    o.start();
    o.stop(a.currentTime + 0.25);
  } catch {}
}
export default function Admin() {
  const {role, staffRole, products, settings} = useStore();
  const me = {role, staffRole};
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersError, setOrdersError] = useState('');
  const prev = useRef<number | null>(null);
  const {chats, error: chatsError} = useChats(canChat(me));
  const unreadChats = chats.filter((c) => c.staffUnread).length;
  const prevChats = useRef<number | null>(null);
  useEffect(() => {
    if (prevChats.current !== null && unreadChats > prevChats.current) beep();
    prevChats.current = unreadChats;
  }, [unreadChats]);

  useEffect(() => {
    if (role === 'admin' || role === 'staff') {
      return onSnapshot(
        query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(300)),
        (s) => {
          setOrdersError('');
          setOrders(s.docs.map((d) => ({id: d.id, ...d.data()}) as Order));
        },
        (e) => {
          // The listener stops after an error, so new orders would go unnoticed.
          reportError('admin:orders', e);
          setOrdersError(
            'Orders stopped updating, so new orders will not sound an alert. Reload this page.',
          );
        },
      );
    }
  }, [role]);

  const pending = orders.filter((o) => o.status === 'Pending').length;
  useEffect(() => {
    if (prev.current !== null && pending > prev.current) beep();
    prev.current = pending;
    document.title = pending ? `(${pending}) New orders` : role === 'admin' ? 'Admin' : 'Orders';
  }, [pending, role]);

  // Admins see everything; staff the sections of their job role
  // (functions/staff-roles.js). 'Dashboard' there means today's numbers.
  const TABS = tabsFor(me) ?? ['Dashboard', ...SECTIONS.map((s) => s.key)];
  const sections = SECTIONS.filter((s) => TABS.includes(s.key));
  const keys = sections.map((s) => s.key);
  const [shown, open] = useSection(keys);
  const newLists = useWaiting('listOrders', keys.includes('Lists'));
  const newProblems = useWaiting('orderProblems', keys.includes('Problems'));

  if (role === 'customer' || !TABS.length)
    return (
      <p className="py-16 text-center">Staff and admins only. Log in with your staff account.</p>
    );
  const badges: Record<string, number> = {
    Orders: pending,
    Chats: unreadChats,
    Lists: newLists,
    Problems: newProblems,
  };
  const section = sections.find((s) => s.key === shown);

  return (
    <div>
      {ordersError && (
        <p
          role="alert"
          className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          {ordersError}
        </p>
      )}
      {section ? (
        <SectionBar section={section} sections={sections} badges={badges} open={open} />
      ) : (
        <div className="mb-5">
          <h1 className="text-2xl font-bold">{role === 'admin' ? 'Shop admin' : 'Staff'}</h1>
          <p className="text-sm text-ink/60">
            {new Date().toLocaleDateString(undefined, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </p>
        </div>
      )}
      {!section && (
        <AdminHome
          sections={sections}
          badges={badges}
          orders={orders}
          showStats={TABS.includes('Dashboard')}
          showSales={role === 'admin'}
          currency={settings.currency}
          lowStock={
            products.filter((p) => p.stock > 0 && p.stock <= settings.lowStockThreshold).length
          }
          outOfStock={products.filter((p) => p.stock <= 0).length}
          open={open}
        />
      )}
      {shown === 'Products' && (role === 'admin' ? <Products /> : <ProductsView />)}
      {shown === 'Suppliers' && role === 'admin' && <Suppliers />}
      {shown === 'Orders' && <Orders orders={orders} />}
      {shown === 'Chats' && <Chats chats={chats} error={chatsError} />}
      {shown === 'Problems' && <ProblemsAdmin />}
      {shown === 'Lists' && <ListsAdmin />}
      {shown === 'Reviews' && role === 'admin' && <ReviewsAdmin />}
      {shown === 'Vouchers' && role === 'admin' && <Vouchers />}
      {shown === 'Notifications' && role === 'admin' && <PushTab />}
      {shown === 'Inventory' && <InventoryHistory />}
      {shown === 'Staff' && role === 'admin' && <Staff />}
      {shown === 'Deletions' && role === 'admin' && <Deletions />}
      {shown === 'Import' && role === 'admin' && <ImportTab />}
      {shown === 'Settings' && role === 'admin' && <SettingsTab />}
    </div>
  );
}
