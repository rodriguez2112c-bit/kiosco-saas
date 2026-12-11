import { useState } from "react";
import { api, setSesion, type Sesion } from "../sync/sesion";
import { vincularComercio } from "../db/dispositivo";
import { BotonGoogle } from "../services/BotonGoogle";

type Modo = "ingresar" | "crear" | "pin" | "olvide" | "reset";
const qs = new URLSearchParams(location.search);
const TOKEN_RESET = qs.get("reset");
const limpiarUrl = () => history.replaceState(null, "", location.pathname);

export default function Login({ onLogin }: { onLogin: (s: Sesion) => void }) {
  const [modo, setModo] = useState<Modo>(TOKEN_RESET ? "reset" : "ingresar");
  const [f, setF] = useState({ email: "", password: "", nombre: "", comercio: "", codigo: "", pin: "" });
  const [msg, setMsg] = useState(() => qs.get("verificado") === "1" ? "Email confirmado. Ya podés ingresar." : qs.get("verificado") === "0" ? "El enlace de confirmación venció o ya fue usado." : "");
  const [err, setErr] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [gNuevo, setGNuevo] = useState<{ credential: string; email: string } | null>(null);
  const [gComercio, setGComercio] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const ir = (m: Modo) => { setModo(m); setErr(""); setMsg(""); };

  async function run(fn: () => Promise<void>) {
    setErr(""); setMsg(""); setOcupado(true);
    try { await fn(); } catch (e) { setErr(!navigator.onLine ? "Necesitás conexión para ingresar" : (e as Error).message); }
    finally { setOcupado(false); }
  }
  async function entrar(s: Sesion) {
    const e = await vincularComercio(s.comercio_id);
    if (e) throw new Error(e);
    limpiarUrl(); setSesion(s); onLogin(s);
  }
  const google = (credential: string, comercio?: string) => run(async () => {
    const r = await api<Sesion & { nuevo?: boolean; email?: string }>("/auth/google", { body: { credential, comercio } });
    if (r.nuevo) setGNuevo({ credential, email: r.email! }); else await entrar(r);
  });

  const enviar = () => run(async () => {
    if (modo === "ingresar") await entrar(await api<Sesion>("/auth/login", { body: { email: f.email, password: f.password } }));
    else if (modo === "crear") await entrar(await api<Sesion>("/auth/registro", { body: { comercio: f.comercio, nombre: f.nombre, email: f.email, password: f.password } }));
    else if (modo === "pin") await entrar(await api<Sesion>("/auth/login-pin", { body: { codigo: f.codigo, nombre: f.nombre, pin: f.pin } }));
    else if (modo === "olvide") { await api("/auth/olvide", { body: { email: f.email } }); setMsg("Si el email está registrado, te enviamos un enlace para elegir una nueva contraseña (revisá también Spam)."); }
    else if (modo === "reset") { await api("/auth/reset", { body: { token: TOKEN_RESET, password: f.password } }); limpiarUrl(); setF({ ...f, password: "" }); setModo("ingresar"); setMsg("Contraseña actualizada. Ya podés ingresar."); }
  });

  const titulos: Record<Modo, string> = { ingresar: "Ingresar", crear: "Crear cuenta", pin: "Ingreso de cajero", olvide: "Recuperar contraseña", reset: "Nueva contraseña" };
  const mostrarGoogle = modo === "ingresar" || modo === "crear";

  if (gNuevo) return (
    <main style={{ maxWidth: 420 }}><div className="card">
      <h2>Casi listo</h2>
      <p className="muted">No hay una cuenta para {gNuevo.email}. Poné el nombre de tu comercio para crearla.</p>
      <label>Nombre del comercio<input value={gComercio} onChange={(e) => setGComercio(e.target.value)} autoFocus /></label>
      {err && <p style={{ color: "var(--bad)" }}>{err}</p>}
      <div className="row"><button disabled={ocupado || gComercio.trim().length < 2} onClick={() => void google(gNuevo.credential, gComercio.trim())}>Crear cuenta</button>
        <button className="sec" onClick={() => setGNuevo(null)}>Cancelar</button></div>
    </div></main>
  );

  return (
    <main style={{ maxWidth: 420 }}>
      <form className="card" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
        <h2>{titulos[modo]}</h2>
        {mostrarGoogle && <><BotonGoogle onCredential={(c) => void google(c)} /><p className="sep">o con tu email</p></>}
        {modo === "crear" && <><label>Nombre del comercio<input value={f.comercio} onChange={set("comercio")} /></label><label>Tu nombre<input value={f.nombre} onChange={set("nombre")} autoComplete="name" /></label></>}
        {modo === "pin" && <><label>Código del comercio<input value={f.codigo} onChange={set("codigo")} autoCapitalize="characters" /></label><label>Usuario<input value={f.nombre} onChange={set("nombre")} /></label>
          <label>PIN<input type="password" inputMode="numeric" value={f.pin} onChange={set("pin")} /></label></>}
        {(modo === "ingresar" || modo === "crear" || modo === "olvide") && <label>Email<input type="email" value={f.email} onChange={set("email")} autoComplete="email" /></label>}
        {(modo === "ingresar" || modo === "crear" || modo === "reset") && <label>{modo === "ingresar" ? "Contraseña" : "Contraseña (mínimo 8 caracteres)"}
          <input type="password" value={f.password} onChange={set("password")} autoComplete={modo === "ingresar" ? "current-password" : "new-password"} /></label>}
        {err && <p style={{ color: "var(--bad)" }}>{err}</p>}
        {msg && <p style={{ color: "var(--ok)" }}>{msg}</p>}
        <div className="row"><button type="submit" disabled={ocupado}>{ocupado ? "Un momento…" : modo === "olvide" ? "Enviar enlace" : modo === "reset" ? "Guardar contraseña" : modo === "crear" ? "Crear cuenta" : "Ingresar"}</button></div>
        <div className="row" style={{ justifyContent: "space-between" }}>
          {modo === "ingresar" && <><button type="button" className="link" onClick={() => ir("crear")}>Crear cuenta</button><button type="button" className="link" onClick={() => ir("olvide")}>Olvidé mi contraseña</button></>}
          {modo === "ingresar" && <button type="button" className="link" onClick={() => ir("pin")}>Soy cajero (PIN)</button>}
          {modo !== "ingresar" && <button type="button" className="link" onClick={() => { limpiarUrl(); ir("ingresar"); }}>Volver a ingresar</button>}
        </div>
      </form>
    </main>
  );
}
