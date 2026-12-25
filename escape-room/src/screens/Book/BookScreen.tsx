import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { useState } from 'react';
import { RoomTag } from '../../components/plan/Plan';
import { zoneStyle } from '../../utils/zones';
import { RoomFacts } from '../../components/RoomFacts';
import { TitleBlock } from '../../components/TitleBlock';
import { Button } from '../../components/ui/Button';
import { DateField, TextField } from '../../components/ui/Fields';
import { useQuery } from '../../hooks/useQuery';
import { getCurrentGame, getMaps, getSlots, playNow, reserve } from '../../services/playService';
import type { CurrentGame, PlayMap, Reservation, Slot, User } from '../../types/models';
import { errorText, formatLongDate, roomCode, toDateInput } from '../../utils/format';
import { canPlayNow, STATE_NOW_LABEL } from '../../utils/rooms';
import styles from './BookScreen.module.css';

interface BookScreenProps {
  user: User;
  idMap: string;
  onSignOut: () => void;
  /** La partida ha empezado: ir a la pantalla de la cuenta atrás */
  onPlaying: () => void;
}

/** Días hacia delante que se pueden reservar (el back aplica el mismo límite) */
const DAYS_AHEAD = 60;

/** Cada cuánto se vuelve a pedir el estado (otro equipo empieza a jugar o reserva mientras miras) */
const POLL_MS = 3000;

/** Reservar o jugar ahora en la sala escogida */
export function BookScreen({ user, idMap, onSignOut, onPlaying }: BookScreenProps) {
  const maps = useQuery(getMaps, [], POLL_MS);
  const game = useQuery(getCurrentGame, [], POLL_MS);
  const [team, setTeam] = useState('');

  const index = maps.data?.findIndex((m) => m.id_map === idMap) ?? -1;
  const map = index >= 0 ? maps.data![index] : undefined;
  const n = index + 1;

  return (
    <div className={styles.screen}>
      <TitleBlock drawing="Reservar o jugar" caption={map?.name ?? 'Sala'} user={user} onSignOut={onSignOut} />
      <main className={styles.sheet}>
        <a className={styles.back} href="#/salas">
          ‹ Volver a las salas
        </a>

        {maps.error ? (
          <div className={styles.problem} role="alert">
            <p>No se ha podido cargar la sala. {errorText(maps.error)}</p>
            <Button onClick={maps.reload}>Reintentar</Button>
          </div>
        ) : !maps.data ? (
          <p className={styles.status}>Cargando sala…</p>
        ) : !map ? (
          <div className={styles.problem}>
            <p>Esa sala no existe.</p>
          </div>
        ) : (
          <div className={styles.content} style={zoneStyle(n)}>
            <div className={styles.head}>
              <h1 className={styles.title}>
                <RoomTag n={n} />
                <span>{map.name}</span>
              </h1>
              <span className="label">{roomCode(n)}</span>
            </div>
            <RoomFacts map={map} />

            <div className={styles.team}>
              <TextField
                label="Nombre del equipo"
                value={team}
                onChange={setTeam}
                placeholder={user.name}
                description="Opcional. Si lo dejas vacío, la sala aparece con tu nombre."
              />
            </div>

            <div className={styles.panels}>
              <PlayNowPanel
                map={map}
                team={team}
                game={game.data ?? null}
                onPlaying={onPlaying}
                onConflict={() => {
                  maps.reload();
                  game.reload();
                }}
              />
              <ReservePanel map={map} team={team} primary={!canPlayNow(map.state_now) || !!game.data} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

/* ───────────── Jugar ahora ───────────── */

interface PlayNowPanelProps {
  map: PlayMap;
  team: string;
  game: CurrentGame | null;
  onPlaying: () => void;
  /** El servidor dijo que no (otro equipo se adelantó): recargar el estado */
  onConflict: () => void;
}

const PLAY_NOTE: Record<PlayMap['state_now'], string> = {
  free: 'La sala está libre. La cuenta atrás empieza en cuanto pulses y la sala queda bloqueada para los demás.',
  mine: 'Tu reserva es a esta hora: puedes empezar ya.',
  playing: 'Hay un equipo jugando. Prueba más tarde o reserva otra hora.',
  reserved: 'Hay un equipo con reserva a esta hora. Reserva otra hora.',
  closed: 'La sala está cerrada.',
};

function PlayNowPanel({ map, team, game, onPlaying, onConflict }: PlayNowPanelProps) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const available = canPlayNow(map.state_now) && !game;

  async function start() {
    setSending(true);
    setError(null);
    try {
      await playNow({ id_map: map.id_map, team: team.trim() });
      onPlaying();
    } catch (e) {
      setError(errorText(e));
      setSending(false);
      onConflict();
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="play-title">
      <h2 id="play-title" className={styles.panelHead}>
        Jugar ahora
      </h2>
      <div className={styles.panelBody}>
        <p className={styles.state} data-available={available || undefined}>
          {STATE_NOW_LABEL[map.state_now]}
        </p>
        {game ? (
          <p className={styles.note}>
            Ya tienes una partida en curso en <strong>{game.name}</strong>. <a href="#/partida">Volver a la partida</a>
          </p>
        ) : (
          <p className={styles.note}>{PLAY_NOTE[map.state_now]}</p>
        )}
        <dl className={styles.timeRow}>
          <dt className="label">Cuenta atrás</dt>
          <dd>{map.time_limit} min</dd>
        </dl>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <Button variant="solid" className={styles.action} disabled={!available || sending} onClick={start}>
          {sending ? 'Empezando…' : 'Jugar ahora'}
        </Button>
      </div>
    </section>
  );
}

/* ───────────── Reservar ───────────── */

interface ReservePanelProps {
  map: PlayMap;
  team: string;
  /** Es la acción principal (no se puede jugar ahora) */
  primary: boolean;
}

function ReservePanel({ map, team, primary }: ReservePanelProps) {
  const today = new Date();
  const maxDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() + DAYS_AHEAD);
  const [date, setDate] = useState(() => toDateInput(today));
  const [slot, setSlot] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Reservation | null>(null);

  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= toDateInput(today) && date <= toDateInput(maxDay);
  const slots = useQuery(
    () => (validDate ? getSlots(map.id_map, date) : Promise.resolve(null)),
    [map.id_map, date],
    POLL_MS,
  );
  const chosen = slots.data?.slots.find((s) => s.reserve_at === slot && s.state === 'free');

  // Otro equipo reservó la sesión escogida mientras mirabas: se quita y se avisa (el día y el equipo se quedan)
  if (slot !== null && slots.data?.slots.some((s) => s.reserve_at === slot && s.state !== 'free')) {
    setSlot(null);
    setError('Esa sesión se acaba de reservar. Escoge otra.');
  }

  function changeDate(next: string) {
    setDate(next);
    setSlot(null);
    setError(null);
  }

  async function submit() {
    if (!chosen) return;
    setSending(true);
    setError(null);
    try {
      setDone(await reserve({ id_map: map.id_map, reserve_at: chosen.reserve_at, team: team.trim() }));
      setSlot(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
      slots.reload();
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="reserve-title">
      <h2 id="reserve-title" className={styles.panelHead}>
        Reservar
      </h2>
      <div className={styles.panelBody}>
        {done && (
          <p className={styles.done} role="status">
            <strong>Reserva hecha.</strong> {formatLongDate(new Date(done.reserve_at))} a las{' '}
            {hourLabel(new Date(done.reserve_at).getHours())} en {map.name}. <a href="#/reservas">Ver mis reservas</a>
          </p>
        )}
        {!map.is_active ? (
          <p className={styles.note}>La sala está cerrada y no admite reservas.</p>
        ) : (
          <>
            <DateField
              label="Día"
              value={date}
              onChange={changeDate}
              min={toDateInput(today)}
              max={toDateInput(maxDay)}
            />
            <div className={styles.slotsField}>
              <span className="label" id="slots-label">
                Sesión
              </span>
              {!validDate ? (
                <p className={styles.note}>Escoge un día entre hoy y dentro de {DAYS_AHEAD} días.</p>
              ) : slots.error ? (
                <p className={styles.error}>No se han podido cargar las sesiones. {errorText(slots.error)}</p>
              ) : !slots.data ? (
                <p className={styles.note}>Cargando sesiones…</p>
              ) : (
                <SlotPicker slots={slots.data.slots} value={slot} onChange={setSlot} />
              )}
            </div>
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
            <Button
              variant={primary ? 'solid' : 'line'}
              className={styles.action}
              disabled={!chosen || sending}
              onClick={submit}
            >
              {sending ? 'Reservando…' : chosen ? `Reservar a las ${hourLabel(chosen.hour)}` : 'Escoge una sesión'}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;
const SLOT_STATE: Record<Slot['state'], string> = { free: 'Libre', taken: 'Reservada', past: 'Pasada' };

/** Las sesiones del día como casillas contiguas; solo las libres se pueden escoger */
function SlotPicker({
  slots,
  value,
  onChange,
}: {
  slots: Slot[];
  value: string | null;
  onChange: (v: string) => void;
}) {
  return (
    <>
      <ToggleGroup
        aria-labelledby="slots-label"
        className={styles.slots}
        value={value ? [value] : []}
        onValueChange={(next) => next[0] && onChange(next[0])}
      >
        {slots.map((s) => (
          <Toggle
            key={s.reserve_at}
            value={s.reserve_at}
            disabled={s.state !== 'free'}
            className={styles.slot}
            data-slot={s.state}
            aria-label={`${hourLabel(s.hour)}, ${SLOT_STATE[s.state].toLowerCase()}`}
          >
            <span className={styles.slotHour}>{hourLabel(s.hour)}</span>
            <span className={styles.slotState}>{SLOT_STATE[s.state]}</span>
          </Toggle>
        ))}
      </ToggleGroup>
      {slots.every((s) => s.state !== 'free') && (
        <p className={styles.note}>No quedan sesiones libres este día. Prueba otro.</p>
      )}
    </>
  );
}
