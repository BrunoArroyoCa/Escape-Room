import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { RoomTag } from '../../components/plan/Plan';
import { Button } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import buttonStyles from '../../components/ui/Button.module.css';
import { useNow } from '../../hooks/useNow';
import { useQuery } from '../../hooks/useQuery';
import { answerPuzzle, exitGame, getHint, getPuzzles } from '../../services/playService';
import { EXIT_INDEX, type PuzzleState, type RoomSceneHandle } from '../../three/serverRoom';
import type { LiveGame, Puzzle } from '../../types/models';
import { errorText, formatDuration } from '../../utils/format';
import { gameClock } from '../../utils/gameClock';
import { zoneColor } from '../../utils/zones';
import { Abandon } from './Abandon';
import styles from './Room3D.module.css';
import { SCENES } from './scenes';

const URGENT_SECONDS = 10 * 60;
const pad = (i: number) => String(i).padStart(2, '0');
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/** Pregunta resuelta: su dígito del código de salida y de dónde sale */
interface Solved {
  digit: number | null;
  label: string | null;
}

/** La partida terminó por la puerta de salida */
export interface Escape {
  played_seconds: number;
  /** Hora (del navegador) a la que se abrió: el reloj se queda ahí */
  at: number;
}

interface Room3DProps {
  game: LiveGame;
  /** Número de la sala (su color); 0 mientras llegan las salas */
  n: number;
  onEnded: () => void;
  /** Ya salieron por la puerta (la partida está terminada en el servidor) */
  escaped: Escape | null;
  onEscaped: (escape: Escape) => void;
}

/** La sala en 3D: se recorre girando 360°, cada objeto se maneja y su respuesta se comprueba en el servidor */
export function Room3D({ game, n, onEnded, escaped, onEscaped }: Room3DProps) {
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<RoomSceneHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  // Lo que cada objeto tiene puesto, las pistas ya pedidas y lo resuelto en esta visita
  const [states, setStates] = useState<Record<number, PuzzleState>>({});
  const [hints, setHints] = useState<Record<number, string>>({});
  const [answered, setAnswered] = useState<Record<number, Solved>>({});
  const [exitError, setExitError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  // La pantalla final sale cuando la puerta ha terminado de abrirse
  const [showWin, setShowWin] = useState(false);
  const puzzles = useQuery(() => getPuzzles(game.id_game), [game.id_game]);

  const now = useNow(1000);
  const { remaining, paused, cutFirst } = gameClock(game, escaped ? escaped.at : now);
  const timeUp = !escaped && remaining <= 0;
  const urgent = !escaped && !timeUp && !paused && remaining < URGENT_SECONDS;
  const blocked = paused || timeUp || Boolean(escaped);

  const room = SCENES[game.name as keyof typeof SCENES];
  const solvedOf = useCallback(
    (p: Puzzle): Solved | null => answered[p.index] ?? (p.solved ? { digit: p.digit, label: p.digit_label } : null),
    [answered],
  );

  // La escena se crea una vez: el teclado 3D llama siempre a la versión actual
  const onExit = useEffectEvent((code: string) => tryExit(code));

  // La escena se crea una vez por sala; el color de la zona sale de las variables del tema
  useEffect(() => {
    if (!stage.current || !room) return;
    const accent = getComputedStyle(document.documentElement)
      .getPropertyValue(zoneColor(n || 4).slice(4, -1))
      .trim();
    try {
      const handle = room.create(stage.current, {
        accent: accent || '#9e640c',
        onSelect: setSelected,
        onState: (index, state) => {
          setStates((prev) => ({ ...prev, [index]: state }));
          // Al marcar otra vez en el teclado se quita el aviso de código incorrecto
          if (index === EXIT_INDEX && state.display !== '_ _ _ _') setExitError(null);
        },
        onExit: (code) => onExit(code),
      });
      scene.current = handle;
      return () => {
        handle.dispose();
        scene.current = null;
      };
    } catch {
      // Sin WebGL: las preguntas siguen a mano con los botones de abajo. El fallo llega del
      // sistema externo (WebGL) al crear la escena, así que se guarda aquí
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true);
    }
  }, [room, n]);

  useEffect(() => scene.current?.setPaused(blocked), [blocked]);
  // Al salir, la cámara se queda mirando la puerta mientras se abre
  useEffect(() => scene.current?.focus(escaped ? EXIT_INDEX : blocked ? null : selected), [selected, blocked, escaped]);
  // Las resueltas (al cargar o al acertar) quedan bloqueadas en la escena con su dígito
  useEffect(() => {
    for (const p of puzzles.data ?? []) {
      const solved = solvedOf(p);
      if (solved) scene.current?.setSolved(p.index, solved.digit);
    }
  }, [puzzles.data, solvedOf]);

  // Escape cierra la pregunta y vuelve a la vista general
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Manda la respuesta: true si es correcta */
  async function check(index: number, answer: string) {
    const result = await answerPuzzle(game.id_game, index, answer);
    if (result.correct) {
      setAnswered((prev) => ({ ...prev, [index]: { digit: result.digit, label: result.digit_label } }));
    } else {
      scene.current?.flashWrong(index);
    }
    return result.correct;
  }

  /** Puerta de salida: el servidor comprueba que estén todas resueltas y el código */
  async function tryExit(code: string) {
    if (opening || escaped) return;
    setOpening(true);
    setExitError(null);
    try {
      const result = await exitGame(game.id_game, code);
      if (result.completed) {
        onEscaped({ played_seconds: result.played_seconds, at: Date.now() });
      } else {
        scene.current?.flashWrong(EXIT_INDEX);
        setExitError('Código incorrecto. Revisa los dígitos de cada objeto y su orden.');
      }
    } catch (e) {
      setExitError(errorText(e));
    } finally {
      setOpening(false);
    }
  }

  async function askHint(index: number) {
    const { hint } = await getHint(game.id_game, index);
    setHints((prev) => ({ ...prev, [index]: hint }));
  }

  const list = puzzles.data ?? [];
  const puzzle = list.find((p) => p.index === selected) ?? null;
  const code = [1, 2, 3, 4].map((i) => {
    const p = list.find((q) => q.index === i);
    return p ? solvedOf(p) : null;
  });
  const solvedCount = code.filter(Boolean).length;
  const allSolved = list.length > 0 && solvedCount === list.length;

  // La puerta: roja hasta tener todo resuelto, ámbar lista para el código, verde abierta
  useEffect(() => scene.current?.setDoor(escaped ? 'open' : allSolved ? 'ready' : 'locked'), [escaped, allSolved]);
  useEffect(() => {
    if (!escaped) return;
    const id = setTimeout(() => setShowWin(true), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1900);
    return () => clearTimeout(id);
  }, [escaped]);

  const cutNote = cutFirst && game.cut_at ? `Reserva a las ${hhmm(game.cut_at)}` : null;

  return (
    <div
      className={styles.room}
      data-open={(puzzle && !blocked) || undefined}
      style={{ '--zone': zoneColor(n || 4) } as React.CSSProperties}
    >
      <div ref={stage} className={styles.stage} aria-label={`Sala 3D de ${game.name}`} role="img" />
      {failed && (
        <p className={styles.noGl} role="alert">
          Tu navegador no puede mostrar la sala en 3D, así que los objetos no se pueden manejar.
        </p>
      )}

      {/* Placa de la partida: sala, equipo, reloj y código de salida */}
      <section className={styles.plate} aria-label="Partida">
        <span className={styles.name}>
          {n > 0 && <RoomTag n={n} />}
          <span>{game.name}</span>
        </span>
        <span className={styles.team}>{game.team ?? 'Tu equipo'}</span>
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
        <div className={styles.code}>
          <span className={styles.codeLabel}>
            Código de salida · {solvedCount === 4 ? 'completo' : `${solvedCount} de 4`}
          </span>
          <ol className={styles.codeCells} aria-label="Dígitos conseguidos">
            {code.map((c, i) => (
              <li key={i} className={styles.codeCell} data-found={c ? true : undefined}>
                {c ? (c.digit ?? '✓') : <span className={styles.srOnly}>sin resolver</span>}
              </li>
            ))}
          </ol>
        </div>
        {!timeUp && !escaped && <Abandon idGame={game.id_game} onEnded={onEnded} />}
      </section>

      {/* Puerta de salida */}
      {selected === EXIT_INDEX && !blocked && (
        <ExitSheet
          state={states[EXIT_INDEX]}
          solvedCount={solvedCount}
          allSolved={allSolved}
          opening={opening}
          error={exitError}
          canPlay={!failed}
          onOpen={(c) => tryExit(c)}
          onClear={() => {
            setExitError(null);
            scene.current?.reset(EXIT_INDEX);
          }}
          onClose={() => setSelected(null)}
        />
      )}

      {/* Pregunta del objeto escogido */}
      {puzzle && !blocked && (
        <PuzzleSheet
          key={puzzle.index}
          puzzle={puzzle}
          howTo={room?.howTo[puzzle.index]}
          state={states[puzzle.index]}
          solved={solvedOf(puzzle)}
          hint={hints[puzzle.index]}
          canPlay={!failed}
          onCheck={(answer) => check(puzzle.index, answer)}
          onHint={() => askHint(puzzle.index)}
          onReset={() => scene.current?.reset(puzzle.index)}
          onClose={() => setSelected(null)}
        />
      )}

      {/* Los 4 objetos, también a mano (teclado, pantallas táctiles pequeñas) */}
      <nav className={styles.dock} aria-label="Objetos de la sala">
        {puzzles.error ? (
          <span className={styles.dockNote}>
            No se han podido cargar las preguntas. {errorText(puzzles.error)}{' '}
            <button type="button" className={styles.retry} onClick={puzzles.reload}>
              Reintentar
            </button>
          </span>
        ) : (
          <>
            <span className={styles.dockNote}>
              {failed ? 'Escoge un objeto' : 'Arrastra para girar · rueda para acercar · toca un objeto'}
            </span>
            <ol className={styles.objects}>
              {(puzzles.data ?? [1, 2, 3, 4].map((index) => ({ index, title: '…' }) as Puzzle)).map((p) => {
                const solved = puzzles.data ? solvedOf(p) : null;
                return (
                  <li key={p.index}>
                    <button
                      type="button"
                      className={styles.object}
                      aria-pressed={selected === p.index}
                      data-solved={solved ? true : undefined}
                      disabled={blocked || !puzzles.data}
                      onClick={() => setSelected(selected === p.index ? null : p.index)}
                    >
                      <span className={styles.objectNum}>{pad(p.index)}</span>
                      <span>{p.title}</span>
                      {solved && <span className={styles.srOnly}>, resuelto</span>}
                    </button>
                  </li>
                );
              })}
              <li>
                <button
                  type="button"
                  className={styles.object}
                  aria-pressed={selected === EXIT_INDEX}
                  data-solved={allSolved || undefined}
                  disabled={blocked}
                  onClick={() => setSelected(selected === EXIT_INDEX ? null : EXIT_INDEX)}
                >
                  <span className={styles.objectNum}>
                    <Icon name="door" size={16} />
                  </span>
                  <span>Salida</span>
                </button>
              </li>
            </ol>
            {selected !== null && !blocked && (
              <Button variant="bare" className={styles.overview} onClick={() => setSelected(null)}>
                Vista general
              </Button>
            )}
          </>
        )}
      </nav>

      {escaped && showWin && (
        <div className={styles.veil}>
          <div className={styles.veilCard} role="status">
            <span className={styles.winLabel}>Puerta abierta</span>
            <h1 className={styles.veilTitle}>Habéis escapado</h1>
            <p>
              {game.team ?? 'Tu equipo'} ha salido de {game.name} en{' '}
              <strong>{formatDuration(escaped.played_seconds)}</strong> de {game.time_limit} min. La partida queda
              registrada como terminada.
            </p>
            <a className={`${buttonStyles.button} ${buttonStyles.solid}`} href="#/salas">
              Volver a las salas
            </a>
          </div>
        </div>
      )}

      {blocked && !escaped && (
        <div className={styles.veil}>
          <div className={styles.veilCard} role="status">
            <h1 className={styles.veilTitle}>{timeUp ? 'Se acabó el tiempo' : 'Partida en pausa'}</h1>
            <p>
              {timeUp
                ? cutNote
                  ? 'Empieza la reserva de otro equipo: la sala pasa a ellos.'
                  : 'La sala vuelve a quedar libre para otros equipos.'
                : 'El personal ha parado el reloj. El tiempo en pausa no cuenta.'}
            </p>
            {timeUp && (
              <a className={`${buttonStyles.button} ${buttonStyles.solid}`} href="#/salas">
                Volver a las salas
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface PuzzleSheetProps {
  puzzle: Puzzle;
  howTo?: string;
  /** Lo que el objeto tiene puesto ahora */
  state?: PuzzleState;
  solved: Solved | null;
  hint?: string;
  /** Sin WebGL no hay objeto que manejar */
  canPlay: boolean;
  onCheck: (answer: string) => Promise<boolean>;
  onHint: () => Promise<void>;
  onReset: () => void;
  onClose: () => void;
}

/** Ficha de la pregunta: enunciado, lo que hay puesto en el objeto, comprobar y la pista */
function PuzzleSheet({ puzzle, howTo, state, solved, hint, canPlay, onCheck, onHint, onReset, onClose }: PuzzleSheetProps) {
  const [sending, setSending] = useState<'answer' | 'hint' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // La respuesta que se dio por mala: el aviso se va en cuanto el jugador cambia algo
  const [wrong, setWrong] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => titleRef.current?.focus(), []);

  async function run(kind: 'answer' | 'hint', fn: () => Promise<void>) {
    setSending(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(null);
    }
  }

  const answer = state?.answer ?? null;
  const showWrong = wrong !== null && wrong === answer;

  return (
    <aside className={styles.sheet} aria-labelledby="puzzle-title">
      <header className={styles.sheetHead}>
        <span className={styles.sheetNum}>Objeto {pad(puzzle.index)}</span>
        <Button variant="bare" className={styles.close} onClick={onClose} aria-label="Cerrar pregunta">
          Cerrar
        </Button>
      </header>
      <h2 id="puzzle-title" ref={titleRef} tabIndex={-1} className={styles.sheetTitle}>
        {puzzle.title}
      </h2>
      <p className={styles.question}>{puzzle.message}</p>

      {solved ? (
        <div className={styles.solvedBox} role="status">
          <span className={styles.solvedDigit}>{solved.digit ?? '✓'}</span>
          <span>
            <strong>Resuelta.</strong> {solved.label ? `${solved.label}: este es tu dígito del código.` : 'Dígito conseguido.'}
          </span>
        </div>
      ) : (
        canPlay && (
          <>
            {howTo && <p className={styles.howTo}>{howTo}</p>}
            <div className={styles.answer}>
              <span className={styles.answerLabel}>En el objeto</span>
              <output className={styles.answerValue} aria-live="polite">
                {state?.display ?? '…'}
              </output>
            </div>
            <div className={styles.actions}>
              <Button
                variant="solid"
                disabled={!answer || sending !== null}
                onClick={() =>
                  run('answer', async () => {
                    const ok = await onCheck(answer!);
                    setWrong(ok ? null : answer);
                  })
                }
              >
                {sending === 'answer' ? 'Comprobando…' : 'Comprobar'}
              </Button>
              <Button onClick={onReset} disabled={sending !== null}>
                Reiniciar
              </Button>
            </div>
            {showWrong && (
              <p className={styles.wrong} role="alert">
                No es la respuesta correcta. Cambia algo y vuelve a comprobar.
              </p>
            )}
          </>
        )
      )}

      {hint ? (
        <div className={styles.hint}>
          <span className={styles.hintLabel}>Pista</span>
          <p>{hint}</p>
        </div>
      ) : (
        puzzle.has_hint &&
        !solved && (
          <Button
            variant="bare"
            className={styles.hintButton}
            onClick={() => run('hint', onHint)}
            disabled={sending !== null}
          >
            {sending === 'hint' ? 'Pidiendo pista…' : 'Pedir pista'}
          </Button>
        )
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </aside>
  );
}

interface ExitSheetProps {
  state?: PuzzleState;
  solvedCount: number;
  allSolved: boolean;
  opening: boolean;
  error: string | null;
  canPlay: boolean;
  onOpen: (code: string) => void;
  onClear: () => void;
  onClose: () => void;
}

/** Ficha de la puerta de salida: el código se marca en el teclado de la puerta */
function ExitSheet({ state, solvedCount, allSolved, opening, error, canPlay, onOpen, onClear, onClose }: ExitSheetProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  const code = state?.answer ?? null;

  return (
    <aside className={styles.sheet} aria-labelledby="exit-title">
      <header className={styles.sheetHead}>
        <span className={styles.sheetNum}>Puerta de salida</span>
        <Button variant="bare" className={styles.close} onClick={onClose} aria-label="Cerrar puerta de salida">
          Cerrar
        </Button>
      </header>
      <h2 id="exit-title" ref={titleRef} tabIndex={-1} className={styles.sheetTitle}>
        {allSolved ? 'Marca el código' : 'La puerta está bloqueada'}
      </h2>
      <p className={styles.question}>
        {allSolved
          ? 'Tienes los 4 dígitos. Márcalos en el teclado de la puerta, en el orden de los objetos, y pulsa OK.'
          : `Resuelve los 4 objetos para conseguir el código. Llevas ${solvedCount} de 4.`}
      </p>
      {canPlay && (
        <>
          <div className={styles.answer}>
            <span className={styles.answerLabel}>En el teclado</span>
            <output className={styles.answerValue} aria-live="polite">
              {state?.display ?? '_ _ _ _'}
            </output>
          </div>
          <div className={styles.actions}>
            <Button variant="solid" disabled={!code || opening} onClick={() => code && onOpen(code)}>
              {opening ? 'Comprobando…' : 'Abrir la puerta'}
            </Button>
            <Button onClick={onClear} disabled={opening}>
              Borrar
            </Button>
          </div>
        </>
      )}
      {error && (
        <p className={styles.wrong} role="alert">
          {error}
        </p>
      )}
    </aside>
  );
}
