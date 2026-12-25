import { useState } from 'react';
import { Door, RoomTag, Walls } from '../../components/plan/Plan';
import planStyles from '../../components/plan/Plan.module.css';
import { zoneStyle } from '../../utils/zones';
import { PuzzleCells } from '../../components/plan/PuzzleCells';
import { TitleBlock } from '../../components/TitleBlock';
import { Button } from '../../components/ui/Button';
import buttonStyles from '../../components/ui/Button.module.css';
import { useNow } from '../../hooks/useNow';
import { useQuery } from '../../hooks/useQuery';
import { getCurrentGame, getMaps } from '../../services/playService';
import type { LiveGame, User } from '../../types/models';
import { errorText, formatDuration, puzzlesSolved, roomCode } from '../../utils/format';
import { gameClock } from '../../utils/gameClock';
import { Abandon } from './Abandon';
import styles from './GameScreen.module.css';
import { Room3D, type Escape } from './Room3D';
import { hasRoom3D } from './scenes';

interface GameScreenProps {
  user: User;
  onSignOut: () => void;
}

/** Menos de esto: el reloj se marca en rojo, como en el panel */
const URGENT_SECONDS = 10 * 60;
/** Cada cuánto se vuelve a pedir la partida: así llegan la pausa del personal y el corte */
const POLL_MS = 5000;

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/** La partida en curso: la sala bloqueada y su cuenta atrás */
export function GameScreen({ user, onSignOut }: GameScreenProps) {
  const game = useQuery(getCurrentGame, [], POLL_MS);
  // Para el número y el color de la sala (mismo orden que el panel)
  const maps = useQuery(getMaps, []);
  // La última partida vista: si desaparece sin que el jugador la abandone, es que terminó
  const [last, setLast] = useState<LiveGame | null>(null);
  const [left, setLeft] = useState(false);
  // Salieron por la puerta: la partida ya no está en curso, pero la sala se sigue viendo con la pantalla final
  const [escaped, setEscaped] = useState<Escape | null>(null);
  if (game.data && game.data !== last) setLast(game.data);
  const n = game.data ? (maps.data?.findIndex((m) => m.id_map === game.data!.id_map) ?? -1) + 1 : 0;
  const onEnded = () => {
    setLeft(true);
    game.reload();
  };

  // Las salas con escena 3D ocupan toda la pantalla bajo el cajetín
  const room3d = game.data ?? (escaped ? last : null);
  if (room3d && hasRoom3D(room3d.name)) {
    return (
      <div className={styles.screen3d}>
        <TitleBlock
          drawing={escaped ? 'Partida terminada' : 'Partida en curso'}
          caption={room3d.name}
          user={user}
          onSignOut={onSignOut}
        />
        {/* Espera a las salas para saber su color y no montar la escena dos veces */}
        {(maps.data || maps.error) && (
          <Room3D
            game={room3d}
            n={(maps.data?.findIndex((m) => m.id_map === room3d.id_map) ?? -1) + 1}
            onEnded={onEnded}
            escaped={escaped}
            onEscaped={setEscaped}
          />
        )}
      </div>
    );
  }

  return (
    <div className={styles.screen}>
      <TitleBlock drawing="Partida en curso" caption={game.data?.name ?? 'Sala'} user={user} onSignOut={onSignOut} />
      <main className={styles.sheet}>
        {game.error ? (
          <div className={styles.problem} role="alert">
            <p>No se ha podido cargar la partida. {errorText(game.error)}</p>
            <Button onClick={game.reload}>Reintentar</Button>
          </div>
        ) : game.data === undefined ? (
          <p className={styles.status}>Cargando partida…</p>
        ) : game.data === null ? (
          last && !left ? (
            <Ended game={last} />
          ) : (
            <NoGame />
          )
        ) : (
          <Live game={game.data} n={n} onEnded={onEnded} />
        )}
      </main>
    </div>
  );
}

function NoGame() {
  return (
    <div className={styles.empty}>
      <h1 className={styles.title}>No tienes ninguna partida en curso</h1>
      <p className={styles.lead}>Escoge una sala para jugar ahora o reservar.</p>
      <a className={`${buttonStyles.button} ${buttonStyles.solid}`} href="#/salas">
        Escoger sala
      </a>
    </div>
  );
}

/** La partida se cerró en el servidor: se acabó el tiempo o llegó la siguiente reserva */
function Ended({ game }: { game: LiveGame }) {
  const now = useNow(1000);
  // Si aún le quedaba tiempo límite, no se acabó por tiempo: la cortó la reserva de otro equipo
  const timeLeft = gameClock({ ...game, cut_at: null }, now).remaining > 0;
  return (
    <div className={styles.empty}>
      <h1 className={styles.title}>La partida ha terminado</h1>
      <p className={styles.lead}>
        {!timeLeft
          ? `Se acabó el tiempo en ${game.name}.`
          : game.cut_at
            ? `Empezó la reserva de otro equipo en ${game.name}: la sala es suya.`
            : `El personal ha cerrado la partida en ${game.name}.`}
      </p>
      <a className={`${buttonStyles.button} ${buttonStyles.solid}`} href="#/salas">
        Volver a las salas
      </a>
    </div>
  );
}

interface LiveProps {
  game: LiveGame;
  /** Número de la sala (0 mientras llegan las salas) */
  n: number;
  /** La partida terminó (abandonada): volver a pedirla */
  onEnded: () => void;
}

function Live({ game, n, onEnded }: LiveProps) {
  const { remaining, paused, cutFirst } = gameClock(game, useNow(1000));
  const timeUp = remaining <= 0;
  // En pausa no hay prisa: el reloj se queda quieto y no se marca en rojo
  const urgent = !timeUp && !paused && remaining < URGENT_SECONDS;
  const solved = puzzlesSolved(game.progress);
  const cutNote = cutFirst && game.cut_at ? `La sala tiene una reserva a las ${hhmm(game.cut_at)}` : null;

  return (
    <div className={styles.live}>
      <h1 className={styles.title}>
        {timeUp ? 'Se acabó el tiempo' : paused ? 'Partida en pausa' : 'La cuenta atrás ha empezado'}
      </h1>
      <p className={styles.lead}>
        {timeUp
          ? cutNote
            ? `${cutNote}: la sala pasa al siguiente equipo.`
            : 'La sala vuelve a quedar libre para otros equipos.'
          : paused
            ? 'El personal ha parado el reloj. El tiempo en pausa no cuenta.'
            : 'La sala está bloqueada para los demás mientras juegas.'}
      </p>

      <div className={styles.plan}>
        <Walls count={1}>
          <section
            className={`${planStyles.room} ${styles.room}`}
            style={n ? zoneStyle(n) : undefined}
            aria-label={n ? `${roomCode(n)}, ${game.name}` : game.name}
          >
            <span className={planStyles.name}>
              {n > 0 && <RoomTag n={n} />}
              <span>{game.name}</span>
            </span>
            <span className={styles.team}>
              <strong>{game.team ?? 'Tu equipo'}</strong>
              <span>
                Empezó a las{' '}
                {new Date(game.started_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </span>
            <span className={styles.clockRow}>
              <span
                className={styles.clock}
                data-urgent={urgent || undefined}
                data-paused={(paused && !timeUp) || undefined}
                role="timer"
                aria-live="off"
              >
                {timeUp ? '00:00' : formatDuration(remaining)}
              </span>
              <span className={styles.clockNote}>
                {timeUp
                  ? 'Tiempo agotado'
                  : paused
                    ? 'En pausa'
                    : (cutNote ?? (urgent ? 'Últimos minutos' : `quedan de ${game.time_limit} min`))}
              </span>
            </span>
            <PuzzleCells progress={game.progress} live={!timeUp && !paused} />
            <span className={styles.foot}>{solved} de 4 enigmas resueltos</span>
            <Door />
          </section>
        </Walls>
      </div>

      {timeUp ? (
        <a className={`${buttonStyles.button} ${buttonStyles.solid} ${styles.endAction}`} href="#/salas">
          Volver a las salas
        </a>
      ) : (
        <Abandon idGame={game.id_game} onEnded={onEnded} />
      )}
    </div>
  );
}
