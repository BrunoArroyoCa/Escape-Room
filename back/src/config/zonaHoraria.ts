//Zona horaria del local. Las sesiones (10, 12… h) y "hoy" se calculan con la hora local
//del servidor; si el back corre en un contenedor con UTC, las horas se desplazarían.
//Se fija aquí, antes de que se use ninguna fecha (index.ts importa este archivo el primero).
//Las fechas se guardan en UTC, así que cambiar la zona no altera los datos guardados.
process.env.TZ = process.env.ZONA_HORARIA || "Europe/Madrid";
