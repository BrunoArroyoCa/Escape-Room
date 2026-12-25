import { useCallback, useEffect, useState } from 'react';
import { ThemeProvider } from './config/ThemeProvider';
import { useHashRoute } from './hooks/useHashRoute';
import { BookScreen } from './screens/Book/BookScreen';
import { GameScreen } from './screens/Game/GameScreen';
import { LoginScreen } from './screens/Login/LoginScreen';
import { ReservationsScreen } from './screens/Reservations/ReservationsScreen';
import { RoomsScreen } from './screens/Rooms/RoomsScreen';
import { WelcomeScreen } from './screens/Welcome/WelcomeScreen';
import { getSession, signOut } from './services/authService';
import { onSessionExpired } from './services/http';
import type { User } from './types/models';

/**
 * Pantallas por hash:
 *   #/         bienvenida
 *   #/entrar   login        #/registro  crear cuenta
 *   #/salas       escoger sala            (exigen sesión)
 *   #/salas/:id   reservar o jugar ahora
 *   #/reservas    mis reservas: cancelarlas o empezar la partida
 *   #/partida     partida en curso con su cuenta atrás
 */
export default function App() {
  // undefined = comprobando la sesión; null = sin sesión
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [route, navigate] = useHashRoute();

  useEffect(() => {
    getSession().then(setUser, () => setUser(null));
  }, []);

  // Si la API responde 401 (sesión caducada), vuelta al login
  useEffect(
    () =>
      onSessionExpired(() => {
        setUser(null);
        navigate('/entrar');
      }),
    [navigate],
  );

  const handleSignOut = useCallback(async () => {
    try {
      await signOut();
    } finally {
      setUser(null);
      navigate('/');
    }
  }, [navigate]);

  // Rutas que no tocan con la sesión actual
  const redirect =
    user === undefined
      ? null
      : isPrivateRoute(route) && !user
        ? '/entrar'
        : isAuthRoute(route) && user
          ? '/salas'
          : null;
  useEffect(() => {
    if (redirect) navigate(redirect);
  }, [redirect, navigate]);

  // Al cambiar de pantalla: arriba del todo y el foco en su título
  useEffect(() => {
    if (user === undefined) return;
    window.scrollTo(0, 0);
    const title = document.querySelector<HTMLElement>('main h1');
    if (title) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
  }, [route, user]);

  if (user === undefined || redirect) return <ThemeProvider>{null}</ThemeProvider>;

  return (
    <ThemeProvider>
      {user && route === '/salas' ? (
        <RoomsScreen user={user} onSignOut={handleSignOut} />
      ) : user && route.startsWith('/salas/') ? (
        <BookScreen
          key={route}
          user={user}
          idMap={route.slice('/salas/'.length)}
          onSignOut={handleSignOut}
          onPlaying={() => navigate('/partida')}
        />
      ) : user && route === '/reservas' ? (
        <ReservationsScreen user={user} onSignOut={handleSignOut} onPlaying={() => navigate('/partida')} />
      ) : user && route === '/partida' ? (
        <GameScreen user={user} onSignOut={handleSignOut} />
      ) : isAuthRoute(route) ? (
        <LoginScreen
          mode={route === '/registro' ? 'signup' : 'login'}
          onModeChange={(mode) => navigate(mode === 'signup' ? '/registro' : '/entrar')}
          onSignedIn={(signedIn) => {
            setUser(signedIn);
            navigate('/salas');
          }}
        />
      ) : (
        <WelcomeScreen user={user} onSignOut={handleSignOut} />
      )}
    </ThemeProvider>
  );
}

const isAuthRoute = (route: string) => route === '/entrar' || route === '/registro';
const isPrivateRoute = (route: string) =>
  route === '/salas' || route.startsWith('/salas/') || route === '/reservas' || route === '/partida';
