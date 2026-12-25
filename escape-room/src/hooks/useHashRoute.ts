import { useCallback, useSyncExternalStore } from 'react';

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};
const read = () => location.hash.replace(/^#/, '') || '/';

/** Ruta actual por hash (#/salas → "/salas") y una función para ir a otra */
export function useHashRoute() {
  const route = useSyncExternalStore(subscribe, read);
  const navigate = useCallback((to: string) => {
    location.hash = to;
  }, []);
  return [route, navigate] as const;
}
