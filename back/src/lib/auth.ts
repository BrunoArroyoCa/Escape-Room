import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { db } from "../../src/";
import * as schema from "../db/auth-schema.ts";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
		provider: 'pg', 
		schema, 
  }),
  emailAndPassword: {
    enabled: true,
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "player", 
        input: false
      },
    },
  },

  advanced: {
    database: {
      generateId: "uuid", 
    },
  },

  //Orígenes que pueden iniciar sesión, separados por comas en TRUSTED_ORIGINS (.env).
  //Sin la variable: el panel de empresa (front/, 5173) y la app del jugador (escape-room/, 5174)
  trustedOrigins: (process.env.TRUSTED_ORIGINS || "http://localhost:5173,http://localhost:5174")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
});
