import { Hono } from 'hono';
import { z } from 'zod';
import { Env, Variables } from '../types';
import {
  generateSaltHex,
  hashPasswordPbkdf2,
  signJwt,
  timingSafeEqualHex,
} from '../crypto';
import { requireAuthUser } from '../middleware';
import { isAdminUser } from './siteGate';

export const authRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

const RegisterSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'ユーザーIDは3文字以上で入力してください')
    .max(20, 'ユーザーIDは20文字以内で入力してください')
    .regex(/^[a-zA-Z0-9_]+$/, 'ユーザーIDは半角英数字とアンダースコア(_)のみ使用できます'),
  password: z
    .string()
    .min(8, 'パスワードは8文字以上で入力してください')
    .max(72, 'パスワードは72文字以内で入力してください'),
  displayName: z.string().trim().max(30).optional(),
  isPublic: z.boolean().optional().default(true),
});

const LoginSchema = z.object({
  username: z.string().trim().min(1, 'ユーザーIDを入力してください'),
  password: z.string().min(1, 'パスワードを入力してください'),
});

const SettingsSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, '表示名を入力してください')
    .max(30, '表示名は30文字以内で入力してください'),
  isPublic: z.boolean(),
});

const PasswordChangeSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, '新しいパスワードは8文字以上で入力してください')
    .max(72, '新しいパスワードは72文字以内で入力してください'),
});

const DeleteAccountSchema = z.object({
  password: z.string().min(1, '確認のためパスワードを入力してください'),
});

authRoutes.post('/register', async (c) => {
  if (!c.env.JWT_SECRET) {
    return c.json({ error: 'サーバー設定エラー: JWT_SECRET が設定されていません' }, 500);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = RegisterSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '入力内容が不正です' }, 400);
  }

  const username = parsed.data.username.toLowerCase();
  const displayName = parsed.data.displayName || parsed.data.username;
  const isPublic = parsed.data.isPublic ? 1 : 0;

  const existing = await c.env.DB.prepare('SELECT username FROM users WHERE username = ?')
    .bind(username)
    .first();
  if (existing) {
    return c.json({ error: 'このユーザーIDは既に使用されています' }, 409);
  }

  const salt = generateSaltHex();
  const passwordHash = await hashPasswordPbkdf2(parsed.data.password, salt);
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO users (username, password_hash, password_salt, display_name, is_public, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(username, passwordHash, salt, displayName, isPublic, now)
    .run();

  const token = await signJwt(username, c.env.JWT_SECRET);
  return c.json(
    {
      token,
      user: {
        username,
        displayName,
        isPublic: Boolean(isPublic),
        chuniPlayerName: null,
        hasBoundPlayer: false,
        isAdmin: isAdminUser(c.env, username),
      },
    },
    201
  );
});

authRoutes.post('/login', async (c) => {
  if (!c.env.JWT_SECRET) {
    return c.json({ error: 'サーバー設定エラー: JWT_SECRET が設定されていません' }, 500);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '入力内容が不正です' }, 400);
  }

  const username = parsed.data.username.toLowerCase();
  const row = await c.env.DB.prepare(
    `SELECT username, password_hash, password_salt, display_name, is_public,
            chuni_player_name, chuni_player_hash
     FROM users WHERE username = ?`
  )
    .bind(username)
    .first<{
      username: string;
      password_hash: string;
      password_salt: string;
      display_name: string;
      is_public: number;
      chuni_player_name: string | null;
      chuni_player_hash: string | null;
    }>();

  if (!row) {
    return c.json({ error: 'ユーザーIDまたはパスワードが正しくありません' }, 401);
  }

  const candidateHash = await hashPasswordPbkdf2(parsed.data.password, row.password_salt);
  const matched = await timingSafeEqualHex(candidateHash, row.password_hash);
  if (!matched) {
    return c.json({ error: 'ユーザーIDまたはパスワードが正しくありません' }, 401);
  }

  const token = await signJwt(row.username, c.env.JWT_SECRET);
  return c.json({
    token,
    user: {
      username: row.username,
      displayName: row.display_name,
      isPublic: row.is_public === 1,
      chuniPlayerName: row.chuni_player_name,
      hasBoundPlayer: Boolean(row.chuni_player_hash),
      isAdmin: isAdminUser(c.env, row.username),
    },
  });
});

authRoutes.get('/me', async (c) => {
  const authUser = requireAuthUser(c);
  if (!authUser) {
    return c.json({ error: '認証が必要です' }, 401);
  }

  const row = await c.env.DB.prepare(
    `SELECT username, display_name, is_public, chuni_player_name, chuni_player_hash,
            chuni_rating, ranked_in_total, last_imported_at, created_at
     FROM users WHERE username = ?`
  )
    .bind(authUser)
    .first<{
      username: string;
      display_name: string;
      is_public: number;
      chuni_player_name: string | null;
      chuni_player_hash: string | null;
      chuni_rating: number | null;
      ranked_in_total: number;
      last_imported_at: string | null;
      created_at: string;
    }>();

  if (!row) {
    return c.json({ error: 'ユーザーが見つかりません' }, 404);
  }

  return c.json({
    user: {
      username: row.username,
      displayName: row.display_name,
      isPublic: row.is_public === 1,
      chuniPlayerName: row.chuni_player_name,
      hasBoundPlayer: Boolean(row.chuni_player_hash),
      chuniRating: row.chuni_rating,
      rankedInTotal: row.ranked_in_total,
      lastImportedAt: row.last_imported_at,
      createdAt: row.created_at,
      isAdmin: isAdminUser(c.env, row.username),
    },
  });
});

authRoutes.post('/settings', async (c) => {
  const authUser = requireAuthUser(c);
  if (!authUser) return c.json({ error: '認証が必要です' }, 401);

  const body = await c.req.json().catch(() => null);
  const parsed = SettingsSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '入力内容が不正です' }, 400);
  }

  await c.env.DB.prepare('UPDATE users SET display_name = ?, is_public = ? WHERE username = ?')
    .bind(parsed.data.displayName, parsed.data.isPublic ? 1 : 0, authUser)
    .run();

  return c.json({
    success: true,
    user: {
      username: authUser,
      displayName: parsed.data.displayName,
      isPublic: parsed.data.isPublic,
    },
  });
});

authRoutes.post('/password', async (c) => {
  const authUser = requireAuthUser(c);
  if (!authUser) return c.json({ error: '認証が必要です' }, 401);

  const body = await c.req.json().catch(() => null);
  const parsed = PasswordChangeSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '入力内容が不正です' }, 400);
  }

  const row = await c.env.DB.prepare(
    'SELECT password_hash, password_salt FROM users WHERE username = ?'
  )
    .bind(authUser)
    .first<{ password_hash: string; password_salt: string }>();

  if (!row) return c.json({ error: 'ユーザーが見つかりません' }, 404);

  const currentCandidate = await hashPasswordPbkdf2(
    parsed.data.currentPassword,
    row.password_salt
  );
  if (!(await timingSafeEqualHex(currentCandidate, row.password_hash))) {
    return c.json({ error: '現在のパスワードが正しくありません' }, 401);
  }

  const newSalt = generateSaltHex();
  const newHash = await hashPasswordPbkdf2(parsed.data.newPassword, newSalt);
  await c.env.DB.prepare(
    'UPDATE users SET password_hash = ?, password_salt = ? WHERE username = ?'
  )
    .bind(newHash, newSalt, authUser)
    .run();

  return c.json({ success: true });
});

authRoutes.post('/reset-binding', async (c) => {
  const authUser = requireAuthUser(c);
  if (!authUser) return c.json({ error: '認証が必要です' }, 401);

  await c.env.DB.prepare('UPDATE users SET chuni_player_hash = NULL WHERE username = ?')
    .bind(authUser)
    .run();

  return c.json({ success: true });
});

authRoutes.delete('/account', async (c) => {
  const authUser = requireAuthUser(c);
  if (!authUser) return c.json({ error: '認証が必要です' }, 401);

  const body = await c.req.json().catch(() => null);
  const parsed = DeleteAccountSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'パスワードを入力してください' }, 400);
  }

  const row = await c.env.DB.prepare(
    'SELECT password_hash, password_salt FROM users WHERE username = ?'
  )
    .bind(authUser)
    .first<{ password_hash: string; password_salt: string }>();

  if (!row) return c.json({ error: 'ユーザーが見つかりません' }, 404);

  const candidate = await hashPasswordPbkdf2(parsed.data.password, row.password_salt);
  if (!(await timingSafeEqualHex(candidate, row.password_hash))) {
    return c.json({ error: 'パスワードが正しくありません' }, 401);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM user_chart_lists WHERE username = ?').bind(authUser),
    c.env.DB.prepare('DELETE FROM ranking_records WHERE username = ?').bind(authUser),
    c.env.DB.prepare('DELETE FROM user_latest_records WHERE username = ?').bind(authUser),
    c.env.DB.prepare('DELETE FROM import_sessions WHERE username = ?').bind(authUser),
    c.env.DB.prepare('DELETE FROM users WHERE username = ?').bind(authUser),
  ]);

  return c.json({ success: true });
});
