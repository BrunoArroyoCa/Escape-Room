/**
 * Cliente HTTP de la app. Las rutas son relativas (/play, /api/auth): en
 * desarrollo Vite las manda al back (vite.config.ts), así la cookie de sesión
 * va en el mismo origen y no hace falta CORS.
 */

/** Error de la API con su código HTTP y el mensaje que manda el back */
export class ApiError extends Error {
  status: number;
  /** Código de Better Auth, p. ej. INVALID_EMAIL_OR_PASSWORD */
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/* Avisos de "la sesión ya no vale" (401 en /play): la app vuelve al login */
const expiredListeners = new Set<() => void>();
export function onSessionExpired(listener: () => void) {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
}

export async function request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'No se ha podido conectar con el servidor.');
  }

  if (res.status === 401 && path.startsWith('/play')) expiredListeners.forEach((l) => l());
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string; message?: string; code?: string } | null;
    throw new ApiError(
      res.status,
      data?.error ?? data?.message ?? 'No se ha podido conectar con el servidor.',
      data?.code,
    );
  }
  return (await res.json()) as T;
}
