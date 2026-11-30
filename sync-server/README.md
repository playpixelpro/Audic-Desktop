# Audic Sync Server (Cloudflare Workers + D1)

Metadata-only cloud sync backend for **Audic Desktop Music Player** (PlayPixelPro), running on **Cloudflare Workers + D1 Free Tier** ($0/month, no credit card required).

## Features
- **Metadata-only sync** (`playlists`, `likedTracks`, `libraryTracks`, `settings`) — no audio files uploaded
- **Google & GitHub OAuth** login with `audion://auth/callback` deep-link redirect
- **Automatic 7-Day Free Trial** on signup (`TRIAL_DAYS = "7"`)
- **Automatic Monthly Access** (`+31 days` per payment/renewal) via:
  - **Ko-fi Webhook** (`POST /webhooks/kofi`)
  - **Buy Me a Coffee Webhook** (`POST /webhooks/bmac`)
  - **Email-mismatch self-service claiming** (`POST /auth/link-kofi`)
  - **Manual admin grant** (`POST /admin/grant`)

---

## Quick Deployment Guide (Free Tier)

### 1. Install & Log in to Cloudflare
```powershell
cd F:\PROGRAMMING\Audic-Desktop\sync-server
npm install
npx wrangler login
```

### 2. Create the D1 Database & Apply Schema
```powershell
npx wrangler d1 create audic-sync-db
```
Copy the `database_id` from the output into `wrangler.toml`, then initialize the tables:
```powershell
npm run db:init:remote
```

### 3. Set Secrets
```powershell
# Generate any long random string for JWT_SECRET and ADMIN_SECRET
npx wrangler secret put JWT_SECRET
npx wrangler secret put ADMIN_SECRET

# OAuth (create free OAuth apps in Google Cloud Console & GitHub Developer Settings)
# Callback URLs:
#   https://audic-sync-server.<your-subdomain>.workers.dev/auth/google/callback
#   https://audic-sync-server.<your-subdomain>.workers.dev/auth/github/callback
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET

# Payment Webhooks
npx wrangler secret put KOFI_VERIFICATION_TOKEN
npx wrangler secret put BMAC_WEBHOOK_SECRET
```

### 4. Deploy
Update `PUBLIC_URL` in `wrangler.toml` to your Worker URL, then deploy:
```powershell
npm run deploy
```

### 5. Connect Audic Desktop to Your Server
Update `DEFAULT_SERVER_URL` in `src-tauri/src/sync/mod.rs` (line 24) to your deployed Worker URL:
```rust
const DEFAULT_SERVER_URL: &str = "https://audic-sync-server.<your-subdomain>.workers.dev";
```

### 6. Configure Webhooks
- **Ko-fi** (`https://ko-fi.com/manage/webhooks`):
  - Webhook URL: `https://audic-sync-server.<your-subdomain>.workers.dev/webhooks/kofi`
  - Copy the Verification Token and set it via `npx wrangler secret put KOFI_VERIFICATION_TOKEN`.
- **Buy Me a Coffee** (`https://studio.buymeacoffee.com/webhooks`):
  - Webhook URL: `https://audic-sync-server.<your-subdomain>.workers.dev/webhooks/bmac`
  - Subscribe to `membership.started`, `membership.updated`, `donation.created`.
  - Copy the Webhook Secret and set it via `npx wrangler secret put BMAC_WEBHOOK_SECRET`.
