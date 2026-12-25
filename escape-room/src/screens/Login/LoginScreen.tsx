import { useState, type FormEvent } from 'react';
import { TitleBlock } from '../../components/TitleBlock';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Fields';
import { Segmented } from '../../components/ui/Segmented';
import { signIn, signUp } from '../../services/authService';
import { ApiError } from '../../services/http';
import type { User } from '../../types/models';
import { errorText } from '../../utils/format';
import styles from './LoginScreen.module.css';

export type AuthMode = 'login' | 'signup';

interface LoginScreenProps {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onSignedIn: (user: User) => void;
}

/** Mínimo de Better Auth para la contraseña */
const MIN_PASSWORD = 8;

/** Mensajes de Better Auth en castellano */
function authErrorText(e: unknown) {
  if (e instanceof ApiError) {
    if (e.code === 'INVALID_EMAIL_OR_PASSWORD' || e.status === 401) return 'Correo o contraseña incorrectos.';
    if (e.code?.startsWith('USER_ALREADY_EXISTS')) return 'Ya hay una cuenta con ese correo. Entra con tu contraseña.';
    if (e.code === 'PASSWORD_TOO_SHORT') return `La contraseña necesita al menos ${MIN_PASSWORD} caracteres.`;
    if (e.code === 'INVALID_EMAIL') return 'Ese correo no es válido.';
    if (e.status === 429) return 'Demasiados intentos. Espera un momento y vuelve a probar.';
  }
  return errorText(e);
}

/** Entrar o crear cuenta (Better Auth): una ficha de cajetín, como el login del panel */
export function LoginScreen({ mode, onModeChange, onSignedIn }: LoginScreenProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const isSignup = mode === 'signup';
  const ready = email.trim() && password && (!isSignup || (name.trim() && password.length >= MIN_PASSWORD));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setSending(true);
    setError(null);
    try {
      const user = isSignup
        ? await signUp(name.trim(), email.trim(), password)
        : await signIn(email.trim(), password);
      onSignedIn(user);
    } catch (err) {
      setError(authErrorText(err));
      setSending(false);
    }
  }

  function changeMode(next: AuthMode) {
    setError(null);
    onModeChange(next);
  }

  return (
    <div className={styles.screen}>
      <TitleBlock drawing={isSignup ? 'Crear cuenta' : 'Entrar'} caption="Para reservar y jugar" />
      <main className={styles.main}>
        <section className={styles.card} aria-labelledby="login-title">
          <div className={styles.cardHead}>
            <h1 id="login-title" className={styles.title}>
              {isSignup ? 'Crea tu cuenta' : 'Entra para jugar'}
            </h1>
            <p className={styles.lead}>
              {isSignup ? 'Con tu cuenta podrás escoger sala y reservar.' : 'Usa el correo con el que creaste tu cuenta.'}
            </p>
          </div>
          <div className={styles.cardBody}>
            <Segmented<AuthMode>
              label="Acceso"
              options={[
                { value: 'login', label: 'Entrar' },
                { value: 'signup', label: 'Crear cuenta' },
              ]}
              value={mode}
              onChange={changeMode}
            />
            <form className={styles.form} onSubmit={submit} noValidate>
              {isSignup && <TextField label="Nombre" autoComplete="name" value={name} onChange={setName} required />}
              <TextField label="Correo" type="email" autoComplete="email" value={email} onChange={setEmail} required />
              <TextField
                label="Contraseña"
                type="password"
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                value={password}
                onChange={setPassword}
                description={isSignup ? `Al menos ${MIN_PASSWORD} caracteres.` : undefined}
                required
              />
              {error && (
                <p className={styles.formError} role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" variant="solid" className={styles.submit} disabled={sending || !ready}>
                {sending ? (isSignup ? 'Creando cuenta…' : 'Entrando…') : isSignup ? 'Crear cuenta' : 'Entrar'}
              </Button>
            </form>
          </div>
          <a className={styles.back} href="#/">
            ‹ Volver a la bienvenida
          </a>
        </section>
      </main>
    </div>
  );
}
