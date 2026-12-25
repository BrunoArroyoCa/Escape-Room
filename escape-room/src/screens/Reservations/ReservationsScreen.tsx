import { useState } from 'react';
import { RoomTag } from '../../components/plan/Plan';
import { zoneStyle } from '../../utils/zones';
import { TitleBlock } from '../../components/TitleBlock';
import { Button } from '../../components/ui/Button';
import { useQuery } from '../../hooks/useQuery';
import { cancelReservation, getCurrentGame, getMaps, getMyReservations, playNow } from '../../services/playService';
import type { MyReservation, User } from '../../types/models';
import { errorText, formatLongDate } from '../../utils/format';
import styles from './ReservationsScreen.module.css';

interface ReservationsScreenProps {
  user: User;
  onSignOut: () => void;
  /** La partida ha empezado: ir a la pantalla de la cuenta atrás */
  onPlaying: () => void;
}

/** Reservas por jugar que puede tener un jugador a la vez (el back aplica el mismo límite) */
const MAX_ACTIVE = 3;

/** Se vuelve a pedir para que "Empezar partida" aparezca cuando llega la hora */
const POLL_MS = 5000;

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/** Mis reservas: las próximas, para cancelarlas o empezar la partida cuando es la hora */
export function ReservationsScreen({ user, onSignOut, onPlaying }: ReservationsScreenProps) {
  const reservations = useQuery(getMyReservations, [], POLL_MS);
  const maps = useQuery(getMaps, []);
  const game = useQuery(getCurrentGame, [], POLL_MS);
  const upcoming = reservations.data ?? [];
  const future = upcoming.filter((r) => r.can_cancel).length;

  // Número de sala como en "Escoger sala" (orden por nombre), para el recuadro y el color
  const roomNumber = (idMap: string) => (maps.data?.findIndex((m) => m.id_map === idMap) ?? -1) + 1;

  return (
    <div className={styles.screen}>
      <TitleBlock drawing="Mis reservas" caption="Próximas sesiones" user={user} onSignOut={onSignOut} />
      <main className={styles.sheet}>
        <a className={styles.back} href="#/salas">
          ‹ Volver a las salas
        </a>
        <div className={styles.head}>
          <h1 className={styles.title}>Mis reservas</h1>
          <p className={styles.lead}>
            Puedes tener hasta {MAX_ACTIVE} reservas por jugar. Cuando llegue la hora, empieza la partida desde aquí.
          </p>
        </div>

        {game.data && (
          <p className={styles.notice}>
            Tienes una partida en curso en <strong>{game.data.name}</strong>.{' '}
            <a href="#/partida">Volver a la partida</a>
          </p>
        )}

        <div aria-live="polite" aria-busy={reservations.loading}>
          {reservations.error ? (
            <div className={styles.problem} role="alert">
              <p>No se han podido cargar tus reservas. {errorText(reservations.error)}</p>
              <Button onClick={reservations.reload}>Reintentar</Button>
            </div>
          ) : !reservations.data ? (
            <p className={styles.status}>Cargando reservas…</p>
          ) : upcoming.length === 0 ? (
            <div className={styles.problem}>
              <p>No tienes reservas por jugar.</p>
              <a href="#/salas">Escoger una sala</a>
            </div>
          ) : (
            <>
              <ul className={styles.list}>
                {upcoming.map((r) => (
                  <ReservationRow
                    key={r.id_reservations}
                    reservation={r}
                    n={roomNumber(r.id_map)}
                    playing={!!game.data}
                    onPlaying={onPlaying}
                    onChange={() => {
                      reservations.reload();
                      game.reload();
                    }}
                  />
                ))}
              </ul>
              <p className={styles.count}>
                {future} de {MAX_ACTIVE} reservas por jugar
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

interface ReservationRowProps {
  reservation: MyReservation;
  /** Número de la sala (0 si aún no se sabe) */
  n: number;
  /** El jugador ya tiene una partida en curso */
  playing: boolean;
  onPlaying: () => void;
  /** Algo cambió (cancelada, o el servidor dijo que no): recargar */
  onChange: () => void;
}

function ReservationRow({ reservation: r, n, playing, onPlaying, onChange }: ReservationRowProps) {
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState<'start' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setSending('start');
    setError(null);
    try {
      await playNow({ id_map: r.id_map, team: '' });
      onPlaying();
    } catch (e) {
      setError(errorText(e));
      setSending(null);
      onChange();
    }
  }

  async function cancel() {
    setSending('cancel');
    setError(null);
    try {
      await cancelReservation(r.id_reservations);
    } catch (e) {
      setError(errorText(e));
      setConfirming(false);
    } finally {
      setSending(null);
      onChange();
    }
  }

  return (
    <li className={styles.row} style={n ? zoneStyle(n) : undefined}>
      <div className={styles.when}>
        <span className={styles.hour}>{hhmm(r.reserve_at)}</span>
        <span className={styles.day}>{formatLongDate(new Date(r.reserve_at))}</span>
      </div>
      <div className={styles.what}>
        <span className={styles.room}>
          {n > 0 && <RoomTag n={n} />}
          <strong>{r.name}</strong>
        </span>
        <span className={styles.meta}>
          {r.team ?? 'Sin nombre de equipo'} · {r.time_limit} min
          {r.status === 'pending' && ' · pendiente de confirmar'}
        </span>
        {error && (
          <span className={styles.error} role="alert">
            {error}
          </span>
        )}
      </div>
      <div className={styles.actions}>
        {r.can_start && (
          <Button variant="solid" disabled={playing || sending !== null} onClick={start}>
            {sending === 'start' ? 'Empezando…' : 'Empezar partida'}
          </Button>
        )}
        {r.can_cancel &&
          (confirming ? (
            <>
              <Button variant="markup" disabled={sending !== null} onClick={cancel}>
                {sending === 'cancel' ? 'Cancelando…' : 'Sí, cancelar'}
              </Button>
              <Button variant="bare" disabled={sending !== null} onClick={() => setConfirming(false)}>
                No
              </Button>
            </>
          ) : (
            <Button variant="line" disabled={sending !== null} onClick={() => setConfirming(true)}>
              Cancelar reserva
            </Button>
          ))}
      </div>
    </li>
  );
}
