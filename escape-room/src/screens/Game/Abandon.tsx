import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { abandonGame } from '../../services/playService';
import { errorText } from '../../utils/format';
import styles from './GameScreen.module.css';

/** Abandonar, detrás de una raya roja discontinua y con confirmación en dos pasos */
export function Abandon({ idGame, onEnded }: { idGame: string; onEnded: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setSending(true);
    setError(null);
    try {
      await abandonGame(idGame);
      onEnded();
    } catch (e) {
      setError(errorText(e));
      setSending(false);
    }
  }

  return (
    <div className={styles.danger}>
      {confirming ? (
        <>
          <p>La partida contará como abandonada y la sala quedará libre. ¿Seguro?</p>
          <div className={styles.dangerActions}>
            <Button variant="markup" onClick={confirm} disabled={sending}>
              {sending ? 'Abandonando…' : 'Sí, abandonar'}
            </Button>
            <Button onClick={() => setConfirming(false)} disabled={sending}>
              Seguir jugando
            </Button>
          </div>
        </>
      ) : (
        <Button variant="markup" onClick={() => setConfirming(true)}>
          Abandonar partida
        </Button>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
