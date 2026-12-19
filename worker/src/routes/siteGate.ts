import { Hono, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { Env, Variables } from '../types';
import {
  generateSaltHex,
  hashPasswordPbkdf2,
  sha256Hex,
  signSiteAccessToken,
  timingSafeEqualHex,
  verifySiteAccessToken,
} from '../crypto';
import { requireAuthUser } from '../middleware';

const SITE_GATE_KEY = 'access_gate';

interface StoredGateValue {
  enabled: boolean;
  passwordHash: string;
  passwordSalt: string;
  version: number;
}

export function isAdminUser(env: Env, username: string | null | undefined): boolean {
  if (!username) return false;
  const admins = (env.ADMIN_USERS || 'k_chunithm')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(username.trim().toLowerCase());
}

async function getStoredGateRow(
  db: D1Database
): Promise<{ parsed: StoredGateValue; updatedAt: string } | null> {
  const row = await db
    .prepare('SELECT value, updated_at FROM site_settings WHERE key = ?')
    .bind(SITE_GATE_KEY)
    .first<{ value: string; updated_at: string }>();
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as StoredGateValue;
    return { parsed, updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export async function getEffectiveSiteGate(env: Env): Promise<{
  enabled: boolean;
  source: 'db' | 'env' | 'none';
  version: number;
  versionKey: string | null;
  updatedAt: string | null;
  verifyPassword: ((candidate: string) => Promise<boolean>) | null;
}> {
  const stored = await getStoredGateRow(env.DB);
  if (stored) {
    const { parsed, updatedAt } = stored;
    if (parsed.enabled && parsed.passwordHash && parsed.passwordSalt) {
      const ver = parsed.version || 1;
      return {
        enabled: true,
        source: 'db',
        version: ver,
        versionKey: `db:${ver}:${parsed.passwordHash.slice(0, 12)}`,
        updatedAt,
        verifyPassword: async (candidate: string) => {
          const candHash = await hashPasswordPbkdf2(candidate, parsed.passwordSalt);
          return timingSafeEqualHex(candHash, parsed.passwordHash);
        },
      };
    }
    return {
      enabled: false,
      source: 'db',
      version: parsed.version || 0,
      versionKey: null,
      updatedAt,
      verifyPassword: null,
    };
  }

  const envPw = (env.SITE_ACCESS_PASSWORD || '').trim();
  if (envPw.length > 0) {
    const envHash = await sha256Hex(envPw);
    return {
      enabled: true,
      source: 'env',
      version: 0,
      versionKey: `env:${envHash.slice(0, 12)}`,
      updatedAt: null,
      verifyPassword: async (candidate: string) => {
        const candHash = await sha256Hex(candidate);
        return timingSafeEqualHex(candHash, envHash);
      },
    };
  }

  return {
    enabled: false,
    source: 'none',
    version: 0,
    versionKey: null,
    updatedAt: null,
    verifyPassword: null,
  };
}

function isGateExemptRequest(method: string, path: string): boolean {
  if (method === 'OPTIONS') return true;
  if (path === '/api/health') return true;
  if (path === '/api/v1/site-gate/status' || path === '/api/v1/site-gate/unlock') return true;
  if (path === '/api/v1/imports/staging' && method === 'POST') return true;
  if (path === '/api/v1/imports/skip-hints' && method === 'POST') return true;
  if (path.startsWith('/api/v1/jacket/')) return true;
  return false;
}

export const siteGateMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: Variables;
}> = async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (isGateExemptRequest(c.req.method, path)) {
    return next();
  }

  const gate = await getEffectiveSiteGate(c.env);
  if (!gate.enabled || !gate.versionKey) {
    return next();
  }

  // 管理者本人がログイン中の場合はロックアウト防止のため常に許可
  if (isAdminUser(c.env, c.get('authUser'))) {
    return next();
  }

  const sat = (c.req.header('X-Site-Access-Token') || '').trim();
  const valid = await verifySiteAccessToken(sat, gate.versionKey, c.env.JWT_SECRET);
  if (valid) {
    return next();
  }

  return c.json(
    {
      error: 'このサイトは限定公開中です。アクセスパスワードを入力してください。',
      code: 'SITE_ACCESS_REQUIRED',
    },
    401
  );
};

export const siteGateRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

siteGateRoutes.get('/status', async (c) => {
  const gate = await getEffectiveSiteGate(c.env);
  if (!gate.enabled || !gate.versionKey) {
    return c.json({ required: false, unlocked: true });
  }

  const sat = (c.req.header('X-Site-Access-Token') || '').trim();
  const tokenValid = await verifySiteAccessToken(sat, gate.versionKey, c.env.JWT_SECRET);
  if (tokenValid) {
    return c.json({ required: true, unlocked: true });
  }

  if (isAdminUser(c.env, c.get('authUser')) && c.env.JWT_SECRET) {
    const adminSat = await signSiteAccessToken(gate.versionKey, c.env.JWT_SECRET);
    return c.json({ required: true, unlocked: true, siteAccessToken: adminSat });
  }

  return c.json({ required: true, unlocked: false });
});

const UnlockSchema = z.object({
  password: z.string().min(1, 'アクセスパスワードを入力してください').max(128),
});

siteGateRoutes.post('/unlock', async (c) => {
  if (!c.env.JWT_SECRET) {
    return c.json({ error: 'サーバー設定エラー: JWT_SECRET が設定されていません' }, 500);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = UnlockSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'パスワードを入力してください' }, 400);
  }

  const gate = await getEffectiveSiteGate(c.env);
  if (!gate.enabled || !gate.versionKey || !gate.verifyPassword) {
    return c.json({ unlocked: true, siteAccessToken: null });
  }

  const matched = await gate.verifyPassword(parsed.data.password);
  if (!matched) {
    return c.json({ error: 'アクセスパスワードが正しくありません' }, 401);
  }

  const siteAccessToken = await signSiteAccessToken(gate.versionKey, c.env.JWT_SECRET);
  return c.json({
    unlocked: true,
    siteAccessToken,
  });
});

siteGateRoutes.get('/admin', async (c) => {
  const authUser = requireAuthUser(c);
  if (!authUser || !isAdminUser(c.env, authUser)) {
    return c.json({ error: '管理者権限が必要です' }, 403);
  }

  const gate = await getEffectiveSiteGate(c.env);
  const stored = await getStoredGateRow(c.env.DB);
  return c.json({
    enabled: gate.enabled,
    source: gate.source,
    hasSavedPassword: Boolean(stored?.parsed.passwordHash),
    updatedAt: gate.updatedAt,
  });
});

const AdminUpdateGateSchema = z.object({
  enabled: z.boolean(),
  password: z.string().max(72, 'パスワードは72文字以内で設定してください').optional(),
});

siteGateRoutes.post('/admin', async (c) => {
  const authUser = requireAuthUser(c);
  if (!authUser || !isAdminUser(c.env, authUser)) {
    return c.json({ error: '管理者権限が必要です' }, 403);
  }
  if (!c.env.JWT_SECRET) {
    return c.json({ error: 'サーバー設定エラー: JWT_SECRET が設定されていません' }, 500);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = AdminUpdateGateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '入力内容が不正です' }, 400);
  }

  const stored = await getStoredGateRow(c.env.DB);
  const prevVersion = stored?.parsed.version || 0;
  const nextVersion = prevVersion + 1;
  const nowIso = new Date().toISOString();

  const rawPw = (parsed.data.password || '').trim();
  let passwordHash = stored?.parsed.passwordHash || '';
  let passwordSalt = stored?.parsed.passwordSalt || '';

  if (parsed.data.enabled) {
    if (rawPw.length > 0) {
      if (rawPw.length < 4) {
        return c.json({ error: 'アクセスパスワードは4文字以上で設定してください' }, 400);
      }
      passwordSalt = generateSaltHex();
      passwordHash = await hashPasswordPbkdf2(rawPw, passwordSalt);
    } else if (!passwordHash || !passwordSalt) {
      return c.json({ error: '新しく設定するアクセスパスワードを入力してください' }, 400);
    }
  }

  const nextValue: StoredGateValue = {
    enabled: parsed.data.enabled,
    passwordHash,
    passwordSalt,
    version: nextVersion,
  };

  await c.env.DB.prepare(
    `INSERT INTO site_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at`
  )
    .bind(SITE_GATE_KEY, JSON.stringify(nextValue), nowIso)
    .run();

  let siteAccessToken: string | null = null;
  if (parsed.data.enabled && passwordHash) {
    const versionKey = `db:${nextVersion}:${passwordHash.slice(0, 12)}`;
    siteAccessToken = await signSiteAccessToken(versionKey, c.env.JWT_SECRET);
  }

  return c.json({
    success: true,
    enabled: parsed.data.enabled,
    hasSavedPassword: Boolean(passwordHash),
    updatedAt: nowIso,
    siteAccessToken,
  });
});
