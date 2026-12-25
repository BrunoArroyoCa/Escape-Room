import { useEffect, useState } from 'react';
import { ToastProvider } from './components/ui/Toasts';
import { ThemeProvider } from './config/ThemeProvider';
import { AdminDashboardScreen } from './screens/AdminDashboard/AdminDashboardScreen';
import { LoginScreen } from './screens/Login/LoginScreen';
import { getSession, signOut } from './services/authService';
import { onSessionExpired } from './services/http';
import type { User } from './types/models';

/** undefined = comprobando la sesión; null = sin sesión de admin */
type Session = User | null | undefined;

export default function App() {
  const [user, setUser] = useState<Session>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    getSession().then(
      (u) => setUser(u?.role === 'admin' ? u : null),
      () => setUser(null),
    );
  }, []);

  // Si la API responde 401 (sesión caducada), vuelve al login
  useEffect(
    () =>
      onSessionExpired(() => {
        setNotice('Tu sesión ha caducado. Vuelve a entrar.');
        setUser(null);
      }),
    [],
  );

  async function logout() {
    await signOut().catch(() => undefined);
    setNotice(null);
    setUser(null);
  }

  return (
    <ThemeProvider>
      <ToastProvider>
        {user === undefined ? null : user ? (
          <AdminDashboardScreen user={user} onSignOut={logout} />
        ) : (
          <LoginScreen
            notice={notice}
            onSignedIn={(u) => {
              setNotice(null);
              setUser(u);
            }}
          />
        )}
      </ToastProvider>
    </ThemeProvider>
  );
}
