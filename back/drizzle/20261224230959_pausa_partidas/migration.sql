ALTER TABLE "game_table" ADD COLUMN "paused_at" timestamp;--> statement-breakpoint
ALTER TABLE "game_table" ADD COLUMN "paused_seconds" integer DEFAULT 0 NOT NULL;