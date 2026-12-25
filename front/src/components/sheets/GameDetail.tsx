import { useState } from 'react';
import { useNow } from '../../hooks/useNow';
import { pauseGame, resumeGame } from '../../services/adminService';
import type { GameWithDetails } from '../../types/models';
import {
  errorText,
  formatDateTime,
  formatDuration,
  formatNumber,
  formatTime,
  minutesBetween,
  puzzlesSolved,
} from '../../utils/format';
import { gameClock } from '../../utils/gameClock';
import { roomCode } from '../../utils/zones';
import { PuzzleCells } from '../plan/PuzzleCells';
import { Button } from '../ui/Button';
import { useToast } from '../ui/useToast';
import styles from './Editors.module.css';

interface GameDetailProps {
  game: GameWithDetails;
  onEditRoom: (mapId: string) => void;
}

const statusText = {
  in_progress: 'En juego',
  completed: 'Completada',
  abandoned: 'Abandonada',
  timeout: 'Sin tiempo',
  interrupted: 'Cortada por reserva',
} as const;

/** Detalle de una partida (GET /admin/games/{id}): puntuación final y tiempo */
export function GameDetail({ game, onEditRoom }: GameDetailProps) {
  const now = useNow(1000);
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const live = game.status === 'in_progress';
  const clock = live ? gameClock(game, now) : null;
  // En juego: tiempo jugado sin contar las pausas
  const elapsedMin = clock ? clock.played / 60 : minutesBetween(game.started_at, game.ended_at!);
  const solved = puzzlesSolved(game.progress);
  const paused = clock?.paused ?? false;

  async function togglePause() {
    setSending(true);
    try {
      await (paused ? resumeGame(game.id_game) : pauseGame(game.id_game));
      toast.add({
        title: paused ? 'Partida reanudada' : 'Partida en pausa',
        description: paused ? 'El reloj vuelve a correr' : 'El reloj está parado; el tiempo en pausa no cuenta',
      });
    } catch (e) {
      toast.add({ title: paused ? 'No se ha reanudado' : 'No se ha pausado', description: errorText(e) });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={styles.editor}>
      <div className={styles.score}>
        <span className="label">{live ? 'Puntuación actual' : 'Puntuación final'}</span>
        <strong>
          {formatNumber(game.score)}
          <small> / {formatNumber(game.map.max_score)} pts</small>
        </strong>
        <span className={styles.scoreState} data-status={game.status}>
          {paused ? 'En pausa' : statusText[game.status]}
        </span>
      </div>

      <dl className={styles.facts}>
        <div>
          <dt className="label">{live ? 'Tiempo jugado' : 'Tiempo total'}</dt>
          <dd>
            {live ? formatDuration(elapsedMin * 60) : `${Math.round(elapsedMin)} min`}
            <span> de {game.map.time_limit} min</span>
          </dd>
        </div>
        <div>
          <dt className="label">Puzzles</dt>
          <dd>
            {solved}
            <span> de 4</span>
          </dd>
        </div>
        <div>
          <dt className="label">Inicio</dt>
          <dd>{formatDateTime(game.started_at)}</dd>
        </div>
        <div>
          <dt className="label">Fin</dt>
          <dd>{game.ended_at ? formatDateTime(game.ended_at) : 'En curso'}</dd>
        </div>
        <div>
          <dt className="label">Jugador</dt>
          <dd>
            {game.user.name}
            <span> {game.user.email}</span>
          </dd>
        </div>
        <div>
          <dt className="label">Sala</dt>
          <dd>
            {game.map.name}
            <span> {roomCode(game.id_map)} · dificultad {game.map.difficulty}/5</span>
          </dd>
        </div>
      </dl>

      {clock?.cutFirst && game.cut_at && (
        <p className={styles.notice}>
          La sala tiene otra reserva a las <strong>{formatTime(game.cut_at)}</strong>: a esa hora la partida se corta y
          queda como abandonada.
        </p>
      )}

      <PuzzleCells progress={game.progress} live={live} />

      <div className={styles.actions}>
        <Button onClick={() => onEditRoom(game.id_map)}>Editar esta sala</Button>
        {live && (
          <Button variant="solid" onClick={togglePause} disabled={sending}>
            {sending ? (paused ? 'Reanudando…' : 'Pausando…') : paused ? 'Reanudar partida' : 'Pausar partida'}
          </Button>
        )}
      </div>
    </div>
  );
}
