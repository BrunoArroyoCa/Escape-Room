ALTER TABLE "game_table" ADD COLUMN "solved" integer[] DEFAULT '{}'::integer[] NOT NULL;--> statement-breakpoint
ALTER TABLE "puzzles_table" ADD COLUMN "digit" integer;--> statement-breakpoint
ALTER TABLE "puzzles_table" ADD COLUMN "digit_label" varchar(255);--> statement-breakpoint
UPDATE "puzzles_table" p SET "digit" = d.digit, "digit_label" = d.label
FROM "map_table" m, (VALUES
  ('El servidor caído', 1, 3, 'Interruptores encendidos'),
  ('El servidor caído', 2, 5, 'Combinaciones que encienden la luz'),
  ('El servidor caído', 3, 7, 'Latencia total (ms)'),
  ('El servidor caído', 4, 3, 'Máximo de discos a la vez en el tubo'),
  ('La estación perdida', 1, 6, 'Posición de Saturno'),
  ('La estación perdida', 2, 4, 'Posición de la Luna'),
  ('La estación perdida', 3, 7, 'Estrellas del Carro'),
  ('La estación perdida', 4, 9, 'Peso en la Luna (N)'),
  ('El laboratorio sellado', 1, 5, 'Átomos'),
  ('El laboratorio sellado', 2, 7, 'pH'),
  ('El laboratorio sellado', 3, 2, 'Muestra de cobre'),
  ('El laboratorio sellado', 4, 3, 'Capas')
) AS d(sala, idx, digit, label)
WHERE p."id_map" = m."id_map" AND m."name" = d.sala AND p."index1_4" = d.idx;
