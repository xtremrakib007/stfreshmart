# Sairah Trading Sdn Bhd, Perak: Wholesale Ordering

## Go-live steps

1. Create a Firebase project. Set Firestore and Storage location to `asia-southeast1` (Singapore, closest to Perak). Enable Email/Password sign-in. Upgrade to Blaze (Cloud Functions needs it; costs depend on usage).
2. Install dependencies: `npm i` and `cd functions && npm i && cd ..`. Copy `.env.example` to `.env.local` and fill in the web app keys.
3. Select the Firebase project with `firebase use --add`, then run `npm run build` and `firebase deploy --only functions,hosting,storage`. **Do not deploy Firestore rules yet**; migrate legacy private-price fields first.
4. Create the first admin manually: add a user in Firebase Authentication, then create `users/<uid>` with `{name, email, role:"admin", active:true}`. Sign in as this administrator.
5. Back up/export Firestore in the Firebase Console. Open Admin > Products and run “Preview private price migration (read-only)” first. Review its counts, then run “Migrate legacy private price fields” and verify the reported counts plus sample product documents. The preview does not write data and may become stale if products change.
6. Only after the migration succeeds, deploy hardened Firestore rules: `firebase deploy --only firestore:rules`.
7. Verify customer checkout, staff order workflow, admin product editing, and that customer/staff accounts cannot read `productPrivate` documents.
8. Open Admin > Settings to set the company name, logo and WhatsApp number (for example, `60123456789`).
9. Use Admin > Import to upload the Excel price list, then add product photos in Admin > Products.
10. After deploying Functions, verify the `expireStockReservations` Cloud Scheduler job exists and its executions succeed. It should run every 10 minutes in `Asia/Kuala_Lumpur`; this scheduled job cancels pending orders whose stock reservation has expired and releases the reserved stock. Confirm this in Cloud Scheduler and Cloud Logging rather than assuming deployment succeeded.
11. Configure and test Firebase App Check for the production web app before setting `ENFORCE_CHECKOUT_APP_CHECK=true` in the Functions environment. Enforcement is opt-in and remains disabled unless the value is exactly `true`. Verify legitimate customer checkout first after enabling it.

## Prices, cartons and wholesale customers

- **Customer types:** visitors (not logged in), logged-in customers, wholesale customers (shop accounts whose ERP outlet is in the 📦 Wholesale category), and staff/Sales App reps (staff prices).
- **Price lists:** each type has a piece price, a carton price and quantity slabs, counted in pieces or in cartons. A customer pays the lowest price of the lists they qualify for: wholesale customers also get logged-in prices, and everyone gets visitor prices.
- **One rule for the website and checkout:** the rule is in `functions/pricing.js`. The website imports the same file (`src/lib/pricing.ts`), so the price shown is the price charged; `createOrder` checks it again inside the stock transaction.
- **Cartons:** a product is sold by the carton when it has a carton size of 2 or more and a carton price. Customers buy a product's cartons and pieces together (one cart line, e.g. 2 CTN + 5 BTL); checkout prices each part with its own price and slabs. Stock is counted in pieces; carton order lines record `byCarton`, `ctnSize` and `pieces`. A product can be sold by the carton only (`cartonOnly`, for everyone, staff included): set in ERP Settings → Online shop for all products with a carton size, or per product (Website sells this product); for website-only products in Admin → Products. Products without a carton size always sell by the piece.
- **Where prices are set:**
  - ERP products: in the STSB ERP product editor (Online shop prices) or its product Excel sheet, with default markups in ERP Settings → Online shop.
  - Website-only products: in Admin → Products and Admin → Import (`MEMBER PRICE`, `WHOLESALE PRICE` columns).
- **Where they are stored:** `products` (visitor prices), `memberPrices`, `wholesalePrices` (readable only by wholesale customers and staff) and `staffPrices`.

## How it is secured

- Staff prices are in `staffPrices/{sku}`; rules allow only active staff/admin to read them.
- Customers can read active product documents; private cost and minimum-price values belong in the admin-only `productPrivate/{sku}` collection.
- Orders must be created through the `createOrder` Cloud Function, which recalculates prices and reserves stock atomically before saving the pending order.
- Each pending checkout reserves available stock immediately. Staff acceptance consumes that reservation without deducting stock twice; cancellation restores stock. Reservations expire after 60 minutes and are released by the scheduled `expireStockReservations` function.
- Order status transitions, stock reservation/release, and inventory movement history are handled by trusted server-side Functions; direct client order mutations are denied.
- Product create/update/delete operations are admin-only. Inventory history is written by trusted functions, not directly by clients.
- Staff accounts are created by Cloud Functions, never from the browser.
- Customer accounts (made by the STSB ERP link from each outlet's mobile number) have no password anyone knows. A customer sets their own with a 6-digit code sent on WhatsApp: the STSB backend (`/api/shop-login-code` on stfm-sales) checks the number, stores a salted hash in `loginCodes/{digits}` (unreadable by browsers) and queues the message; `verifyLoginCode` here checks it (10 minutes, 5 tries), sets the password and logs the customer in. There is no shared first password.
- Guest (not logged-in) checkouts are limited to 3 an hour per phone number and 6 an hour per connection (`checkoutLimits`, server-only).
- Sales App reps who arrive through the STSB Catalogue get the `catalogue` role: they browse and order at staff prices, but cannot read other customers' orders, stock history or suppliers, or change order status. STSB admins get `staff`.
- Product image uploads are limited to active admins and files under 5 MB.
- Staff order workflow transitions are validated server-side; direct client order creation and updates are denied.

## Chat files, products and promotions

Customers can send photos, videos and documents in the shop chat, and can tap "Ask about this" on a product to send it as a card. Staff (Admin → Chats) can also send products, products on promotion, and a link to the Promotions page. Product cards always show the shopper's live price.

- Files are stored at `chatFiles/{chatId}/…`. Only the chat's customer and chat staff can read them, with a 20 MB limit and a list of allowed types (see `storage.rules`).
- Deploy `storage.rules` and `firestore.rules` together with this change.

## Push notifications

Shoppers can turn on notifications on Android, desktop browsers and the installed app. On iPhone and iPad (iOS 16.4+), they must first add the shop to the Home Screen and open it from there.

- **Chat replies:** "🔔 Notify me when you reply" in the chat. Replies from shop admin or the ERP are pushed, and tapping one opens the chat.
- **Order updates:** "🔔 Notify me about this order" after checkout. Each status change (accepted, preparing, ready, on the way, delivered, cancelled) is pushed. A logged-in customer's devices get updates for all their orders.
- **Deals:** "🔔 Tell me about new deals" on the Promotions page. Admin → Notifications sends a title, message, shop page and optional picture to those devices, at most 10 a day.
- Once notifications are on, new chats and orders on that device are followed without asking again.
- Devices are stored in `pushDevices` (functions only) and sends are logged in `pushCampaigns` (admins read). Dead tokens are removed when a send fails.
- Optional: set the repository secret `NEXT_PUBLIC_FB_VAPID_KEY` to your own Web Push key (Firebase Console → Project settings → Cloud Messaging → Web Push certificates). Without it, Firebase's default key is used.
- Deploy: functions (`orderStatusPush`, `pushRegister`, `pushUnregister`, `sendPromoPush`, and the updated `chatMessageCreated`), `firestore.rules`, then the website.

## Favourites, standing orders and cart reminders

- **Favourites:** ♡ on every product card. Signed-in customers keep them in `favourites/{uid}` (any device); guests in the browser. **My favourites** (`/favourites`, in the menu and footer) lists them ready to add.
- **Standing orders:** on Quick order, **🔁 Repeat** on one of "My usual lists" (signed in) repeats it every week or two on a chosen day (`standingOrders/{uid}`, at most 5). The day before, at 9:20 am, the customer's devices get a reminder (`standingOrderReminders`); tapping it opens `/quick-order?standing=<id>`, which puts the list in the cart to check and place through the normal checkout, so prices, stock and payment are checked as usual. Pause, resume or stop on the same page.
- **Cart reminders:** a signed-in customer's cart size is kept in `carts/{uid}` (only they write it, nobody reads it but the functions). If they leave products in it, one push reminder goes out 3 hours later (`cartReminders`, every 30 minutes, not between 9 pm and 9 am, not for carts older than 2 days). Placing an order cancels it.
- Reminders reach customers who have notifications on. Deleting an account also deletes these three records.
- Deploy: functions (`standingOrderReminders`, `cartReminders`, the updated `createOrder` and `deleteMyAccount`), `firestore.rules`, then the website.

## Known limits / before production

- Deployment/migration sequence matters: deploy the callable and admin UI, sign in as an administrator, use Admin > Products > “Migrate legacy private price fields”, verify completion, and only then deploy the hardened Firestore rules. Until migration completes, legacy fields in existing product documents may still be readable by clients. Back up Firestore first.
- The migration is admin-only and safe to rerun, but verify the reported counts and sample documents before tightening rules.
- The reservation expiry scheduler requires a successful Functions deployment and a working Cloud Scheduler job. Confirm scheduler execution and inspect logs before relying on automatic stock release; do not assume a passing CI run means production has been deployed.
- Firebase App Check enforcement for checkout is intentionally disabled by default until the production web app is registered, attested, and tested. Do not enable enforcement before validating the legitimate customer flow.
- Order alerts here are in-app (sound, badge, tab title) while the admin page is open. Once an order reaches the STSB ERP (within seconds through the order ping, at most 2 minutes through the scheduled pull), ERP admins get an app notification, and the staff numbers set in ERP → Settings → WhatsApp → “New website order alerts to staff” get a WhatsApp message (sent by `wa-sender`, held during its night hours).
- Run build, function checks, and Firebase Emulator security-rule tests before deploying.

## Tests

- Formatting and lint: `npm run format:check` and `npm run lint` (`npm run format` fixes formatting).
- Source checks: `cd functions && npm run test:security`.
- Emulator tests (Firestore rules, Storage rules and all Cloud Functions against the Firebase Emulator Suite): `cd emulator-tests && npm install && npm test`. Requires Node 22 and Java 11+. Uses the offline `demo-stfreshmart` project, so no real Firebase data is touched.
- Behind an HTTP(S) proxy, the Firebase CLI routes the Storage emulator's Firestore lookups through the proxy, so the admin image-upload test is skipped there. Run without a proxy to cover it.
