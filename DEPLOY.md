# Deployment Guide (Ubuntu / Debian + PM2 + aaPanel)

Step-by-step guide to deploy and update the app without Docker using Node.js, pnpm, PostgreSQL, PM2, and aaPanel Nginx Reverse Proxy.

---

## 1. Prerequisites

- **OS:** Ubuntu / Debian
- **Node.js:** `>=24.24.0` (in 24.x) or `>=26.15.0` (via `nvm` so other Node versions on the server stay unaffected)
- **pnpm:** `12.18.0`
- **PM2:** Process manager
- **PostgreSQL:** `16+` (e.g., via aaPanel PgSQL or system `postgresql`)
- **Sandbox Provider:** Cloud sandbox key (`E2B_API_KEY` or `DAYTONA_API_KEY`)

### Install Node 26 via nvm (isolated from system Node)

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc

nvm install 26
nvm use --delete-prefix v26.15.0
node -v

npm install -g pnpm@12.18.0 pm2
```

---

## 2. PostgreSQL Database Setup

Create a database and owner user (in aaPanel **Databases -> PgSQL**, or via `psql`). The owner needs `CREATEROLE` so migrations can provision the restricted `rakazo_app` Row-Level Security (RLS) runtime role. Grant `SUPERUSER` only if role creation still fails.

```bash
ss -tlnp | grep -E 'postgres|543'
PSQL=$(command -v psql || echo /www/server/pgsql/bin/psql)
su - postgres -c "$PSQL -c 'ALTER ROLE <db_owner> WITH CREATEROLE;'"
```

---

## 3. Clone Repository & Configure `.env`

```bash
git clone -b main <your-git-repo-url> /www/wwwroot/desk.jeenora.com
cd /www/wwwroot/desk.jeenora.com

export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
nvm use 26
pnpm install
```

Create `/www/wwwroot/desk.jeenora.com/.env` with fresh production secrets and your real domain:

```env
NODE_ENV=production
DATABASE_URL=postgres://rakazo_app:<generate-random-hex>@127.0.0.1:5432/<db_name>
DATABASE_MIGRATION_URL=postgres://<db_owner>:<db_owner_password>@127.0.0.1:5432/<db_name>

# Generate each secret with: openssl rand -hex 32
BETTER_AUTH_SECRET=<openssl-rand-hex-32>
ENCRYPTION_KEY=<openssl-rand-hex-32>
SCREEN_PROXY_SECRET=<openssl-rand-hex-32>

# Public HTTPS domain
JEENORA_HOST=desk.jeenora.com
JEENORA_ALLOWED_HOSTS=desk.jeenora.com
WEB_ORIGIN=https://desk.jeenora.com
BETTER_AUTH_URL=https://desk.jeenora.com
API_URL=https://desk.jeenora.com

# Internal proxy & storage
API_HOST=127.0.0.1
API_PORT=4910
API_PROXY_TARGET=http://127.0.0.1:4910
WEB_PORT=4911
TRUSTED_PROXIES=127.0.0.1
DATA_DIR=/www/wwwroot/desk.jeenora.com/data

# Runtime
AGENT_RUNTIME=pi
WAKEUP_DRIVER=graphile
SECRET_STORE=encrypted
SIGNUPS_ENABLED=true
# Keep public signup closed until launch. Comma-separated emails that may register.
SIGNUP_ALLOWLIST=admin@example.com

# First-account and verification mail
EMAIL_PROVIDER=smtp
EMAIL_FROM=Jeenora Desk <noreply@example.com>
# SMTP_URL=smtps://user:password@smtp.example.com:465

# Hosted models: save keys in /admin/credentials after first boot, or set a provider key here
# OPENAI_API_KEY=<your-openai-key>

# Cloud sandbox
SANDBOX_PROVIDER=e2b
E2B_API_KEY=<your-e2b-api-key>
SANDBOX_IDLE_MS=300000

# Billing (Razorpay). Webhook URL: https://desk.jeenora.com/api/v1/billing/webhook
# In the Razorpay Dashboard, set Payment Capture to Automatic. Manual capture
# leaves payments in authorized, and Jeenora Desk only credits captured payments.
# Enable these webhook events:
#   payment.captured, payment.failed, order.paid
#   payment_link.paid, qr_code.credited
#   subscription.authenticated, subscription.activated, subscription.charged
#   subscription.completed, subscription.updated, subscription.pending
#   subscription.halted, subscription.cancelled, subscription.paused
#   subscription.resumed
#   refund.created, refund.processed, refund.failed, refund.speed_changed
BILLING_PROVIDER=razorpay
RAZORPAY_KEY_ID=<your-razorpay-key-id>
RAZORPAY_KEY_SECRET=<your-razorpay-key-secret>
RAZORPAY_WEBHOOK_SECRET=<your-razorpay-webhook-secret>

# Admin users (comma-separated, requires verified email)
JEENORA_ADMIN_EMAILS=admin@example.com

# Optional Google Play review account. Set both, or neither. Restart desk-api after changing them.
# REVIEWER_EMAIL=reviewer@example.test
# REVIEWER_OTP=000000
```

> Never commit `.env` to Git. Keep `EMAIL_PROVIDER` / `EMAIL_FROM` configured before opening public signups if email verification is required.

---

## 4. Initial Build & Database Migration

Build only the server and web packages (`api`, `worker`, `web`):

```bash
cd /www/wwwroot/desk.jeenora.com
pnpm db:generate
pnpm --filter @rakazo/api build
pnpm --filter @rakazo/worker build
pnpm --filter @rakazo/web build
pnpm --filter @rakazo/api db:deploy
```

---

## 5. Start Services with PM2

Create `ecosystem.config.cjs` inside `/www/wwwroot/desk.jeenora.com` (untracked on server) using the exact Node 26 binary so existing system Node apps remain unaffected:

```js
const NODE26 = process.env.NODE26_BIN || `${process.env.HOME}/.nvm/versions/node/v26.15.0/bin/node`;

module.exports = {
  apps: [
    {
      name: "desk-api",
      cwd: "/www/wwwroot/desk.jeenora.com/apps/api",
      script: "dist/index.js",
      interpreter: NODE26,
      node_args: "--enable-source-maps",
    },
    {
      name: "desk-worker",
      cwd: "/www/wwwroot/desk.jeenora.com/apps/worker",
      script: "dist/index.js",
      interpreter: NODE26,
      node_args: "--enable-source-maps",
    },
    {
      name: "desk-web",
      cwd: "/www/wwwroot/desk.jeenora.com/apps/web",
      script: "node_modules/vite/bin/vite.js",
      args: "preview --host 127.0.0.1 --port 4911",
      interpreter: NODE26,
    },
  ],
};
```

Start and verify:

```bash
pm2 start /www/wwwroot/desk.jeenora.com/ecosystem.config.cjs
pm2 save

curl http://127.0.0.1:4910/health
curl http://127.0.0.1:4910/internal/health
curl -I http://127.0.0.1:4911
pm2 list
```

Hosted launch checks, after TLS is on:

- Public health: `POST https://desk.jeenora.com/rpc/health` with body `{"json":{}}` returns `"ok":true`. `/health` on the public origin is the web app, not the API. On the server, `curl http://127.0.0.1:4910/health` returns `{"ok":true}`.
- Sign-in page title is Jeenora Desk
- `/admin` opens for `JEENORA_ADMIN_EMAILS`
- Deployment settings stay on hosted billing (`saasMode` defaults to `hosted_only`)
- Set the default model and token rates in admin before opening paid signup
- Review plan prices and token allowances in admin. Defaults are not changed by this guide.
- Razorpay payment capture is Automatic
- Razorpay webhook is `https://desk.jeenora.com/api/v1/billing/webhook`, with the events listed above
- `GET https://desk.jeenora.com/api/public/plans` lists the active hosted plans
- First bot reply and computer wake succeed on the hosted models and E2B key

## Pre-launch checklist

- [ ] TLS is on and `POST /rpc/health` succeeds on the public origin
- [ ] Sign-in, first-account mail, and `/admin` work for the operator emails
- [ ] Hosted billing is on, and admin plan prices and allowances have been reviewed
- [ ] Razorpay live keys, webhook secret, Automatic capture, and the webhook events above are set
- [ ] A Razorpay test-mode plan checkout, top-up, and refund have been run on this account
- [ ] Default hosted model and token rates are saved in admin
- [ ] Public signup stays closed (`SIGNUP_ALLOWLIST`) until the checks above pass
- [ ] First bot reply and computer wake succeed

---

## 6. aaPanel Reverse Proxy & SSL

Point Nginx to **`http://127.0.0.1:4911`** (`vite preview` handles `/api`, `/rpc`, `/novnc/session/*` proxying and security headers). Do **not** serve `apps/web/dist` directly as static files. The public process is `vite preview` on port 4911.

1. Point your domain's `A` record to the server IP (if using Cloudflare proxy, set SSL/TLS to **Full (strict)**).
2. In **aaPanel -> Website -> Add Site**: add `desk.jeenora.com` as **Pure Static**.
3. Open **Site Settings -> SSL -> Let's Encrypt** and enable **Force HTTPS**.
4. Open **Site Settings -> Reverse Proxy -> Add Reverse Proxy**:
   - Target URL: `http://127.0.0.1:4911`
   - Sent Domain: `$host`
5. Edit the Reverse Proxy Nginx config `location ^~ /` block to support WebSockets and SSE streaming:

```nginx
location ^~ /
{
    proxy_pass http://127.0.0.1:4911;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_buffering off;
    proxy_read_timeout 86400s;
}
```

---

## 7. Manual Update & Rebuild Procedure

### Local Machine (Push Changes)

```powershell
git add .
git commit -m "describe your changes"
git push
```

### Server (Pull, Rebuild & Restart)

```bash
cd /www/wwwroot/desk.jeenora.com
export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
nvm use 26

git pull origin main
pnpm install
pnpm db:generate
pnpm --filter @rakazo/api build
pnpm --filter @rakazo/worker build
pnpm --filter @rakazo/web build
pnpm --filter @rakazo/api db:deploy

pm2 restart desk-api desk-worker desk-web
curl http://127.0.0.1:4910/internal/health
pm2 list
```

### Fast Update Shortcuts

- **Web UI only (`apps/web`):**

  ```bash
  git pull origin main && pnpm --filter @rakazo/web build && pm2 restart desk-web
  ```
- **Environment `.env` changes only:**

  ```bash
  pm2 restart desk-api desk-worker desk-web
  ```

---

## 8. Syncing New Features from Upstream

On your local machine:

```powershell
git fetch upstream
git log main..upstream/main --oneline

# Pick a specific feature commit onto main:
git cherry-pick <commit-hash>
git push
```
