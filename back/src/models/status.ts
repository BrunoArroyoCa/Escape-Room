export const PARTIDA = {
  in_progress: "in_progress",
  completed: "completed",
  //El equipo la dejó a medias
  abandoned: "abandoned",
  //Se acabó el tiempo límite sin salir
  timeout: "timeout",
  //Se cortó porque empezó la reserva de otro equipo en la sala
  interrupted: "interrupted",
} as const;

//Partidas terminadas sin salir (todas cuentan como no completadas en las estadísticas)
export const PARTIDA_SIN_SALIR = [PARTIDA.abandoned, PARTIDA.timeout, PARTIDA.interrupted];

export const RESERVAS = {
  pending: "pending",
  confirmed: "confirmed",
  cancelled: "cancelled",
  completed: "completed",
} as const;
