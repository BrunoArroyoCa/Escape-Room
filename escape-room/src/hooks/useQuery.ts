import { useCallback, useEffect, useState, type DependencyList } from 'react';

interface Settled<T> {
  key: string;
  data?: T;
  error: Error | null;
}

/**
 * Pide datos al servicio y los vuelve a pedir cuando cambian las dependencias,
 * al llamar a `reload` o cada `pollMs` (como el useQuery del panel de empresa).
 * Las dependencias deben ser serializables (ids, filtros…).
 */
export function useQuery<T>(fn: () => Promise<T>, deps: DependencyList, pollMs?: number) {
  const key = JSON.stringify(deps);
  const [version, setVersion] = useState(0);
  const [poll, setPoll] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);

  // El sondeo vuelve a pedir sin pasar por "cargando": conserva el dato mientras llega el nuevo
  useEffect(() => {
    if (!pollMs) return;
    const id = setInterval(() => setPoll((p) => p + 1), pollMs);
    return () => clearInterval(id);
  }, [pollMs]);

  useEffect(() => {
    let cancelled = false;
    fn().then(
      (data) => !cancelled && setSettled({ key: `${key}#${version}`, data, error: null }),
      (e: unknown) =>
        !cancelled &&
        setSettled((prev) => ({
          key: `${key}#${version}`,
          data: prev?.data,
          error: e instanceof Error ? e : new Error(String(e)),
        })),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, poll]);

  const current = settled?.key === `${key}#${version}`;
  return {
    data: settled?.data,
    /** Cargando (primera vez o tras `reload`) */
    loading: !current,
    error: current ? settled.error : null,
    reload: useCallback(() => setVersion((v) => v + 1), []),
  };
}
