import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Fields';
import { signIn, signOut } from '../../services/authService';
import { ApiError } from '../../services/http';
import type { User } from '../../types/models';
import { errorText } from '../../utils/format';
import styles from './LoginScreen.module.css';

interface LoginScreenProps {
  onSignedIn: (user: User) => void;
  /** Aviso al llegar (p. ej. la sesión caducó) */
  notice?: string | null;
}

/** Entrada al panel: correo y contraseña de una cuenta con rol admin (Better Auth) */
export function LoginScreen({ onSignedIn, notice }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const user = await signIn(email.trim(), password);
      if (user.role !== 'admin') {
        await signOut();
        setError('Esta cuenta no tiene acceso al panel de empresa.');
        return;
      }
      onSignedIn(user);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'Correo o contraseña incorrectos.' : errorText(err));
    } finally {
      setSending(false);
    }
  }

  const message = error ?? notice;

  return (
    <main className={styles.screen}>
      <form className={styles.card} onSubmit={submit} noValidate>
        <header className={styles.brand}>
          <h1>Escape Room</h1>
          <span>Panel de empresa</span>
        </header>
        <div className={styles.body}>
          <h2 className={styles.title}>Entrar</h2>
          <TextField label="Correo" type="email" autoComplete="username" value={email} onChange={setEmail} required />
          <TextField
            label="Contraseña"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            required
          />
          {message && (
            <p className={styles.error} role="alert">
              {message}
            </p>
          )}
          <Button type="submit" variant="solid" disabled={sending || !email.trim() || !password}>
            {sending ? 'Entrando…' : 'Entrar'}
          </Button>
        </div>
      </form>
    </main>
  );
}
