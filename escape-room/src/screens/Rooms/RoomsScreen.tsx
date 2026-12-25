import { useState } from 'react';
import { Door, RoomTag, Walls } from '../../components/plan/Plan';
import planStyles from '../../components/plan/Plan.module.css';
import { zoneStyle } from '../../utils/zones';
import { RoomFacts } from '../../components/RoomFacts';
import { TitleBlock } from '../../components/TitleBlock';
import { Button } from '../../components/ui/Button';
import buttonStyles from '../../components/ui/Button.module.css';
import { useQuery } from '../../hooks/useQuery';
import { getCurrentGame, getMaps } from '../../services/playService';
import type { PlayMap, User } from '../../types/models';
import { errorText, roomCode } from '../../utils/format';
import { canPlayNow, STATE_NOW_LABEL } from '../../utils/rooms';
import styles from './RoomsScreen.module.css';

interface RoomsScreenProps {
  user: User;
  onSignOut: () => void;
}

/** Cada cuánto se vuelve a pedir el estado de las salas (otro equipo empieza, reserva o se cierra la sala) */
const POLL_MS = 3000;

/** La sala escogida se guarda para la pestaña (sobrevive a recargar) */
const SELECTED_KEY = 'escape-room:sala';

/** Escoger sala: la planta del local con las salas como recintos que se pueden escoger */
export function RoomsScreen({ user, onSignOut }: RoomsScreenProps) {
  const { data: maps, loading, error, reload } = useQuery(getMaps, [], POLL_MS);
  const { data: game } = useQuery(getCurrentGame, [], POLL_MS);
  const [selected, setSelected] = useState(() => sessionStorage.getItem(SELECTED_KEY));

  function pick(id: string) {
    sessionStorage.setItem(SELECTED_KEY, id);
    setSelected(id);
  }

  return (
    <div className={styles.screen}>
      <TitleBlock drawing="Escoger sala" caption="Planta del local" user={user} onSignOut={onSignOut} />
      <main className={styles.sheet}>
        <div className={styles.head}>
          <h1 id="rooms-title" className={styles.title}>
            Escoge tu sala
          </h1>
          <p className={styles.lead}>Cada sala tiene cuatro enigmas. Pulsa la sala que quieres jugar.</p>
          <a className={styles.mine} href="#/reservas">
            Mis reservas ›
          </a>
        </div>

        {game && (
          <p className={styles.notice}>
            <span>
              Tienes una partida en curso en <strong>{game.name}</strong>.
            </span>
            <a className={`${buttonStyles.button} ${buttonStyles.solid}`} href="#/partida">
              Volver a la partida
            </a>
          </p>
        )}

        <div className={styles.body} aria-live="polite" aria-busy={loading}>
          {error ? (
            <div className={`${styles.problem} ${styles.alert}`} role="alert">
              <p>No se han podido cargar las salas. {errorText(error)}</p>
              <Button onClick={reload}>Reintentar</Button>
            </div>
          ) : !maps ? (
            <p className={styles.status}>Cargando salas…</p>
          ) : maps.length === 0 ? (
            <div className={styles.problem}>
              <p>Todavía no hay salas. Vuelve a mirar más tarde.</p>
            </div>
          ) : (
            <Plan maps={maps} selected={selected} onPick={pick} />
          )}
        </div>
      </main>
    </div>
  );
}

interface PlanProps {
  maps: PlayMap[];
  selected: string | null;
  onPick: (id: string) => void;
}

/** La planta con las salas y, debajo, la sala escogida */
function Plan({ maps, selected, onPick }: PlanProps) {
  const open = maps.filter((m) => m.is_active).length;
  const freeNow = maps.filter((m) => canPlayNow(m.state_now)).length;
  const index = maps.findIndex((m) => m.id_map === selected && m.is_active);
  const chosen = index >= 0 ? maps[index] : undefined;

  return (
    <>
      <section className={styles.plan} aria-labelledby="rooms-title">
        <Walls count={maps.length}>
          {maps.map((map, i) => (
            <Room key={map.id_map} map={map} n={i + 1} selected={map.id_map === chosen?.id_map} onPick={onPick} />
          ))}
        </Walls>
        <div className={styles.planFoot}>
          {maps.length} {maps.length === 1 ? 'sala' : 'salas'} · {open} {open === 1 ? 'abierta' : 'abiertas'} ·{' '}
          {freeNow} {freeNow === 1 ? 'libre' : 'libres'} ahora
        </div>
      </section>

      <div className={styles.summary} aria-live="polite">
        {chosen ? (
          <div className={styles.summaryRow} style={zoneStyle(index + 1)}>
            <p className={styles.summaryText}>
              <span className={styles.swatch} aria-hidden />
              <span className="label">{roomCode(index + 1)}</span>
              <strong>{chosen.name}</strong>
              <span className={styles.summaryNote}>
                {canPlayNow(chosen.state_now) ? 'Puedes jugar ahora o reservar.' : 'Puedes reservar otra hora.'}
              </span>
            </p>
            <a className={`${buttonStyles.button} ${buttonStyles.solid}`} href={`#/salas/${chosen.id_map}`}>
              {canPlayNow(chosen.state_now) ? 'Jugar o reservar' : 'Reservar'}
            </a>
          </div>
        ) : (
          <p className={styles.summaryEmpty}>Aún no has escogido sala.</p>
        )}
      </div>
    </>
  );
}

interface RoomProps {
  map: PlayMap;
  n: number;
  selected: boolean;
  onPick: (id: string) => void;
}

/** Una sala: el recinto entero es el botón para escogerla */
function Room({ map, n, selected, onPick }: RoomProps) {
  const closed = !map.is_active;
  return (
    <button
      type="button"
      className={`${planStyles.room} ${styles.room}`}
      style={zoneStyle(n)}
      aria-pressed={selected}
      data-closed={closed || undefined}
      disabled={closed}
      onClick={() => onPick(map.id_map)}
    >
      <span className={planStyles.name}>
        <RoomTag n={n} />
        <span>{map.name}</span>
      </span>
      <RoomFacts map={map} />
      <span className={styles.now} data-state={map.state_now}>
        {closed ? 'Cerrada · no admite reservas' : STATE_NOW_LABEL[map.state_now]}
      </span>
      <span className={styles.pick}>
        {!closed && <span className={styles.pickLabel}>{selected ? 'Escogida' : 'Escoger esta sala'}</span>}
      </span>
      <Door />
    </button>
  );
}
