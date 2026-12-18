import type { FastifyInstance, FastifyRequest } from "fastify";
import { pool } from "./db.js";
import { autenticar, type Sesion } from "./auth.js";
import { esSuperadmin } from "./superadmin.js";
import { calcularEstado } from "./suscripcion.js";

export const GRACIA_DIAS = Number(process.env.DIAS_GRACIA ?? 5);
const fecha = (d: Date | string) => new Date(d).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });

/** Estado de la suscripción del comercio, tal como lo ve ese usuario (el superadmin nunca queda bloqueado). */
export async function resumenCuenta(comercio_id: string, usuario_id: string) {
  const { rows } = await pool.query(
    `SELECT c.plan, c.vence_at, c.suspendido, c.suspendido_motivo, u.email, u.email_verificado
       FROM comercios c JOIN usuarios u ON u.id = $2 AND u.comercio_id = c.id WHERE c.id = $1`, [comercio_id, usuario_id]);
  const r = rows[0];
  const e = calcularEstado({ suspendido: r.suspendido, plan: r.plan, vence_at: r.vence_at, graciaDias: GRACIA_DIAS });
  const bloqueado = e.bloqueado && !esSuperadmin(r.email, r.email_verificado);
  const mensaje = !bloqueado ? null
    : e.estado === "suspendido" ? `Tu cuenta está suspendida${r.suspendido_motivo ? ": " + r.suspendido_motivo : ""}. Contactá al administrador.`
    : `Tu suscripción venció el ${fecha(r.vence_at)}. Regularizá el pago para volver a usar el sistema. Tus datos y ventas pendientes están a salvo.`;
  return { ...e, bloqueado, plan: r.plan as string, motivo: r.suspendido_motivo as string | null, mensaje };
}

/** Se usa en las rutas de sincronización: si la cuenta está bloqueada responde 403 con un código que la app entiende. */
export async function exigirCuentaActiva(req: FastifyRequest) {
  const s = req.user as Sesion;
  const c = await resumenCuenta(s.comercio_id, s.usuario_id);
  if (c.bloqueado) throw Object.assign(new Error(c.mensaje ?? "Cuenta bloqueada"), { statusCode: 403, codigo: "CUENTA_BLOQUEADA" });
}

export async function cuentaRoutes(app: FastifyInstance) {
  app.register(async (p) => {
    p.addHook("onRequest", autenticar);
    p.get("/cuenta/estado", async (req) => { const s = req.user as Sesion; return resumenCuenta(s.comercio_id, s.usuario_id); });
  });
}
