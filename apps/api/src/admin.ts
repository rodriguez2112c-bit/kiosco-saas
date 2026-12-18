import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool, tx } from "./db.js";
import { autenticar, type Sesion } from "./auth.js";
import { GRACIA_DIAS } from "./cuenta.js";
import { esSuperadmin } from "./superadmin.js";
import { calcularEstado } from "./suscripcion.js";

const err = (status: number, msg: string) => Object.assign(new Error(msg), { statusCode: status });
const Id = z.object({ id: z.string().uuid() });

const SQL_FILAS = (where: string) => `
  SELECT c.id, c.nombre, c.codigo, c.plan, c.precio_mensual, c.vence_at, c.suspendido, c.suspendido_motivo, c.suspendido_at, c.notas, c.creado_at,
         o.nombre AS dueno, o.email AS dueno_email, o.ultimo_login_at,
         (SELECT count(*)::int FROM usuarios u WHERE u.comercio_id = c.id AND u.activo) AS usuarios,
         (SELECT count(*)::int FROM ventas v WHERE v.comercio_id = c.id AND v.estado = 'completada' AND v.creado_cliente_at > now() - interval '30 days') AS ventas_30d,
         (SELECT max(d.ultimo_sync_at) FROM dispositivos d WHERE d.comercio_id = c.id) AS ultima_sync
    FROM comercios c
    LEFT JOIN LATERAL (SELECT nombre, email, ultimo_login_at FROM usuarios WHERE comercio_id = c.id AND rol = 'dueno' ORDER BY creado_at LIMIT 1) o ON true
   ${where} ORDER BY c.creado_at DESC`;

async function filas(where = "", params: unknown[] = []) {
  const { rows } = await pool.query(SQL_FILAS(where), params);
  return rows.map((f) => ({ ...f, ...calcularEstado({ suspendido: f.suspendido, plan: f.plan, vence_at: f.vence_at, graciaDias: GRACIA_DIAS }), vence_at: f.vence_at }));
}
const log = (c: Pick<PoolClient, "query">, admin: string, comercio: string, accion: string, detalle: unknown) =>
  c.query("INSERT INTO admin_log (admin_id, comercio_id, accion, detalle) VALUES ($1,$2,$3,$4)", [admin, comercio, accion, JSON.stringify(detalle)]);

export async function adminRoutes(app: FastifyInstance) {
  app.addHook("onRequest", async (req) => {
    await autenticar(req);
    const u = (await pool.query("SELECT email, email_verificado FROM usuarios WHERE id=$1", [(req.user as Sesion).usuario_id])).rows[0];
    if (!esSuperadmin(u?.email, u?.email_verificado)) throw err(403, "Solo para administradores");
  });
  const quien = (req: { user: unknown }) => (req.user as Sesion).usuario_id;

  // ---------- Resumen ----------
  app.get("/admin/resumen", async () => {
    const todos = await filas();
    const n = (e: string) => todos.filter((f) => f.estado === e).length;
    const cobrado = (await pool.query("SELECT COALESCE(sum(monto),0)::bigint AS t FROM pagos_suscripcion WHERE creado_at >= date_trunc('month', now())")).rows[0].t;
    return {
      total: todos.length, activos: n("activo"), prueba: n("prueba"), gracia: n("gracia"), vencidos: n("vencido"), suspendidos: n("suspendido"),
      cobrado_mes: Number(cobrado),
      ingreso_mensual_estimado: todos.filter((f) => ["activo", "gracia"].includes(f.estado)).reduce((s, f) => s + Number(f.precio_mensual), 0),
      por_vencer: todos.filter((f) => !f.bloqueado && f.dias_restantes !== null && f.dias_restantes <= 7).length,
    };
  });

  // ---------- Listado y detalle ----------
  app.get("/admin/comercios", async (req) => {
    const q = z.object({ q: z.string().trim().optional(), estado: z.string().optional() }).parse(req.query);
    let r = await filas();
    if (q.q) { const t = q.q.toLowerCase(); r = r.filter((f) => [f.nombre, f.codigo, f.dueno, f.dueno_email].some((x) => String(x ?? "").toLowerCase().includes(t))); }
    if (q.estado) r = r.filter((f) => f.estado === q.estado);
    return r;
  });

  app.get("/admin/comercios/:id", async (req) => {
    const { id } = Id.parse(req.params);
    const [c] = await filas("WHERE c.id = $1", [id]);
    if (!c) throw err(404, "Comercio no encontrado");
    const [pagos, usuarios, bitacora] = await Promise.all([
      pool.query("SELECT id, monto, medio, meses, referencia, nota, periodo_desde, periodo_hasta, creado_at FROM pagos_suscripcion WHERE comercio_id=$1 ORDER BY creado_at DESC LIMIT 50", [id]),
      pool.query("SELECT id, nombre, rol, email, activo, ultimo_login_at FROM usuarios WHERE comercio_id=$1 ORDER BY rol, nombre", [id]),
      pool.query(`SELECT l.accion, l.detalle, l.creado_at, u.nombre AS admin FROM admin_log l LEFT JOIN usuarios u ON u.id = l.admin_id WHERE l.comercio_id=$1 ORDER BY l.creado_at DESC LIMIT 30`, [id]),
    ]);
    return { comercio: c, pagos: pagos.rows, usuarios: usuarios.rows, bitacora: bitacora.rows };
  });

  // ---------- Edición de datos comerciales ----------
  app.patch("/admin/comercios/:id", async (req) => {
    const { id } = Id.parse(req.params);
    const b = z.object({
      nombre: z.string().trim().min(2).max(80).optional(), plan: z.string().trim().min(2).max(30).optional(),
      precio_mensual: z.number().int().min(0).optional(), notas: z.string().max(500).nullable().optional(),
      vence_at: z.string().datetime({ offset: true }).nullable().optional(),   // null = sin vencimiento
    }).parse(req.body);
    const sets: string[] = []; const vals: unknown[] = [id];
    const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col}=$${vals.length}`); };
    if (b.nombre !== undefined) add("nombre", b.nombre);
    if (b.plan !== undefined) add("plan", b.plan);
    if (b.precio_mensual !== undefined) add("precio_mensual", b.precio_mensual);
    if (b.notas !== undefined) add("notas", b.notas);
    if (b.vence_at !== undefined) add("vence_at", b.vence_at);
    if (!sets.length) throw err(400, "No hay nada para cambiar");
    await tx(async (c) => {
      const antes = (await c.query("SELECT nombre, plan, precio_mensual, vence_at, notas FROM comercios WHERE id=$1 FOR UPDATE", [id])).rows[0];
      if (!antes) throw err(404, "Comercio no encontrado");
      await c.query(`UPDATE comercios SET ${sets.join(", ")} WHERE id=$1`, vals);
      await log(c, quien(req), id, "editar", { antes, cambios: b });
    });
    return { ok: true };
  });

  // ---------- Pagos (registro manual) ----------
  app.post("/admin/comercios/:id/pagos", async (req) => {
    const { id } = Id.parse(req.params);
    const b = z.object({
      monto: z.number().int().min(0), medio: z.enum(["transferencia", "efectivo", "mercadopago", "otro"]), meses: z.number().int().min(1).max(24),
      referencia: z.string().max(100).optional(), nota: z.string().max(300).optional(), reactivar: z.boolean().default(true),
    }).parse(req.body);
    return tx(async (c) => {
      const ant = (await c.query("SELECT vence_at FROM comercios WHERE id=$1 FOR UPDATE", [id])).rows[0];
      if (!ant) throw err(404, "Comercio no encontrado");
      // El período pago se suma a continuación del vencimiento actual (o desde hoy si ya venció)
      const up = await c.query(
        `UPDATE comercios SET
            vence_at = GREATEST(now(), COALESCE(vence_at, now())) + make_interval(months => $2),
            plan = CASE WHEN plan = 'prueba' THEN 'mensual' ELSE plan END,
            suspendido = CASE WHEN $3::boolean THEN false ELSE suspendido END,
            suspendido_motivo = CASE WHEN $3::boolean THEN NULL ELSE suspendido_motivo END,
            suspendido_at = CASE WHEN $3::boolean THEN NULL ELSE suspendido_at END
          WHERE id=$1 RETURNING vence_at`, [id, b.meses, b.reactivar]);
      await c.query(
        `INSERT INTO pagos_suscripcion (comercio_id, monto, medio, meses, referencia, nota, periodo_desde, periodo_hasta, registrado_por)
         VALUES ($1,$2,$3,$4,$5,$6, GREATEST(now(), COALESCE($7::timestamptz, now())), $8, $9)`,
        [id, b.monto, b.medio, b.meses, b.referencia ?? null, b.nota ?? null, ant.vence_at, up.rows[0].vence_at, quien(req)]);
      await log(c, quien(req), id, "pago", { monto: b.monto, medio: b.medio, meses: b.meses, referencia: b.referencia, reactivar: b.reactivar, nuevo_vencimiento: up.rows[0].vence_at });
      return { ok: true, vence_at: up.rows[0].vence_at };
    });
  });

  // ---------- Extensión de cortesía ----------
  app.post("/admin/comercios/:id/extender", async (req) => {
    const { id } = Id.parse(req.params);
    const b = z.object({ dias: z.number().int().min(1).max(365), nota: z.string().max(300).optional() }).parse(req.body);
    return tx(async (c) => {
      const up = await c.query("UPDATE comercios SET vence_at = GREATEST(now(), COALESCE(vence_at, now())) + make_interval(days => $2) WHERE id=$1 RETURNING vence_at", [id, b.dias]);
      if (!up.rowCount) throw err(404, "Comercio no encontrado");
      await log(c, quien(req), id, "extension", { dias: b.dias, nota: b.nota, nuevo_vencimiento: up.rows[0].vence_at });
      return { ok: true, vence_at: up.rows[0].vence_at };
    });
  });

  // ---------- Suspensión / reactivación ----------
  app.post("/admin/comercios/:id/suspender", async (req) => {
    const { id } = Id.parse(req.params);
    const b = z.object({ motivo: z.string().trim().max(200).optional() }).parse(req.body);
    if (id === (req.user as Sesion).comercio_id) throw err(400, "No podés suspender tu propio comercio");
    return tx(async (c) => {
      const r = await c.query("UPDATE comercios SET suspendido=true, suspendido_motivo=$2, suspendido_at=now() WHERE id=$1", [id, b.motivo ?? null]);
      if (!r.rowCount) throw err(404, "Comercio no encontrado");
      await log(c, quien(req), id, "suspension", { motivo: b.motivo });
      return { ok: true };
    });
  });
  app.post("/admin/comercios/:id/reactivar", async (req) => {
    const { id } = Id.parse(req.params);
    return tx(async (c) => {
      const r = await c.query("UPDATE comercios SET suspendido=false, suspendido_motivo=NULL, suspendido_at=NULL WHERE id=$1", [id]);
      if (!r.rowCount) throw err(404, "Comercio no encontrado");
      await log(c, quien(req), id, "reactivacion", {});
      return { ok: true };
    });
  });
}
