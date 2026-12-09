import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  pool: Pool | undefined;
};

const pool =
  globalForDb.pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    keepAlive: true,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    max: 10,
  });

// Boştaki bir bağlantı koparsa (Postgres yeniden başlar / idle timeout) süreç
// çökmesin: hatayı logla, havuz yeni bağlantıyı kendisi açar.
pool.on("error", (err) => {
  console.error("[pg pool] beklenmedik boşta bağlantı hatası:", err.message);
});

if (process.env.NODE_ENV !== "production") {
  globalForDb.pool = pool;
}

export const db = drizzle(pool, { schema });
export { schema };
