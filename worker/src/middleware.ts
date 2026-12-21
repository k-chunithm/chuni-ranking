import { Context, MiddlewareHandler } from 'hono';
import { Env, Variables } from './types';
import { verifyJwt } from './crypto';

export const authOptionalMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: Variables;
}> = async (c, next) => {
  const authHeader = c.req.header('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = await verifyJwt(token, c.env.JWT_SECRET);
    c.set('authUser', payload ? payload.sub : null);
  } else {
    c.set('authUser', null);
  }
  await next();
};

export function requireAuthUser(
  c: Context<{ Bindings: Env; Variables: Variables }>
): string | null {
  return c.get('authUser');
}

export interface UserVisibilityRow {
  username: string;
  display_name: string;
  chuni_player_name: string | null;
  chuni_rating: number | null;
  chuni_overpower: string | null;
  chuni_honor_text: string | null;
  is_public: number;
  ranked_in_total: number;
  ranked_in_lv16: number;
  ranked_in_lv15p: number;
  ranked_in_lv15: number;
  top10_total: number;
  top1_total: number;
  avg_rank: number | null;
  last_imported_at: string | null;
  created_at: string;
}

export function isAdminUser(
  env: Pick<Env, 'ADMIN_USERS'> | undefined,
  username: string | null | undefined
): boolean {
  if (!username) return false;
  const admins = (env?.ADMIN_USERS || 'k_chunithm')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(username.trim().toLowerCase());
}

/**
 * 共通公開/非公開認可ガード
 * 非公開設定 (is_public === 0) のユーザーは本人および管理者 (k_chunithm) 以外一切参照不可とする
 */
export async function checkCanViewUser(
  db: D1Database,
  targetUsername: string,
  authUser: string | null,
  env?: Pick<Env, 'ADMIN_USERS'>
): Promise<
  | { ok: true; user: UserVisibilityRow; isOwner: boolean }
  | { ok: false; status: 403 | 404; error: string }
> {
  const normalized = targetUsername.trim().toLowerCase();
  const row = await db
    .prepare(
      `SELECT username, display_name, chuni_player_name, chuni_rating, chuni_overpower, chuni_honor_text,
              is_public, ranked_in_total, ranked_in_lv16, ranked_in_lv15p, ranked_in_lv15,
              top10_total, top1_total, avg_rank, last_imported_at, created_at
       FROM users WHERE username = ?`
    )
    .bind(normalized)
    .first<UserVisibilityRow>();

  if (!row) {
    return { ok: false, status: 404, error: '指定されたユーザーが見つかりません' };
  }

  const isOwner = authUser === row.username;
  const isAdmin = isAdminUser(env, authUser);
  if (!isOwner && !isAdmin && row.is_public === 0) {
    return { ok: false, status: 403, error: 'このユーザーのランキング状況は非公開に設定されています' };
  }

  return { ok: true, user: row, isOwner };
}
