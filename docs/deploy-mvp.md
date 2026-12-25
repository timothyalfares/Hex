# Hex Zero-AWS MVP Deployment Runbook

This runbook deploys `apps/web` as a single **Zero-AWS SaaS MVP** using:
- **Database:** Neon PostgreSQL 16
- **Hosting:** Vercel (`apps/web`)
- **Payments:** Stripe Checkout + Connect Express (direct agency payouts) + Studio subscriptions + signed webhooks
- **Transactional Email:** Resend (zero-SDK REST adapter)
- **Rate Limiting:** Upstash Redis (zero-SDK REST adapter)

No AWS account, S3 bucket, SQS queue, or separate `apps/worker` container is required for launch.

---

## 1. Provision Neon PostgreSQL 16

1. Create a new Neon project running **PostgreSQL 16**.
2. Copy the **pooled** connection string (`DATABASE_URL` with `?sslmode=require`).
3. Apply all Drizzle SQL migrations against the production database:

```bash
DATABASE_URL="postgres://<user>:<pass>@<host>/<db>?sslmode=require" pnpm db:migrate
```

Verify migrations exit `0` with no errors.

---

## 2. Configure Resend (Transactional Email)

1. Sign in to Resend and add your sending domain (e.g., `notifications.yourdomain.com`).
2. Add the **SPF** and **DKIM** DNS records shown by Resend and wait for verification.
3. Create a sending-scoped API key.
4. Record these env vars for Vercel:
   - `EMAIL_DRIVER="resend"`
   - `EMAIL_FROM="Hex <noreply@yourdomain.com>"`
   - `RESEND_API_KEY="re_..."`

> **Tip:** Without `RESEND_API_KEY`, Hex safely falls back to `ConsoleEmailAdapter` and never breaks DB mutations.

---

## 3. Provision Upstash Redis (Rate Limiting)

1. Create a free Upstash Redis database in the same region as your Vercel deployment.
2. Copy the REST credentials:
   - `UPSTASH_REDIS_REST_URL="https://...upstash.io"`
   - `UPSTASH_REDIS_REST_TOKEN="..."`

This enforces shared rate limits across serverless instances on `/api/public/portal/*` (`GET` 60/60s, `POST` 20/60s) and `POST /api/auth/*` (15/60s). If unset, Hex falls back to an in-memory fixed-window limiter.

---

## 4. Deploy `apps/web` to Vercel

1. Import the Git repository into Vercel.
2. Configure **Project Settings**:
   - **Framework Preset:** Next.js
   - **Root Directory:** `.` (or `apps/web` with Turborepo workspace install)
   - **Install Command:** `pnpm install --frozen-lockfile`
   - **Build Command:** `pnpm --filter @hex/web build`
   - **Output Directory:** `apps/web/.next`
3. Generate a strong auth secret locally:

```bash
openssl rand -base64 32
```

4. Add all **Environment Variables** in Vercel (Production & Preview):

| Variable | Example / Source |
| :--- | :--- |
| `DATABASE_URL` | Neon pooled Postgres URL |
| `DB_POOL_MAX` | Serverless pool max per isolate (recommended `1`–`2` on Vercel/PgBouncer; default `5`) |
| `DB_PREPARE` | Set `"false"` when using transaction-mode poolers (PgBouncer / Neon pooler); default `"true"` |
| `BETTER_AUTH_SECRET` | Output of `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | `https://app.yourdomain.com` |
| `NEXT_PUBLIC_APP_URL` | `https://app.yourdomain.com` |
| `EMAIL_DRIVER` | `resend` |
| `EMAIL_FROM` | `Hex <noreply@yourdomain.com>` |
| `RESEND_API_KEY` | Resend API key |
| `UPSTASH_REDIS_REST_URL` | Upstash REST URL (required in production unless `ALLOW_IN_MEMORY_RATE_LIMIT=true`) |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash REST token |
| `TRUSTED_IP_HEADER` | Single trusted client IP header (`x-vercel-forwarded-for` on Vercel, `cf-connecting-ip` on Cloudflare, `x-forwarded-for` behind ALB/nginx) |
| `TRUSTED_PROXY_HOPS` | Number of trusted reverse-proxy hops from the right when using `x-forwarded-for` (default `1`) |
| `STRIPE_SECRET_KEY` | `sk_test_...` (staging) or `sk_live_...` (prod) |
| `STRIPE_WEBHOOK_SECRET` | Invoice payment webhook signing secret (Step 5) |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Stripe Connect Express `account.updated` webhook signing secret (Step 5; Spec 010) |
| `STRIPE_CONNECT_APPLICATION_FEE_BPS` | Optional platform fee in basis points (`"0"` = no fee; e.g., `"250"` = 2.50%) |
| `STRIPE_STUDIO_PRICE_ID` | Recurring `$49/mo` USD Studio Price ID (optional; disables upgrades if unset) |
| `STRIPE_BILLING_WEBHOOK_SECRET` | Subscription billing webhook signing secret (Step 5) |

5. Deploy and attach your custom domain.

---

## 5. Configure Stripe, Connect Express & Webhooks

1. Enable **Stripe Connect Express** in Stripe Dashboard → **Settings → Connect**:
   - Configure branding (name: **Hex**, icon: `apps/web/src/app/icon.svg`, brand color: `#003441`).
   - Express accounts let studios onboard directly and receive client portal invoice payments into their own bank account.
2. In Stripe Dashboard → **Developers → Webhooks → Add endpoint**, create **3 separate endpoints**:

| Endpoint URL | Event Scope | Events to Listen To | Vercel Env Var |
| :--- | :--- | :--- | :--- |
| `https://app.yourdomain.com/api/webhooks/stripe` | **Your account** | `checkout.session.completed` | `STRIPE_WEBHOOK_SECRET` |
| `https://app.yourdomain.com/api/webhooks/stripe-billing` | **Your account** | `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed` | `STRIPE_BILLING_WEBHOOK_SECRET` |
| `https://app.yourdomain.com/api/webhooks/stripe-connect` | **Events on Connected accounts** ⚠️ | `account.updated` | `STRIPE_CONNECT_WEBHOOK_SECRET` |

> **Important:** The Connect webhook **must** be created under **"Events on Connected accounts"** (not "Your account"), or `account.updated` events will never fire and studios will stay stuck on `Onboarding incomplete`.

3. Configure Stripe **Customer Portal** (Settings → Billing → Customer portal) so active/past-due agencies can update payment methods and cancel subscriptions.
4. Set `STRIPE_CONNECT_APPLICATION_FEE_BPS` (`"0"` for no platform fee, or integer bps like `"250"` for `2.50%`).
5. Trigger a redeploy so the new signing secrets are active.

---

## 6. Post-Deploy Verification Checklist

1. **Health & DB check:**
   ```bash
   curl https://app.yourdomain.com/api/health?check=db
   ```
   Expect HTTP `200` with `{"status":"ok","service":"hex-api",...,"db":"ok"}`.
2. **Auth & onboarding:** Visit `/signup`, create an account, complete `/onboarding`, and confirm redirect to `/dashboard/projects`.
3. **End-to-end money & email flow:**
   - Create a client + project + milestone.
   - Mark milestone `ready_for_review` → verify client receives review email with `/p/[token]`.
   - Open `/p/[token]`, sign off milestone → verify agency owner receives confirmation email.
   - Create & send a change order → approve it on `/p/[token]`.
   - Generate & issue an invoice → verify client receives invoice email.
   - Connect a Stripe Express test account in **Settings → Billing** → confirm status transitions to `Active — payouts enabled` via `/api/webhooks/stripe-connect`.
   - Pay via Stripe Checkout (test card in test mode) → verify webhook marks invoice `paid`, ledger `DR cash / CR accounts_receivable` is balanced, and client receives payment receipt email.
   - Verify unconfigured/disconnected workspaces **hide** the **Pay with Stripe** button on `/p/[token]`.
4. **Legal, favicon & abuse checks:**
   - Confirm `/terms`, `/privacy`, and `/icon.svg` load cleanly (`200`), and that placeholder `.local` contact emails have been replaced with your real domain email.
   - Confirm exceeding 15 rapid `POST /api/auth/*` requests returns `429 RATE_LIMITED` with `Retry-After`.
5. **Security headers on portal:** Confirm `GET /p/[token]` and `GET /api/public/portal/[token]` emit `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, and `X-Robots-Tag: noindex, nofollow, noarchive`.
