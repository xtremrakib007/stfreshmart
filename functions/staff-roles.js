// Shop staff job roles and what each may do, shared by the website (admin
// tabs and buttons) and the server (functions and their checks), so both say
// the same. Admins can do everything. Staff accounts made before job roles
// (no staffRole) count as office admins.
'use strict';

const STAFF_ROLES = {
  sr: 'Sales representative (SR)',
  office: 'Office admin',
  rm: 'Regional manager (RM)',
  storeman: 'Storeman',
  delivery: 'Delivery man',
};
const DEFAULT_STAFF_ROLE = 'office';

/** Admin tabs each job role sees (admins see all). */
const TABS = {
  sr: ['Orders', 'Lists', 'Chats', 'Products'],
  office: ['Dashboard', 'Orders', 'Lists', 'Problems', 'Chats', 'Products', 'Inventory'],
  rm: ['Dashboard', 'Orders', 'Lists', 'Problems', 'Chats', 'Products', 'Inventory'],
  storeman: ['Dashboard', 'Orders', 'Products', 'Inventory'],
  delivery: ['Orders'],
};

/** Order status changes each job role may make (target statuses). */
const ORDER_MOVES = {
  sr: [],
  office: ['Accepted', 'Preparing', 'Ready', 'Out For Delivery', 'Delivered', 'Cancelled'],
  rm: ['Accepted', 'Preparing', 'Ready', 'Out For Delivery', 'Delivered', 'Cancelled'],
  storeman: ['Preparing', 'Ready'],
  delivery: ['Out For Delivery', 'Delivered'],
};

/** A staff profile's job role ('' for admins and non-staff). */
function staffRoleOf(profile) {
  if (!profile || profile.role !== 'staff') return '';
  return Object.prototype.hasOwnProperty.call(STAFF_ROLES, profile.staffRole)
    ? profile.staffRole
    : DEFAULT_STAFF_ROLE;
}

/** The admin tabs this profile sees. */
function tabsFor(profile) {
  if (profile && profile.role === 'admin') return null; // all
  const r = staffRoleOf(profile);
  return r ? TABS[r] : [];
}

/** Whether this profile may move an order to `to`. */
function canMoveOrder(profile, to) {
  if (!profile || profile.active !== true) return false;
  if (profile.role === 'admin') return true;
  const r = staffRoleOf(profile);
  return !!r && ORDER_MOVES[r].includes(to);
}

/** Whether this profile reads and answers customer chats. */
function canChat(profile) {
  if (profile && profile.role === 'admin') return true;
  return TABS[staffRoleOf(profile)]?.includes('Chats') === true;
}

/** Whether this profile turns customers' photo and voice lists into orders (functions/list-orders.js). */
function canPrepareLists(profile) {
  if (!profile || profile.active !== true) return false;
  if (profile.role === 'admin') return true;
  return profile.role === 'staff' && TABS[staffRoleOf(profile)]?.includes('Lists') === true;
}

module.exports = {
  canPrepareLists,
  STAFF_ROLES,
  DEFAULT_STAFF_ROLE,
  staffRoleOf,
  tabsFor,
  canMoveOrder,
  canChat,
};
