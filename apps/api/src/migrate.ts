// Aplica el esquema base (db/schema.sql) y luego db/migrations/*.sql, una sola vez cada uno.
// Se puede correr las veces que quieras: solo aplica lo que falta.
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";

const base = new URL("../db/schema.sql", import.meta.url);
const dir = new URL("../db/migrations/", import.meta.url);
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try {
  await c.query("CREATE TABLE IF NOT EXISTS _migraciones (nombre text PRIMARY KEY, aplicada_at timestamptz NOT NULL DEFAULT now())");
  const hechas = new Set((await c.query("SELECT nombre FROM _migraciones")).rows.map((r) => r.nombre as string));

  if (!hechas.has("000_schema.sql")) {
    const hayBase = (await c.query("SELECT to_regclass('public.comercios') AS t")).rows[0].t !== null;
    if (!hayBase) { await c.query(readFileSync(base, "utf8")); console.log("Esquema base creado."); }
    await c.query("INSERT INTO _migraciones (nombre) VALUES ('000_schema.sql')");
  }
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (hechas.has(f)) continue;
    await c.query("BEGIN");
    try {
      await c.query(readFileSync(new URL(f, dir), "utf8"));
      await c.query("INSERT INTO _migraciones (nombre) VALUES ($1)", [f]);
      await c.query("COMMIT");
      console.log("Migración aplicada:", f);
    } catch (e) { await c.query("ROLLBACK"); throw e; }
  }
  console.log("Base de datos al día.");
} finally { await c.end(); }
