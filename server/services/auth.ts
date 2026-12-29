import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Queryable } from '../db/index.ts';

export interface User { username: string; display_name: string; role: 'editor' | 'viewer' }
const SESSION_HOURS = 12;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}

function matches(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(hash, 'hex'));
}

export async function login(q: Queryable, username: string, password: string): Promise<User | null> {
  const [u] = await q.query('SELECT * FROM app_user WHERE username = $1', [username]);
  return u && matches(password, u.password_hash) ? { username: u.username, display_name: u.display_name, role: u.role } : null;
}

const sign = (body: string, secret: string) => createHmac('sha256', secret).update(body).digest('base64url');

/** Stateless signed session: base64url(user + expiry) + HMAC. */
export function createSession(user: User, secret: string): string {
  const body = Buffer.from(JSON.stringify({ ...user, exp: Date.now() + SESSION_HOURS * 3_600_000 })).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

export function readSession(token: string | undefined, secret: string): User | null {
  const [body, mac] = (token ?? '').split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const { exp, ...user } = JSON.parse(Buffer.from(body, 'base64url').toString());
  return exp > Date.now() ? user : null;
}
