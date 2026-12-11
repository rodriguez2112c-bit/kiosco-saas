// Ejecutar UNA vez desde la raíz del proyecto:  node aplicar-parches.mjs
// Ajusta archivos que ya existen (sync.ts, Inventario.tsx, Reportes.tsx, package.json, styles.css). Se puede repetir sin problema.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

let errores = 0;
const lee = (p) => { const t = readFileSync(p, "utf8"); return { crlf: t.includes("\r\n"), t: t.replace(/\r\n/g, "\n") }; };
const guarda = (p, o, t) => writeFileSync(p, o.crlf ? t.replace(/\n/g, "\r\n") : t);

function parchear(ruta, reglas) {
  if (!existsSync(ruta)) { console.log(`[ERROR] No encuentro ${ruta} (¿estás en la carpeta raíz del proyecto?)`); errores++; return; }
  const o = lee(ruta); let t = o.t; const falla = []; let cambios = 0;
  for (const [desde, hacia, nombre] of reglas) {
    if (t.includes(hacia)) continue;                                        // ya aplicado
    const n = t.split(desde).length - 1;
    if (n !== 1) { falla.push(`${nombre} (${n === 0 ? "no encontrado" : "aparece " + n + " veces"})`); continue; }
    t = t.replace(desde, () => hacia); cambios++;
  }
  if (falla.length) { console.log(`[ERROR] ${ruta}: no se pudo aplicar -> ${falla.join("; ")}. No se modificó el archivo.`); errores++; return; }
  if (cambios) guarda(ruta, o, t);
  console.log(`[OK] ${ruta}${cambios ? ` (${cambios} cambios)` : " (ya estaba aplicado)"}`);
}

// ---------- API: sync.ts ----------
parchear("apps/api/src/sync.ts", [
  ['import type { Sesion } from "./auth.js";', 'import { autenticar, type Sesion } from "./auth.js";', "import de autenticar"],
  ['app.addHook("onRequest", async (req) => { await req.jwtVerify(); });', 'app.addHook("onRequest", autenticar);', "hook de autenticación"],
  ["const TABLAS = [", 'const SOLO_DUENO = new Set(["producto_upsert", "lote_crear", "ajuste_stock", "anular_venta"]);\nconst TABLAS = [', "lista SOLO_DUENO"],
  ["const { comercio_id: cid, usuario_id: uid } = ses(req);", "const { comercio_id: cid, usuario_id: uid, rol } = ses(req);", "rol en push"],
  ["      try {\n        const estado = await tx(async (c) => {",
   '      try {\n        if (SOLO_DUENO.has(op.tipo) && rol !== "dueno") throw new Error("Permiso insuficiente: solo el dueño puede hacer esto");\n        const estado = await tx(async (c) => {', "chequeo de permisos"],
  ['app.get("/auditoria", async (req) => {\n', 'app.get("/auditoria", async (req) => {\n    if (ses(req).rol !== "dueno") throw Object.assign(new Error("Solo el dueño puede ver esto"), { statusCode: 403 });\n', "auditoría solo dueño"],
  ['app.get("/alertas", async (req) => {\n', 'app.get("/alertas", async (req) => {\n    if (ses(req).rol !== "dueno") throw Object.assign(new Error("Solo el dueño puede ver esto"), { statusCode: 403 });\n', "alertas solo dueño"],
]);

// ---------- Web: Inventario y Reportes (permisos por rol) ----------
parchear("apps/web/src/pages/Inventario.tsx", [
  ["export default function Inventario() {", 'export default function Inventario({ rol }: { rol: string }) {\n  const esDueno = rol === "dueno";', "firma"],
  ['      <div className="grid">\n        <section className="card"><h2>{f.id ? "Editar producto"', '      {esDueno && <div className="grid">\n        <section className="card"><h2>{f.id ? "Editar producto"', "abrir bloque de formularios"],
  ['        </section>\n      </div>\n      <section className="card scroll-x"><h2>Productos (', '        </section>\n      </div>}\n      <section className="card scroll-x"><h2>Productos (', "cerrar bloque de formularios"],
  ['<td><button className="sec" onClick={() => void editar(p)}>Editar</button>{" "}', '<td>{esDueno && <><button className="sec" onClick={() => void editar(p)}>Editar</button>{" "}', "botones Editar/Ajustar (inicio)"],
  ['motivo: d < 0 ? "merma" : "ajuste" }); }}>Ajustar</button></td>', 'motivo: d < 0 ? "merma" : "ajuste" }); }}>Ajustar</button></>}</td>', "botones Editar/Ajustar (fin)"],
]);
parchear("apps/web/src/pages/Reportes.tsx", [
  ["export default function Reportes({ online }: { online: boolean }) {", "export default function Reportes({ online, rol }: { online: boolean; rol: string }) {", "firma"],
  ['useEffect(() => { if (online) api<any[]>("/auditoria")', 'useEffect(() => { if (online && rol === "dueno") api<any[]>("/auditoria")', "auditoría solo dueño"],
  [': <button className="sec" onClick={() => { const m = prompt("Motivo de la anulación"); if (m) void anularVenta(v.id, m); }}>Anular</button>}</td>',
   ': rol === "dueno" ? <button className="sec" onClick={() => { const m = prompt("Motivo de la anulación"); if (m) void anularVenta(v.id, m); }}>Anular</button> : null}</td>', "botón Anular"],
  ['!audit ? <p className="muted">Cargando…</p>', '!audit ? <p className="muted">{rol === "dueno" ? "Cargando…" : "Solo el dueño puede ver la auditoría."}</p>', "mensaje de auditoría"],
]);

// ---------- package.json de la API ----------
{
  const ruta = "apps/api/package.json";
  if (!existsSync(ruta)) { console.log(`[ERROR] No encuentro ${ruta}`); errores++; }
  else {
    const o = lee(ruta); const p = JSON.parse(o.t);
    p.dependencies ??= {}; p.devDependencies ??= {}; p.scripts ??= {};
    for (const [k, v] of Object.entries({ "google-auth-library": "^9.14.0", "@fastify/rate-limit": "^10.0.0" })) p.dependencies[k] ??= v;
    if (p.devDependencies.tsx) { p.dependencies.tsx = p.devDependencies.tsx; delete p.devDependencies.tsx; }
    p.dependencies.tsx ??= "^4.19.0";
    p.scripts["db:init"] = "tsx --env-file=.env src/migrate.ts";
    p.scripts["db:migrate"] = "tsx --env-file=.env src/migrate.ts";
    p.scripts["start:prod"] ??= "tsx src/server.ts";
    guarda(ruta, o, JSON.stringify(p, null, 2) + "\n");
    console.log(`[OK] ${ruta}`);
  }
}

// ---------- Estilos ----------
{
  const ruta = "apps/web/src/styles.css";
  if (!existsSync(ruta)) { console.log(`[ERROR] No encuentro ${ruta}`); errores++; }
  else {
    const o = lee(ruta);
    if (o.t.includes(".banner")) console.log(`[OK] ${ruta} (ya estaba aplicado)`);
    else {
      guarda(ruta, o, o.t.trimEnd() + `
.banner { background:#fde8c8; color:#7a3b06; padding:.5rem 1rem; display:flex; gap:.5rem; align-items:center; flex-wrap:wrap; font-size:.92rem; }
.sep { text-align:center; color:var(--mut); font-size:.85rem; margin:.4rem 0; }
button.link { background:none; border:0; color:var(--acc); text-decoration:underline; min-height:0; padding:.3rem .2rem; }
`);
      console.log(`[OK] ${ruta}`);
    }
  }
}

console.log(errores ? `\nTerminó con ${errores} error(es). Revisá los mensajes de arriba.` : "\nListo. Siguiente paso: pnpm install");
process.exit(errores ? 1 : 0);
