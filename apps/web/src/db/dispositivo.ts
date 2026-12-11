import { db } from "./db";

/** Evita mezclar datos de dos comercios en el mismo navegador.
 *  Devuelve un mensaje de error si no se puede cambiar de comercio, o null si todo está bien. */
export async function vincularComercio(comercio_id: string): Promise<string | null> {
  const actual = (await db.meta.get("comercio_id"))?.valor as string | undefined;
  if (actual === comercio_id) return null;
  const pendientes = await db.outbox.count();
  if (actual && pendientes > 0)
    return `Este dispositivo tiene ${pendientes} operaciones sin sincronizar de otro comercio. Ingresá con esa cuenta, esperá a que se sincronice y recién ahí cambiá de cuenta.`;
  if (!actual && pendientes > 0) { await db.meta.put({ clave: "comercio_id", valor: comercio_id }); return null; } // instalación previa: se asume la misma cuenta
  await db.transaction("rw", db.tables, async () => { for (const t of db.tables) await t.clear(); });
  await db.meta.put({ clave: "comercio_id", valor: comercio_id });
  return null;
}
