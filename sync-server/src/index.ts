import {
  randomToken,
  sha256Hex,
  signJwt,
  timingSafeEqual,
  verifyHmacSha256Hex,
  verifyJwt,
} from './crypto';

export interface Env {
  DB: D1Database;
  PUBLIC_URL: string;
  TRIAL_DAYS?: string;
  MONTHLY_DAYS?: string;
  // Wrangler secrets (set via `npx wrangler secret put <NAME>`)
  JWT_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  KOFI_VERIFICATION_TOKEN?: string;
  BMAC_WEBHOOK_SECRET?: string;
  ADMIN_SECRET?: string;
}

interface UserRow {
  id: string;
  email: string;
  kofi_email: string | null;
  name: string | null;
  avatar_url: string | null;
  provider: string;
  provider_id: string;
  is_supporter: number;
  trial_started_at: number | null;
  supporter_until: number | null;
  sync_cursor: number;
  created_at: number;
  updated_at: number;
}

interface ClientChange {
  entityType: string;
  entityId: string;
  operation: string;
  payload: unknown;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ACCESS_TOKEN_TTL_SEC = 60 * 60; // 1 hour
const REFRESH_TOKEN_TTL_MS = 30 * DAY_MS; // 30 days

// ─── Response Helpers ────────────────────────────────────────────────────────

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Admin-Secret',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    },
  });
}

function htmlRedirectToApp(deepLink: string): Response {
  const escaped = deepLink.replace(/"/g, '&quot;');
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Audic Sign-In Complete</title>
  <meta http-equiv="refresh" content="0;url=${escaped}" />
  <style>
    body { font-family: system-ui, sans-serif; background: #0d1117; color: #f5f5f0; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .card { text-align: center; padding: 2rem; border-radius: 12px; background: #161b22; border: 1px solid #2d333b; max-width: 420px; }
    a { display: inline-block; margin-top: 1rem; padding: 0.7rem 1.4rem; border-radius: 8px; background: #2dd4bf; color: #0d1117; font-weight: 600; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Signed in to Audic</h2>
    <p>Returning to Audic Desktop Music Player...</p>
    <a href="${escaped}">Open Audic</a>
  </div>
  <script>window.location.href = ${JSON.stringify(deepLink)};</script>
</body>
</html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

// ─── Supporter / Trial Logic ─────────────────────────────────────────────────

function isSupporterActive(user: UserRow, now = Date.now()): boolean {
  if (!user.is_supporter) return false;
  if (user.supporter_until === null) return true; // perpetual supporter
  return user.supporter_until > now;
}

function formatUserProfile(user: UserRow) {
  const active = isSupporterActive(user);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatar_url,
    isSupporter: active,
    supporterUntil: user.supporter_until ? new Date(user.supporter_until).toISOString() : null,
    trialStartedAt: user.trial_started_at,
  };
}

async function issueAccessToken(user: UserRow, env: Env): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const active = isSupporterActive(user);
  return signJwt(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatar_url,
      is_supporter: active,
      supporter_until: user.supporter_until,
      iat: nowSec,
      exp: nowSec + ACCESS_TOKEN_TTL_SEC,
    },
    env.JWT_SECRET,
  );
}

async function createRefreshToken(userId: string, env: Env): Promise<string> {
  const raw = randomToken(40);
  const hash = await sha256Hex(raw);
  const now = Date.now();
  await env.DB.prepare(
    'INSERT INTO refresh_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  )
    .bind(hash, userId, now + REFRESH_TOKEN_TTL_MS, now)
    .run();
  return raw;
}

async function getAuthenticatedUser(req: Request, env: Env): Promise<UserRow | null> {
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const payload = await verifyJwt(token, env.JWT_SECRET);
  if (!payload?.sub) return null;

  return env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(payload.sub)
    .first<UserRow>();
}

// ─── User Upsert & Pending Payment Claim ─────────────────────────────────────

async function upsertOAuthUser(
  env: Env,
  provider: 'google' | 'github',
  providerId: string,
  email: string,
  name: string | null,
  avatarUrl: string | null,
): Promise<UserRow> {
  const normalizedEmail = email.trim().toLowerCase();
  const now = Date.now();
  const trialDays = Math.max(0, Number(env.TRIAL_DAYS ?? '7') || 7);

  let user = await env.DB.prepare('SELECT * FROM users WHERE email = ?')
    .bind(normalizedEmail)
    .first<UserRow>();

  if (!user) {
    const id = crypto.randomUUID();
    const trialUntil = trialDays > 0 ? now + trialDays * DAY_MS : null;
    await env.DB.prepare(
      `INSERT INTO users
       (id, email, name, avatar_url, provider, provider_id, is_supporter, trial_started_at, supporter_until, sync_cursor, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    )
      .bind(
        id,
        normalizedEmail,
        name,
        avatarUrl,
        provider,
        providerId,
        trialDays > 0 ? 1 : 0,
        trialDays > 0 ? now : null,
        trialUntil,
        now,
        now,
      )
      .run();

    user = (await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>())!;
  } else {
    await env.DB.prepare(
      'UPDATE users SET name = COALESCE(?, name), avatar_url = COALESCE(?, avatar_url), updated_at = ? WHERE id = ?',
    )
      .bind(name, avatarUrl, now, user.id)
      .run();
    user = (await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first<UserRow>())!;
  }

  // Automatically claim any pending Ko-fi / Buy Me a Coffee payments matching this email
  return claimPendingPaymentsForEmail(env, user, normalizedEmail);
}

async function extendSupporterDays(env: Env, userId: string, days: number): Promise<UserRow> {
  const now = Date.now();
  const user = (await env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(userId)
    .first<UserRow>())!;

  // If currently on trial, start monthly period from now (or extend active paid period)
  const base =
    user.trial_started_at === null && user.supporter_until && user.supporter_until > now
      ? user.supporter_until
      : now;
  const newUntil = base + days * DAY_MS;

  await env.DB.prepare(
    'UPDATE users SET is_supporter = 1, trial_started_at = NULL, supporter_until = ?, updated_at = ? WHERE id = ?',
  )
    .bind(newUntil, now, userId)
    .run();

  return (await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>())!;
}

async function claimPendingPaymentsForEmail(
  env: Env,
  user: UserRow,
  email: string,
): Promise<UserRow> {
  const normalized = email.trim().toLowerCase();
  const pending = await env.DB.prepare(
    'SELECT id, days FROM pending_payments WHERE email = ? AND claimed_by IS NULL',
  )
    .bind(normalized)
    .all<{ id: string; days: number }>();

  let current = user;
  for (const p of pending.results) {
    current = await extendSupporterDays(env, current.id, p.days);
    await env.DB.prepare('UPDATE pending_payments SET claimed_by = ? WHERE id = ?')
      .bind(current.id, p.id)
      .run();
  }
  return current;
}

async function recordPaymentByEmail(
  env: Env,
  email: string,
  source: 'kofi' | 'bmac',
  days: number,
  amount?: string,
): Promise<{ applied: boolean }> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return { applied: false };

  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ? OR kofi_email = ?')
    .bind(normalized, normalized)
    .first<UserRow>();

  if (user) {
    await extendSupporterDays(env, user.id, days);
    return { applied: true };
  }

  // Save so user can claim it automatically on signup or via /auth/link-kofi
  await env.DB.prepare(
    'INSERT INTO pending_payments (id, email, source, days, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(crypto.randomUUID(), normalized, source, days, amount ?? null, Date.now())
    .run();

  return { applied: false };
}

// ─── OAuth Handlers ──────────────────────────────────────────────────────────

function handleGoogleStart(env: Env): Response {
  if (!env.GOOGLE_CLIENT_ID) {
    return json({ error: 'GOOGLE_CLIENT_ID is not configured' }, 500);
  }
  const redirectUri = `${env.PUBLIC_URL.replace(/\/$/, '')}/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
  });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, 302);
}

async function handleGoogleCallback(url: URL, env: Env): Promise<Response> {
  const code = url.searchParams.get('code');
  if (!code || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return json({ error: 'Missing OAuth code or Google credentials' }, 400);
  }

  const redirectUri = `${env.PUBLIC_URL.replace(/\/$/, '')}/auth/google/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    return json({ error: 'Google token exchange failed' }, 400);
  }
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return json({ error: 'No Google access_token' }, 400);

  const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profile = (await profileRes.json()) as {
    sub?: string;
    email?: string;
    name?: string;
    picture?: string;
  };
  if (!profile.sub || !profile.email) {
    return json({ error: 'Failed to read Google profile email' }, 400);
  }

  const user = await upsertOAuthUser(
    env,
    'google',
    profile.sub,
    profile.email,
    profile.name ?? null,
    profile.picture ?? null,
  );
  const accessToken = await issueAccessToken(user, env);
  const refreshToken = await createRefreshToken(user.id, env);

  const deepLink = `audion://auth/callback?access_token=${encodeURIComponent(accessToken)}&refresh_token=${encodeURIComponent(refreshToken)}`;
  return htmlRedirectToApp(deepLink);
}

function handleGitHubStart(env: Env): Response {
  if (!env.GITHUB_CLIENT_ID) {
    return json({ error: 'GITHUB_CLIENT_ID is not configured' }, 500);
  }
  const redirectUri = `${env.PUBLIC_URL.replace(/\/$/, '')}/auth/github/callback`;
  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: 'read:user user:email',
  });
  return Response.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`, 302);
}

async function handleGitHubCallback(url: URL, env: Env): Promise<Response> {
  const code = url.searchParams.get('code');
  if (!code || !env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return json({ error: 'Missing OAuth code or GitHub credentials' }, 400);
  }

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
    }),
  });
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return json({ error: 'GitHub token exchange failed' }, 400);

  const ghHeaders = {
    Authorization: `Bearer ${tokenData.access_token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Audic-Sync-Server',
  };
  const profile = (await (await fetch('https://api.github.com/user', { headers: ghHeaders })).json()) as {
    id?: number;
    login?: string;
    name?: string;
    email?: string | null;
    avatar_url?: string;
  };

  let email = profile.email ?? null;
  if (!email) {
    const emails = (await (
      await fetch('https://api.github.com/user/emails', { headers: ghHeaders })
    ).json()) as Array<{ email: string; primary: boolean; verified: boolean }>;
    email = emails.find((e) => e.primary && e.verified)?.email ?? emails[0]?.email ?? null;
  }
  if (!profile.id || !email) {
    return json({ error: 'Failed to read GitHub profile email' }, 400);
  }

  const user = await upsertOAuthUser(
    env,
    'github',
    String(profile.id),
    email,
    profile.name ?? profile.login ?? null,
    profile.avatar_url ?? null,
  );
  const accessToken = await issueAccessToken(user, env);
  const refreshToken = await createRefreshToken(user.id, env);

  const deepLink = `audion://auth/callback?access_token=${encodeURIComponent(accessToken)}&refresh_token=${encodeURIComponent(refreshToken)}`;
  return htmlRedirectToApp(deepLink);
}

// ─── Main Worker Router ──────────────────────────────────────────────────────

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Admin-Secret',
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        },
      });
    }

    const url = new URL(req.url);
    const path = url.pathname;

    // Health check
    if (req.method === 'GET' && path === '/') {
      return json({ ok: true, service: 'audic-sync-server', publisher: 'PlayPixelPro' });
    }

    // OAuth routes
    if (req.method === 'GET' && path === '/auth/google') return handleGoogleStart(env);
    if (req.method === 'GET' && path === '/auth/google/callback') return handleGoogleCallback(url, env);
    if (req.method === 'GET' && path === '/auth/github') return handleGitHubStart(env);
    if (req.method === 'GET' && path === '/auth/github/callback') return handleGitHubCallback(url, env);

    // GET /auth/me
    if (req.method === 'GET' && (path === '/auth/me' || path === '/api/auth/me')) {
      const user = await getAuthenticatedUser(req, env);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      return json({ user: formatUserProfile(user) });
    }

    // POST /auth/refresh (reads refresh token from Authorization: Bearer <refresh_token>)
    if (req.method === 'POST' && (path === '/auth/refresh' || path === '/api/auth/refresh')) {
      const authHeader = req.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) return json({ error: 'Missing refresh token' }, 401);
      const rawToken = authHeader.slice(7).trim();
      const hash = await sha256Hex(rawToken);

      const row = await env.DB.prepare(
        'SELECT user_id, expires_at FROM refresh_tokens WHERE token_hash = ?',
      )
        .bind(hash)
        .first<{ user_id: string; expires_at: number }>();

      if (!row || row.expires_at < Date.now()) {
        return json({ error: 'Invalid or expired refresh token' }, 401);
      }

      const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
        .bind(row.user_id)
        .first<UserRow>();
      if (!user) return json({ error: 'User not found' }, 401);

      const token = await issueAccessToken(user, env);
      return json({ token, access_token: token });
    }

    // POST /auth/logout
    if (req.method === 'POST' && path === '/auth/logout') {
      const user = await getAuthenticatedUser(req, env);
      if (user) {
        await env.DB.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').bind(user.id).run();
      }
      return json({ ok: true });
    }

    // POST /auth/link-kofi (claims payments made under a different email on Ko-fi or Buy Me a Coffee)
    if (req.method === 'POST' && path === '/auth/link-kofi') {
      const user = await getAuthenticatedUser(req, env);
      if (!user) return json({ error: 'Unauthorized' }, 401);

      const body = (await req.json().catch(() => ({}))) as { kofi_email?: string };
      const kofiEmail = body.kofi_email?.trim().toLowerCase();
      if (!kofiEmail) return json({ error: 'kofi_email is required' }, 400);

      await env.DB.prepare('UPDATE users SET kofi_email = ?, updated_at = ? WHERE id = ?')
        .bind(kofiEmail, Date.now(), user.id)
        .run();

      const updated = await claimPendingPaymentsForEmail(env, user, kofiEmail);
      const accessToken = await issueAccessToken(updated, env);
      return json({
        access_token: accessToken,
        is_supporter: isSupporterActive(updated),
        supporter_until: updated.supporter_until
          ? new Date(updated.supporter_until).toISOString()
          : null,
      });
    }

    // GET /sync/full
    if (req.method === 'GET' && path === '/sync/full') {
      const user = await getAuthenticatedUser(req, env);
      if (!user) return json({ error: 'Unauthorized' }, 401);

      const rows = await env.DB.prepare(
        'SELECT entity_type, entity_id, payload FROM sync_entities WHERE user_id = ? AND deleted = 0',
      )
        .bind(user.id)
        .all<{ entity_type: string; entity_id: string; payload: string }>();

      const playlists: unknown[] = [];
      const likedTracks: unknown[] = [];
      const libraryTracks: unknown[] = [];
      let settings: unknown = null;

      for (const r of rows.results) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(r.payload);
        } catch {
          continue;
        }
        if (r.entity_type === 'playlist') playlists.push(parsed);
        else if (r.entity_type === 'liked_track') likedTracks.push(parsed);
        else if (r.entity_type === 'library_track') libraryTracks.push(parsed);
        else if (r.entity_type === 'settings') settings = parsed;
      }

      const active = isSupporterActive(user);
      return json({
        cursor: user.sync_cursor,
        playlists,
        likedTracks,
        libraryTracks,
        settings,
        usage: {
          playlists: playlists.length,
          likedTracks: likedTracks.length,
          libraryTracks: libraryTracks.length,
        },
        limits: {
          active,
          isTrial: user.trial_started_at !== null && active,
          supporterUntil: user.supporter_until,
        },
      });
    }

    // POST /sync/push (enforces active 7-day trial or monthly subscription)
    if (req.method === 'POST' && path === '/sync/push') {
      const user = await getAuthenticatedUser(req, env);
      if (!user) return json({ error: 'Unauthorized' }, 401);

      if (!isSupporterActive(user)) {
        return json(
          {
            error:
              'Your free trial has expired. Support PlayPixelPro on Ko-fi or Buy Me a Coffee to continue monthly cloud sync.',
          },
          403,
        );
      }

      const body = (await req.json().catch(() => null)) as {
        cursor?: number;
        deviceId?: string;
        changes?: ClientChange[];
      } | null;

      if (!body || !Array.isArray(body.changes)) {
        return json({ error: 'Invalid sync payload' }, 400);
      }

      const clientCursor = Number(body.cursor ?? 0);
      const deviceId = String(body.deviceId ?? 'unknown');
      const now = Date.now();

      // Pull changes made by other devices since clientCursor
      const serverLog = await env.DB.prepare(
        `SELECT entity_type, entity_id, operation, payload
         FROM sync_log
         WHERE user_id = ? AND cursor > ? AND device_id != ?
         ORDER BY cursor ASC`,
      )
        .bind(user.id, clientCursor, deviceId)
        .all<{ entity_type: string; entity_id: string; operation: string; payload: string }>();

      const serverChanges = serverLog.results.map((r) => ({
        entityType: r.entity_type,
        entityId: r.entity_id,
        operation: r.operation,
        payload: JSON.parse(r.payload),
      }));

      let newCursor = user.sync_cursor;
      if (body.changes.length > 0) {
        newCursor += 1;
        const statements: D1PreparedStatement[] = [];

        for (const ch of body.changes) {
          const payloadStr = JSON.stringify(ch.payload ?? {});
          const isDelete = ch.operation === 'delete' ? 1 : 0;

          statements.push(
            env.DB.prepare(
              `INSERT INTO sync_entities (user_id, entity_type, entity_id, payload, deleted, updated_cursor, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(user_id, entity_type, entity_id)
               DO UPDATE SET payload = excluded.payload, deleted = excluded.deleted, updated_cursor = excluded.updated_cursor, updated_at = excluded.updated_at`,
            ).bind(user.id, ch.entityType, ch.entityId, payloadStr, isDelete, newCursor, now),
          );

          statements.push(
            env.DB.prepare(
              `INSERT INTO sync_log (user_id, cursor, device_id, entity_type, entity_id, operation, payload, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            ).bind(user.id, newCursor, deviceId, ch.entityType, ch.entityId, ch.operation, payloadStr, now),
          );
        }

        statements.push(
          env.DB.prepare('UPDATE users SET sync_cursor = ?, updated_at = ? WHERE id = ?').bind(
            newCursor,
            now,
            user.id,
          ),
        );

        await env.DB.batch(statements);
      }

      return json({
        newCursor,
        serverChanges,
        conflicts: [],
        errors: [],
      });
    }

    // DELETE /sync/account
    if (req.method === 'DELETE' && path === '/sync/account') {
      const user = await getAuthenticatedUser(req, env);
      if (!user) return json({ error: 'Unauthorized' }, 401);

      await env.DB.batch([
        env.DB.prepare('DELETE FROM sync_entities WHERE user_id = ?').bind(user.id),
        env.DB.prepare('DELETE FROM sync_log WHERE user_id = ?').bind(user.id),
        env.DB.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').bind(user.id),
        env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
      ]);
      return json({ ok: true });
    }

    // ─── Ko-fi Webhook (https://ko-fi.com/manage/webhooks) ───────────────────
    if (req.method === 'POST' && path === '/webhooks/kofi') {
      if (!env.KOFI_VERIFICATION_TOKEN) {
        return json({ error: 'KOFI_VERIFICATION_TOKEN not configured' }, 500);
      }
      const form = await req.formData();
      const rawData = form.get('data');
      if (typeof rawData !== 'string') return json({ error: 'Missing data field' }, 400);

      const payload = JSON.parse(rawData) as {
        verification_token?: string;
        email?: string;
        type?: string;
        amount?: string;
      };

      if (
        !payload.verification_token ||
        !timingSafeEqual(payload.verification_token, env.KOFI_VERIFICATION_TOKEN)
      ) {
        return json({ error: 'Invalid verification token' }, 403);
      }

      const monthlyDays = Math.max(1, Number(env.MONTHLY_DAYS ?? '31') || 31);
      if (payload.email) {
        await recordPaymentByEmail(env, payload.email, 'kofi', monthlyDays, payload.amount);
      }
      return json({ ok: true });
    }

    // ─── Buy Me a Coffee Webhook (https://developers.buymeacoffee.com) ────────
    if (req.method === 'POST' && path === '/webhooks/bmac') {
      if (!env.BMAC_WEBHOOK_SECRET) {
        return json({ error: 'BMAC_WEBHOOK_SECRET not configured' }, 500);
      }
      const rawBody = await req.text();
      const sigHeader = req.headers.get('x-signature-sha256') || '';
      const valid = await verifyHmacSha256Hex(rawBody, sigHeader, env.BMAC_WEBHOOK_SECRET);
      if (!valid) return json({ error: 'Invalid webhook signature' }, 403);

      const payload = JSON.parse(rawBody) as {
        type?: string;
        data?: { supporter_email?: string; amount?: number | string };
      };

      const email = payload.data?.supporter_email;
      const monthlyDays = Math.max(1, Number(env.MONTHLY_DAYS ?? '31') || 31);
      if (
        email &&
        (payload.type === 'membership.started' ||
          payload.type === 'membership.updated' ||
          payload.type === 'donation.created')
      ) {
        await recordPaymentByEmail(
          env,
          email,
          'bmac',
          monthlyDays,
          payload.data?.amount ? String(payload.data.amount) : undefined,
        );
      }
      return json({ ok: true });
    }

    // ─── Admin manual grant/extend endpoint ──────────────────────────────────
    if (req.method === 'POST' && path === '/admin/grant') {
      const secret = req.headers.get('X-Admin-Secret') || '';
      if (!env.ADMIN_SECRET || !timingSafeEqual(secret, env.ADMIN_SECRET)) {
        return json({ error: 'Forbidden' }, 403);
      }
      const body = (await req.json().catch(() => ({}))) as { email?: string; days?: number };
      if (!body.email) return json({ error: 'email is required' }, 400);
      const days = Math.max(1, Number(body.days ?? env.MONTHLY_DAYS ?? '31') || 31);
      const res = await recordPaymentByEmail(env, body.email, 'kofi', days, 'manual');
      return json({ ok: true, ...res, days });
    }

    return json({ error: 'Not Found' }, 404);
  },
};
