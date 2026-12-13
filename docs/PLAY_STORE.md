# The shop's Android app on Google Play

**Sairah Trading** (`com.sairahtrading.shop`) is the online shop at
https://sairahtrading.my, opened full screen by Chrome. Android calls this a
Trusted Web Activity. The app is in `android-twa/`.

The app shows the live website. A website change reaches the app as soon as
the website is deployed, with no new app release. A new release is needed only
when `android-twa/` changes: the name, icons, colours or Android version.

## 1. The website address (once)

1. **Firebase console** (project `stfreshperak`) → Hosting → **Add custom
   domain**: enter `sairahtrading.my`. Add the DNS records it shows at your
   domain registrar, then wait for the certificate (up to 24 hours).
2. Keep `www.stfreshmart.my` connected and add a redirect to
   `sairahtrading.my`, so old links keep working.
3. Firebase console → Authentication → Settings → **Authorized domains**: add
   `sairahtrading.my`.
4. If App Check is on: Google Cloud console → Security → reCAPTCHA → the
   shop's key → add `sairahtrading.my` to its domains.
5. Shop → Admin → Settings → **Online payment**: set the shop address to
   `https://sairahtrading.my` and save.

## 2. The upload key (once)

Google Play signs the app for users with its own key (Play App Signing). You
sign each upload with your **upload key**.

1. GitHub → **Actions** → **Android app** → **Run workflow**. Tick **Make a
   new upload key**, then run it.
2. Open the run and download **upload-key-SECRET**. It contains files named
   after the secrets they go in.
3. Repository → Settings → **Secrets and variables** → Actions → **New
   repository secret**. Make `TWA_KEYSTORE_BASE64`, `TWA_KEYSTORE_PASSWORD` and
   `TWA_KEY_ALIAS`, each with the contents of its `.txt` file.
4. Keep `upload.jks` and its password safe, for example in a password manager.
   Then delete the download from the run (the bin icon next to it).

If the upload key is ever lost, Play Console can reset it (App integrity →
Request upload key reset).

## 3. Link the app and the website

Android checks that the website names the app's signing keys. Until it does,
the app shows an address bar at the top.

Add the repository variable **`TWA_SHA256_FINGERPRINTS`** (Settings → Secrets
and variables → Actions → **Variables** tab), with two fingerprints separated
by a comma:

- the **upload key's**: `SHA256_FINGERPRINT.txt` from step 2;
- the **app signing key's**: Play Console → the app → Test and release →
  Setup → **App signing**. It appears after the first upload (step 5).

Then deploy the website (Actions → Deploy website → Run workflow). Check
https://sairahtrading.my/.well-known/assetlinks.json shows both.

## 4. Build the release

GitHub → Actions → **Android app** → Run workflow (leave the box unticked).
Download **sairah-trading-android-N** from the run. It holds:

- `app-release.aab`: this goes to Play Console;
- `app-release.apk`: install it on a phone to try it first.

Every run gets a higher version code. To show a new version name, change
`versionName` in `android-twa/twa.properties`.

## 5. Play Console (personal account)

1. **Create app**: name _Sairah Trading_; default language English (United
   Kingdom) or Malay; App; Free.
2. **Store listing**:
   - Short description (80 characters at most): _Order meat, fish, poultry
     and drinks at wholesale prices, delivered to your shop._
   - Full description: what you sell, areas delivered, minimum order, how to
     pay, and that businesses can sign up for customer prices.
   - App icon 512 × 512: `public/icon-512.png`.
   - Feature graphic 1024 × 500: a banner from Admin → Banners works.
   - Phone screenshots, at least 2: take them on a phone in the app (home,
     product, cart, track order).
   - Category: **Shopping**. Contact email and the website.
3. **App content**:
   - Privacy policy: `https://sairahtrading.my/terms#privacy`.
   - **Data deletion**: `https://sairahtrading.my/delete-account`. Users can
     delete their account in the app (My account → Delete my account) or ask
     there without logging in.
   - Ads: no. App access: give a test customer login (mobile number and
     password) so reviewers can see My account.
   - Target audience: 18 and over. Content rating: fill in the questionnaire
     (no violence etc.).
   - Financial features: none. Payments are for physical goods, so Google
     Play billing is not needed.
   - **Data safety**: see below.
4. **Closed testing first.** A personal developer account must run a closed
   test with **at least 12 testers for 14 days in a row** before it may apply
   for production.
   - Test and release → Testing → **Closed testing** → Create track. Upload
     `app-release.aab` and add the testers' Gmail addresses (an email list).
   - Send testers the opt-in link. They must join and keep the app installed
     for the 14 days; ask them to open it now and then.
   - After 14 days: Dashboard → **Apply for production**, answer the
     questions about the test, and wait for review (usually up to 7 days).
5. **Production**: once approved, create a production release with the same
   or a newer `.aab`, and roll it out.

### Data safety answers

| Data                                                         | Collected                                     | Why                                                      | Shared                      |
| ------------------------------------------------------------ | --------------------------------------------- | -------------------------------------------------------- | --------------------------- |
| Name, phone number, address (delivery)                       | Yes                                           | App functionality (orders, delivery), account management | No (service providers only) |
| Email address                                                | No                                            |                                                          |                             |
| Purchase history                                             | Yes                                           | App functionality                                        | No                          |
| Messages (chat with the shop), photos and files sent in chat | Yes                                           | Customer support                                         | No                          |
| App interactions, crash logs                                 | Yes                                           | Analytics, app functionality                             | No                          |
| Device IDs (notification token)                              | Yes                                           | Notifications                                            | No                          |
| Payment info                                                 | No: online payments are on Billplz's own page |                                                          |                             |

- Data is encrypted in transit: **yes**.
- Users can request deletion: **yes**, in the app and at
  https://sairahtrading.my/delete-account.

## Account deletion: what happens

`deleteMyAccount` (the customer) or `deleteCustomerAccount` (an admin, from a
request in Admin → **Deletions**) removes:

- the login and profile;
- saved lists and "buy again";
- the business sign-up;
- chats, with their photos and files;
- notification devices.

Orders stay as business and tax records, unlinked from the account.
`deletedAccounts/{uid}` records the closure, so the ERP link does not make the
login again. The customer can sign up again later. Answer requests within 30
days.

## Notifications in the app

The shop's notifications (order updates, chat replies, promotions) appear as
the app's notifications. Chrome passes them on. On Android 13 and newer the
phone asks the customer to allow them the first time.
