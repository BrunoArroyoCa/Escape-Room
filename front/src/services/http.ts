/**
 * Cliente HTTP del panel. Las rutas son relativas (/admin, /api/auth): en
 * desarrollo Vite las manda al back (vite.config.ts), así las cookies de
 * sesión van en el mismo origen y no hace falta CORS.
 */

/** Error de la API con su código HTTP y el mensaje que manda el back */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/* Avisos de "la sesión ya no vale" (401): la app vuelve al login */
const expiredListeners = new Set<() => void>();
export function onSessionExpired(listener: () => void) {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
}

type Query = Record<string, string | undefined>;

export async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  options: { query?: Query; body?: unknown } = {},
): Promise<T> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(options.query ?? {})) if (v) params.set(k, v);
  const url = params.size ? `${path}?${params}` : path;

  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (res.status === 401 && path.startsWith('/admin')) expiredListeners.forEach((l) => l());
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new ApiError(res.status, data?.error ?? data?.message ?? 'No se ha podido conectar con el servidor.');
  }
  return (await res.json()) as T;
}
