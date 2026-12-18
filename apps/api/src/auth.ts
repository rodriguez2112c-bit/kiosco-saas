import type { FastifyInstance, FastifyRequest } from "fastify";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import type { PoolClient } from "pg";
import { pool, tx } from "./db.js";
import { enviarMail, plantilla } from "./mail.js";
import { esSuperadmin } from "./superadmin.js";

export interface Sesion { comercio_id: string; usuario_id: string; rol: "dueno" | "cajero"; v?: number }

const APP_URL = () => (process.env.APP_URL ?? "http://localhost:5173").replace(/\/$/, "");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const err = (status: number, msg: string) => Object.assign(new Error(msg), { statusCode: status });
const DUMMY = bcrypt.hashSync("contraseña-inexistente", 12);     // para que "usuario inexistente" tarde lo mismo que "clave mala"
const ALFA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";                  // sin 0/O/1/I para evitar confusiones
const nuevoCodigo = () => Array.from(randomBytes(6), (b) => ALFA[b % ALFA.length]).join("");
const emailSchema = z.string().trim().toLowerCase().email("Email inválido");
const passwordSchema = z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(100);
const pinSchema = z.string().regex(/^\d{4,8}$/, "El PIN debe tener entre 4 y 8 números");
const RL = (max: number) => ({ config: { rateLimit: { max, timeWindow: "15 minutes" } } });
const gClient = new OAuth2Client();

/** Middleware de las rutas protegidas: valida el JWT y que el usuario siga activo y no tenga la sesión revocada. */
export async function autenticar(req: FastifyRequest) {
  await req.jwtVerify();
  const s = req.user as Sesion;
  const { rows } = await pool.query("SELECT activo, token_version FROM usuarios WHERE id=$1 AND comercio_id=$2", [s.usuario_id, s.comercio_id]);
  if (!rows[0] || !rows[0].activo || rows[0].token_version !== (s.v ?? 0)) throw err(401, "Sesión vencida o revocada");
}

async function perfil(id: string) {
  const { rows } = await pool.query(
    `SELECT u.id AS usuario_id, u.nombre, u.email, u.email_verificado, u.rol, u.comercio_id, u.token_version,
            (u.password_hash IS NOT NULL) AS tiene_password, c.nombre AS comercio_nombre, c.codigo
       FROM usuarios u JOIN comercios c ON c.id = u.comercio_id WHERE u.id=$1`, [id]);
  const { token_version, ...pub } = rows[0];
  return { pub: { ...pub, es_superadmin: esSuperadmin(pub.email, pub.email_verificado) }, v: token_version as number };
}
async function sesionDe(app: FastifyInstance, id: string) {
  const { pub, v } = await perfil(id);
  await pool.query("UPDATE usuarios SET ultimo_login_at=now() WHERE id=$1", [id]);
  return { token: app.jwt.sign({ comercio_id: pub.comercio_id, usuario_id: pub.usuario_id, rol: pub.rol, v }, { expiresIn: "30d" }), ...pub };
}

async function crearTokenUsuario(c: Pick<PoolClient, "query">, usuario_id: string, tipo: "reset_password" | "verificar_email", horas: number) {
  const raw = randomBytes(32).toString("hex");
  await c.query("INSERT INTO tokens_usuario (usuario_id,tipo,token_hash,expira_at) VALUES ($1,$2,$3, now() + ($4 || ' hours')::interval)", [usuario_id, tipo, sha256(raw), String(horas)]);
  return raw;
}
async function mandarVerificacion(userId: string, email: string, nombre: string) {
  try {
    const t = await crearTokenUsuario(pool, userId, "verificar_email", 48);
    await enviarMail(email, "Confirmá tu email - Kiosco POS", plantilla({
      titulo: "Confirmá tu email", parrafos: [`Hola ${nombre}, confirmá tu dirección de email para proteger tu cuenta y poder recuperar la contraseña.`],
      boton: "Confirmar email", link: `${APP_URL()}/api/auth/verificar?token=${t}` }));
  } catch (e) { console.error("No se pudo enviar el mail de verificación:", e); }
}

async function crearComercioYDueno(c: PoolClient, d: { comercio: string; nombre: string; email: string; password_hash?: string; google_sub?: string }) {
  let com: { id: string } | undefined;
  for (let i = 0; i < 5 && !com; i++)
    com = (await c.query("INSERT INTO comercios (codigo,nombre) VALUES ($1,$2) ON CONFLICT (codigo) DO NOTHING RETURNING id", [nuevoCodigo(), d.comercio])).rows[0];
  if (!com) throw err(500, "No se pudo generar el código del comercio");
  await c.query("INSERT INTO sucursales (comercio_id,nombre) VALUES ($1,'Principal')", [com.id]);
  const u = await c.query(
    `INSERT INTO usuarios (comercio_id,nombre,rol,email,email_verificado,password_hash,google_sub) VALUES ($1,$2,'dueno',$3,$4,$5,$6) RETURNING id`,
    [com.id, d.nombre, d.email, !!d.google_sub, d.password_hash ?? null, d.google_sub ?? null]);
  return u.rows[0].id as string;
}
const esDuplicado = (e: unknown) => (e as { code?: string }).code === "23505";

export async function authRoutes(app: FastifyInstance) {
  // ---------- Registro con email y contraseña ----------
  app.post("/auth/registro", RL(10), async (req) => {
    const b = z.object({ comercio: z.string().trim().min(2).max(80), nombre: z.string().trim().min(2).max(60), email: emailSchema, password: passwordSchema }).parse(req.body);
    const password_hash = await bcrypt.hash(b.password, 12);
    let id: string;
    try { id = await tx((c) => crearComercioYDueno(c, { comercio: b.comercio, nombre: b.nombre, email: b.email, password_hash })); }
    catch (e) { if (esDuplicado(e)) throw err(409, "Ya existe una cuenta con ese email. Probá ingresar o recuperar la contraseña."); throw e; }
    void mandarVerificacion(id, b.email, b.nombre);
    return sesionDe(app, id);
  });

  // ---------- Ingreso con email y contraseña ----------
  app.post("/auth/login", RL(15), async (req) => {
    const b = z.object({ email: emailSchema, password: z.string().min(1).max(100) }).parse(req.body);
    const u = (await pool.query("SELECT id, password_hash, activo FROM usuarios WHERE lower(email)=$1", [b.email])).rows[0];
    const ok = await bcrypt.compare(b.password, u?.password_hash ?? DUMMY);
    if (!u || !u.password_hash || !ok) throw err(401, "Email o contraseña incorrectos. Si te registraste con Google, usá el botón de Google.");
    if (!u.activo) throw err(403, "Tu usuario está desactivado");
    return sesionDe(app, u.id);
  });

  // ---------- Ingreso de cajeros con código de comercio + usuario + PIN ----------
  app.post("/auth/login-pin", RL(15), async (req) => {
    const b = z.object({ codigo: z.string().trim().min(3), nombre: z.string().trim().min(1), pin: z.string().min(4).max(8) }).parse(req.body);
    const u = (await pool.query(
      `SELECT u.id, u.pin_hash, u.activo FROM usuarios u JOIN comercios c ON c.id=u.comercio_id
        WHERE upper(c.codigo)=upper($1) AND lower(u.nombre)=lower($2) LIMIT 1`, [b.codigo, b.nombre])).rows[0];
    const ok = await bcrypt.compare(b.pin, u?.pin_hash ?? DUMMY);
    if (!u || !u.pin_hash || !ok) throw err(401, "Datos incorrectos");
    if (!u.activo) throw err(403, "Tu usuario está desactivado");
    return sesionDe(app, u.id);
  });

  // ---------- Google ----------
  app.post("/auth/google", RL(20), async (req) => {
    const cid = process.env.GOOGLE_CLIENT_ID;
    if (!cid) throw err(503, "El ingreso con Google no está configurado");
    const b = z.object({ credential: z.string().min(20), comercio: z.string().trim().min(2).max(80).optional() }).parse(req.body);
    let p;
    try { p = (await gClient.verifyIdToken({ idToken: b.credential, audience: cid })).getPayload(); }
    catch { throw err(401, "No se pudo validar la cuenta de Google"); }
    if (!p?.sub || !p.email || !p.email_verified) throw err(401, "Tu cuenta de Google no tiene el email verificado");
    const email = p.email.toLowerCase();

    const u = (await pool.query("SELECT id, activo, google_sub FROM usuarios WHERE google_sub=$1 OR lower(email)=$2 ORDER BY (google_sub=$1) DESC LIMIT 1", [p.sub, email])).rows[0];
    if (u) {
      if (!u.activo) throw err(403, "Tu usuario está desactivado");
      if (u.google_sub && u.google_sub !== p.sub) throw err(409, "Ese email está vinculado a otra cuenta de Google");
      if (!u.google_sub)   // vincula Google a la cuenta existente; si el email nunca se verificó, se descarta la contraseña previa (anti "pre-hijacking")
        await pool.query(`UPDATE usuarios SET google_sub=$2, email_verificado=true,
            password_hash = CASE WHEN email_verificado THEN password_hash ELSE NULL END,
            token_version = token_version + CASE WHEN email_verificado THEN 0 ELSE 1 END WHERE id=$1`, [u.id, p.sub]);
      return sesionDe(app, u.id);
    }
    if (!b.comercio) return { nuevo: true, email, nombre: p.name ?? email };   // falta el nombre del comercio: el cliente lo pide y reenvía
    const id = await tx((c) => crearComercioYDueno(c, { comercio: b.comercio!, nombre: p.name ?? email.split("@")[0], email, google_sub: p.sub }));
    return sesionDe(app, id);
  });

  // ---------- Recuperación de contraseña ----------
  app.post("/auth/olvide", RL(5), async (req) => {
    const { email } = z.object({ email: emailSchema }).parse(req.body);
    const u = (await pool.query("SELECT id, nombre FROM usuarios WHERE lower(email)=$1 AND activo", [email])).rows[0];
    if (u) {
      try {
        await pool.query("UPDATE tokens_usuario SET usado_at=now() WHERE usuario_id=$1 AND tipo='reset_password' AND usado_at IS NULL", [u.id]);
        const t = await crearTokenUsuario(pool, u.id, "reset_password", 1);
        await enviarMail(email, "Recuperá tu contraseña - Kiosco POS", plantilla({
          titulo: "Recuperá tu contraseña", parrafos: [`Hola ${u.nombre}, recibimos un pedido para cambiar tu contraseña. El enlace vale 1 hora.`, "Si no fuiste vos, ignorá este mensaje: tu contraseña no cambia."],
          boton: "Elegir nueva contraseña", link: `${APP_URL()}/?reset=${t}` }));
      } catch (e) { req.log.error(e, "olvide"); }
    }
    return { ok: true };   // misma respuesta exista o no el email (no revela qué emails están registrados)
  });

  app.post("/auth/reset", RL(10), async (req) => {
    const b = z.object({ token: z.string().min(20), password: passwordSchema }).parse(req.body);
    const password_hash = await bcrypt.hash(b.password, 12);
    await tx(async (c) => {
      const t = await c.query(`UPDATE tokens_usuario SET usado_at=now() WHERE token_hash=$1 AND tipo='reset_password' AND usado_at IS NULL AND expira_at>now() RETURNING usuario_id`, [sha256(b.token)]);
      if (!t.rowCount) throw err(400, "El enlace venció o ya fue usado. Pedí uno nuevo.");
      await c.query("UPDATE usuarios SET password_hash=$2, email_verificado=true, token_version=token_version+1 WHERE id=$1", [t.rows[0].usuario_id, password_hash]);
    });
    return { ok: true };
  });

  app.get("/auth/verificar", async (req, reply) => {
    const { token } = z.object({ token: z.string().min(20) }).parse(req.query);
    const r = await pool.query(`UPDATE tokens_usuario SET usado_at=now() WHERE token_hash=$1 AND tipo='verificar_email' AND usado_at IS NULL AND expira_at>now() RETURNING usuario_id`, [sha256(token)]);
    if (r.rowCount) await pool.query("UPDATE usuarios SET email_verificado=true WHERE id=$1", [r.rows[0].usuario_id]);
    return reply.redirect(r.rowCount ? "/?verificado=1" : "/?verificado=0");
  });

  // ---------- Rutas protegidas ----------
  app.register(async (priv) => {
    priv.addHook("onRequest", autenticar);
    const ses = (req: FastifyRequest) => req.user as Sesion;
    const soloDueno = (req: FastifyRequest) => { if (ses(req).rol !== "dueno") throw err(403, "Solo el dueño puede hacer esto"); };

    priv.get("/auth/yo", async (req) => (await perfil(ses(req).usuario_id)).pub);

    priv.post("/auth/cambiar-password", RL(10), async (req) => {
      const b = z.object({ actual: z.string().max(100).optional(), nueva: passwordSchema }).parse(req.body);
      const id = ses(req).usuario_id;
      const hash = (await pool.query("SELECT password_hash FROM usuarios WHERE id=$1", [id])).rows[0]?.password_hash as string | null;
      if (hash && !(await bcrypt.compare(b.actual ?? "", hash))) throw err(400, "La contraseña actual no es correcta");
      await pool.query("UPDATE usuarios SET password_hash=$2, token_version=token_version+1 WHERE id=$1", [id, await bcrypt.hash(b.nueva, 12)]);
      return sesionDe(app, id);   // sesión nueva: las demás quedan cerradas
    });

    // Para cuentas viejas que entran solo con PIN: agregar email + contraseña
    priv.post("/auth/completar", RL(10), async (req) => {
      const b = z.object({ email: emailSchema, password: passwordSchema }).parse(req.body);
      const s = ses(req);
      const u = (await pool.query("SELECT nombre, email FROM usuarios WHERE id=$1", [s.usuario_id])).rows[0];
      if (u.email) throw err(400, "Esta cuenta ya tiene email");
      try { await pool.query("UPDATE usuarios SET email=$2, password_hash=$3, email_verificado=false WHERE id=$1", [s.usuario_id, b.email, await bcrypt.hash(b.password, 12)]); }
      catch (e) { if (esDuplicado(e)) throw err(409, "Ese email ya está en uso por otra cuenta"); throw e; }
      void mandarVerificacion(s.usuario_id, b.email, u.nombre);
      return sesionDe(app, s.usuario_id);
    });

    priv.post("/auth/reenviar-verificacion", RL(3), async (req) => {
      const u = (await pool.query("SELECT id, nombre, email, email_verificado FROM usuarios WHERE id=$1", [ses(req).usuario_id])).rows[0];
      if (!u.email) throw err(400, "La cuenta no tiene email");
      if (u.email_verificado) return { ok: true };
      await mandarVerificacion(u.id, u.email, u.nombre);
      return { ok: true };
    });

    // ---------- Equipo (cajeros) ----------
    priv.get("/equipo", async (req) => {
      soloDueno(req);
      return (await pool.query("SELECT id, nombre, rol, activo, email, ultimo_login_at FROM usuarios WHERE comercio_id=$1 ORDER BY rol, nombre", [ses(req).comercio_id])).rows;
    });
    priv.post("/equipo", RL(30), async (req) => {
      soloDueno(req);
      const b = z.object({ nombre: z.string().trim().min(2).max(40), pin: pinSchema }).parse(req.body);
      const cid = ses(req).comercio_id;
      const ya = await pool.query("SELECT 1 FROM usuarios WHERE comercio_id=$1 AND lower(nombre)=lower($2)", [cid, b.nombre]);
      if (ya.rowCount) throw err(409, "Ya hay un usuario con ese nombre");
      await pool.query("INSERT INTO usuarios (comercio_id,nombre,rol,pin_hash) VALUES ($1,$2,'cajero',$3)", [cid, b.nombre, await bcrypt.hash(b.pin, 10)]);
      return { ok: true };
    });
    priv.patch("/equipo/:id", RL(60), async (req) => {
      soloDueno(req);
      const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
      const b = z.object({ activo: z.boolean().optional(), pin: pinSchema.optional() }).parse(req.body);
      const s = ses(req);
      if (id === s.usuario_id) throw err(400, "No podés modificar tu propio usuario desde acá");
      const u = (await pool.query("SELECT rol FROM usuarios WHERE id=$1 AND comercio_id=$2", [id, s.comercio_id])).rows[0];
      if (!u || u.rol !== "cajero") throw err(404, "Usuario no encontrado");
      if (b.activo !== undefined) await pool.query("UPDATE usuarios SET activo=$2, token_version=token_version+1 WHERE id=$1", [id, b.activo]);
      if (b.pin) await pool.query("UPDATE usuarios SET pin_hash=$2, token_version=token_version+1 WHERE id=$1", [id, await bcrypt.hash(b.pin, 10)]);
      return { ok: true };
    });
  });
}
