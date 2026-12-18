// Ejecutar UNA vez desde la raíz del proyecto:  node aplicar-parches-2.mjs   (se puede repetir sin problema)
import { existsSync, readFileSync, writeFileSync } from "node:fs";

let errores = 0;
const lee = (p) => { const t = readFileSync(p, "utf8"); return { crlf: t.includes("\r\n"), t: t.replace(/\r\n/g, "\n") }; };
const guarda = (p, o, t) => writeFileSync(p, o.crlf ? t.replace(/\n/g, "\r\n") : t);

function parchear(ruta, reglas) {
  if (!existsSync(ruta)) { console.log(`[ERROR] No encuentro ${ruta} (¿estás en la carpeta raíz del proyecto?)`); errores++; return; }
  const o = lee(ruta); let t = o.t; const falla = []; let cambios = 0;
  for (const [desde, hacia, nombre] of reglas) {
    if (t.includes(hacia)) continue;
    const n = t.split(desde).length - 1;
    if (n !== 1) { falla.push(`${nombre} (${n === 0 ? "no encontrado" : "aparece " + n + " veces"})`); continue; }
    t = t.replace(desde, () => hacia); cambios++;
  }
  if (falla.length) { console.log(`[ERROR] ${ruta}: no se pudo aplicar -> ${falla.join("; ")}. No se modificó el archivo.`); errores++; return; }
  if (cambios) guarda(ruta, o, t);
  console.log(`[OK] ${ruta}${cambios ? ` (${cambios} cambios)` : " (ya estaba aplicado)"}`);
}

parchear("apps/api/src/auth.ts", [
  ['import { enviarMail, plantilla } from "./mail.js";', 'import { enviarMail, plantilla } from "./mail.js";\nimport { esSuperadmin } from "./superadmin.js";', "import de esSuperadmin"],
  ["  return { pub, v: token_version as number };", "  return { pub: { ...pub, es_superadmin: esSuperadmin(pub.email, pub.email_verificado) }, v: token_version as number };", "es_superadmin en el perfil"],
]);
parchear("apps/api/src/sync.ts", [
  ['import { autenticar, type Sesion } from "./auth.js";', 'import { autenticar, type Sesion } from "./auth.js";\nimport { exigirCuentaActiva, resumenCuenta } from "./cuenta.js";', "import de cuenta"],
  ['app.addHook("onRequest", autenticar);', 'app.addHook("onRequest", async (req) => { await autenticar(req); await exigirCuentaActiva(req); });', "bloqueo por suscripción"],
  ["comercio_nombre: cfg[0]?.nombre };", "comercio_nombre: cfg[0]?.nombre, cuenta: await resumenCuenta(cid, ses(req).usuario_id) };", "estado de la cuenta en el pull"],
]);
parchear("apps/web/src/pages/Cuenta.tsx", [
  ['import { api, setSesion, type Sesion } from "../sync/sesion";', 'import { api, setSesion, type Sesion } from "../sync/sesion";\nimport TarjetaSuscripcion from "./TarjetaSuscripcion";', "import de la tarjeta"],
  ["      {dueno && !sesion.email && (", "      {dueno && <TarjetaSuscripcion />}\n      {dueno && !sesion.email && (", "tarjeta de suscripción"],
]);

{
  const ruta = "apps/api/package.json";
  if (!existsSync(ruta)) { console.log(`[ERROR] No encuentro ${ruta}`); errores++; }
  else {
    const o = lee(ruta); const p = JSON.parse(o.t); p.scripts ??= {};
    p.scripts.test = "node --experimental-strip-types --test src/suscripcion.test.ts";
    guarda(ruta, o, JSON.stringify(p, null, 2) + "\n"); console.log(`[OK] ${ruta}`);
  }
}
{
  const ruta = "apps/web/src/styles.css";
  if (!existsSync(ruta)) { console.log(`[ERROR] No encuentro ${ruta}`); errores++; }
  else { console.log(`[OK] ${ruta} (sin cambios necesarios)`); }
}
console.log(errores ? `\nTerminó con ${errores} error(es). Revisá los mensajes de arriba.` : "\nListo. Siguiente paso: pnpm install (por si cambió algo) y pnpm db:init");
process.exit(errores ? 1 : 0);
