# Switching on accounts: steps for Amol

Everything here is on free tiers. The laptop is easier than the phone for steps A and B3.
Send Claude the two values marked **send**; never send the Google client secret.

## A. Google sign-in client (about 10 minutes)
1. Open https://console.cloud.google.com and sign in with the Google account that should own the app.
2. Top bar: project picker > **New project** > name `QMS Tools` > **Create**, then select it.
3. Menu > **Google Auth Platform** (older menus: APIs & Services > OAuth consent screen) > **Get started**.
4. App information: app name `QMS Tools by Flow360`, user support email = your email. Audience: **External**. Contact email = your email. Tick the policy box > **Create**.
5. **Branding**: home page `https://qmstools.flow360.tech`, privacy policy `https://qmstools.flow360.tech/privacy/`, terms `https://qmstools.flow360.tech/terms/`. Authorised domain: `flow360.tech`. Do not upload a logo (a logo triggers Google's review). **Save**.
6. **Data access**: add only `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. **Save**. (These basic scopes need no Google review.)
7. **Audience**: press **Publish app** and confirm, so anyone can sign in (in "Testing" only listed test users can).
8. **Clients** > **Create client** > type **Web application**, name `qmstools`.
   Authorised redirect URI: `https://qmstools.flow360.tech/api/auth/google/callback` > **Create**.
9. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) > **send** it to Claude. Keep the dialog open for the secret in step C.

## B. Database (Cloudflare D1, about 5 minutes)
1. https://dash.cloudflare.com > **Storage & databases** > **D1 SQL database** > **Create database**.
   Name `qmstools`, location hint **Asia-Pacific** > **Create**.
2. Copy the **Database ID** on the database page > **send** it to Claude.
3. Open the database's **Console** tab, paste the whole of `migrations/0001_accounts.sql` from the pull request, press **Execute**. You should see 9 tables under **Tables**.

## C. Secret in the Worker (2 minutes)
1. Cloudflare > **Workers & Pages** > `qmsutility` > **Settings** > **Variables and Secrets** > **Add**.
2. Type **Secret**, name `GOOGLE_CLIENT_SECRET`, value = the client secret from A9 > **Deploy** (or **Save**).
3. While there, open **Settings** > **Build** and check the deploy command is `npx wrangler deploy` and the build command is `npm run build`.

## D. Encrypted file storage (optional, Cloudflare R2)
R2 has a free tier (10 GB stored, 1 million uploads and 10 million downloads a month), but Cloudflare
asks you to add a payment method to switch R2 on. The code caps total storage at 9 GB so it stays inside
the free tier. Skip this step if you do not want a card on the account; everything else works without it.
1. Cloudflare > **R2 Object Storage** > follow **Purchase R2 / Get started** (free plan).
2. **Create bucket** > name `qmstools-files`, location **Automatic** > **Create**. Leave public access off.
3. Tell Claude it exists; Claude switches the `FILES` binding on in `wrangler.jsonc`.

## E. Merge and check
1. Claude adds the Client ID and Database ID to the pull request and tells you it is ready.
2. Say "merge" in the thread. After the deploy, open https://qmstools.flow360.tech/account/, tick the box and sign in.
3. Claude checks the live site: sign-in, sync between two browsers, delete account.

## Before payments open
- Confirm the business name and postal address to show as the Data Fiduciary, and who the grievance contact is (name or role).
- Ask a lawyer to review /privacy/, /terms/ and /confidentiality/ (all marked as drafts), and your CA about receipts vs GST tax invoices.
