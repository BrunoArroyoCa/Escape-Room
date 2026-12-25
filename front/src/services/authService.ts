/**
 * Sesión de la administración contra Better Auth (/api/auth en el back).
 */
import type { User } from '../types/models';
import { request } from './http';

interface SessionResponse {
  user: User;
}

/** GET /api/auth/get-session: el usuario con sesión abierta, o null */
export async function getSession(): Promise<User | null> {
  const data = await request<SessionResponse | null>('GET', '/api/auth/get-session');
  return data?.user ?? null;
}

/** POST /api/auth/sign-in/email */
export async function signIn(email: string, password: string): Promise<User> {
  const data = await request<SessionResponse>('POST', '/api/auth/sign-in/email', { body: { email, password } });
  return data.user;
}

/** POST /api/auth/sign-out */
export async function signOut(): Promise<void> {
  await request('POST', '/api/auth/sign-out', { body: {} });
}
