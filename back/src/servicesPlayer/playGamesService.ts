import {
  abandonarPartidaJugador,
  cerrarPartidasCaducadas,
  cortesDePartidas,
  empezarPartidaAhora,
  partidaEnCursoDeUsuario,
  pistaDePregunta,
  preguntasDePartida,
  responderPregunta,
  salirDePartida,
} from "../repositoryPlayer/repositoryPlayer.ts";
import { finEfectivo } from "../models/tiempoPartida.ts";
import { BadRequestError, ConflictError } from "../servicesCompany/errors.ts";
import { nombreDeEquipo } from "./playReservationsService.ts";

//Partidas del jugador

//GET /play/games/current: la partida en curso del usuario, o null.
//Manda la hora del servidor para que la cuenta atrás no dependa del reloj del navegador,
//y los datos para calcularla igual que el panel: pausas y corte por la siguiente reserva
export async function partidaActual(idUser: string) {
  const now = new Date();
  await cerrarPartidasCaducadas(now);
  const p = await partidaEnCursoDeUsuario(idUser);
  if (!p) return null;
  const corte = (await cortesDePartidas([p])).get(p.id_game) ?? null;
  return {
    id_game: p.id_game,
    id_map: p.id_map,
    name: p.name,
    team: p.team,
    time_limit: p.time_limit,
    progress: p.progress,
    started_at: p.started_at,
    //Pausa puesta desde el panel (null = el reloj corre)
    paused_at: p.paused_at,
    paused_seconds: p.paused_seconds,
    //Hora de la siguiente reserva de otro equipo: a esa hora la partida se corta
    cut_at: corte,
    //Fin real en este momento (en pausa, se aleja mientras dure)
    ends_at: finEfectivo(p, corte, now),
    server_time: now,
  };
}

//POST /play/games: "Jugar ahora". Bloquea la sala y empieza la cuenta atrás
export async function jugarAhora(idUser: string, idMap: string, team: unknown) {
  const now = new Date();
  await cerrarPartidasCaducadas(now);
  const resultado = await empezarPartidaAhora(idUser, idMap, nombreDeEquipo(team), now);
  if (!resultado.ok) throw new ConflictError(resultado.motivo);
  return await partidaActual(idUser);
}

//POST /play/games/:id/abandon: libera la sala. null si no es una partida tuya en curso
export async function abandonarPartida(idUser: string, idGame: string) {
  return (await abandonarPartidaJugador(idUser, idGame, new Date())) ? { ok: true } : null;
}

//GET /play/games/:id/puzzles: las 4 preguntas (título y enunciado), sin soluciones
//ni pistas. null si no es una partida tuya en curso
export async function preguntasDeMiPartida(idUser: string, idGame: string) {
  await cerrarPartidasCaducadas(new Date());
  return await preguntasDePartida(idUser, idGame);
}

//POST /play/games/:id/puzzles/:index/hint: la pista de una pregunta.
//(Pendiente: decidir si pedir pista cuesta puntos y registrarlo)
export async function pedirPista(idUser: string, idGame: string, index: number) {
  await cerrarPartidasCaducadas(new Date());
  const fila = await pistaDePregunta(idUser, idGame, index);
  if (!fila) return null;
  return { index, hint: fila.hint ?? "Esta pregunta no tiene pista." };
}

//POST /play/games/:id/puzzles/:index/answer: comprueba la respuesta en el servidor.
//Correcta: el dígito del código de salida y de dónde sale. Incorrecta: solo { correct: false }.
//null si no es una partida tuya en curso o la pregunta no existe
export async function responder(idUser: string, idGame: string, index: number, answer: unknown) {
  if (typeof answer !== "string" || !answer.trim()) throw new BadRequestError("Falta la respuesta.");
  if (answer.length > 255) throw new BadRequestError("La respuesta es demasiado larga.");
  await cerrarPartidasCaducadas(new Date());
  const r = await responderPregunta(idUser, idGame, index, answer);
  if (r.estado === "no_encontrada") return null;
  if (r.estado === "pausa") throw new ConflictError("La partida está en pausa.");
  if (r.estado === "incorrecta") return { index, correct: false };
  return { index, correct: true, digit: r.digit, digit_label: r.digit_label, solved: r.solved, progress: r.progress };
}

//POST /play/games/:id/exit: la puerta de salida. El servidor comprueba que estén
//resueltas todas las preguntas y el código; si todo está bien la partida termina
//como `completed`. Código incorrecto: { completed: false } y la partida sigue
export async function salir(idUser: string, idGame: string, code: unknown) {
  if (typeof code !== "string" || !/^\d{1,10}$/.test(code)) throw new BadRequestError("El código son solo números.");
  const now = new Date();
  await cerrarPartidasCaducadas(now);
  const r = await salirDePartida(idUser, idGame, code, now);
  if (r.estado === "no_encontrada") return null;
  if (r.estado === "pausa") throw new ConflictError("La partida está en pausa.");
  if (r.estado === "incompleta") {
    throw new ConflictError(
      r.faltan === 1 ? "Falta 1 pregunta por resolver." : `Faltan ${r.faltan} preguntas por resolver.`,
    );
  }
  if (r.estado === "codigo_incorrecto") return { completed: false };
  const jugados = Math.round((r.ended_at.getTime() - r.started_at.getTime()) / 1000) - r.paused_seconds;
  return { completed: true, ended_at: r.ended_at, played_seconds: Math.max(0, jugados) };
}
