import { useEffect, useState } from "react";
import { api, setSesion, type Sesion } from "../sync/sesion";
import TarjetaSuscripcion from "./TarjetaSuscripcion";

interface Miembro { id: string; nombre: string; rol: string; activo: boolean; email: string | null; ultimo_login_at: string | null }

export default function Cuenta({ sesion, onSesion, onSalir }: { sesion: Sesion; onSesion: (s: Sesion) => void; onSalir: () => void }) {
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [equipo, setEquipo] = useState<Miembro[]>([]);
  const [alta, setAlta] = useState({ email: "", password: "" });
  const [pass, setPass] = useState({ actual: "", nueva: "" });
  const [cajero, setCajero] = useState({ nombre: "", pin: "" });
  const dueno = sesion.rol === "dueno";

  const guardarSesion = (s: Partial<Sesion>) => { const n = { ...sesion, ...s }; setSesion(n); onSesion(n); };
  const run = async (fn: () => Promise<void>) => { setErr(""); setMsg(""); try { await fn(); } catch (e) { setErr(navigator.onLine ? (e as Error).message : "Necesitás conexión para esto"); } };
  const cargarEquipo = () => dueno ? api<Miembro[]>("/equipo").then(setEquipo).catch(() => {}) : undefined;

  useEffect(() => {
    api<Omit<Sesion, "token">>("/auth/yo").then((p) => guardarSesion(p)).catch(() => {});
    void cargarEquipo();
  }, []);

  return (
    <div className="grid">
      <section className="card">
        <h2>Mi cuenta</h2>
        <table><tbody>
          <tr><td>Nombre</td><td>{sesion.nombre ?? "-"}</td></tr>
          <tr><td>Comercio</td><td>{sesion.comercio_nombre}</td></tr>
          <tr><td>Rol</td><td>{dueno ? "Dueño" : "Cajero"}</td></tr>
          {dueno && sesion.codigo && <tr><td>Código del comercio</td><td><b>{sesion.codigo}</b> <span className="muted">(lo usan tus cajeros para ingresar)</span></td></tr>}
          <tr><td>Email</td><td>{sesion.email ?? "sin email"} {sesion.email && <span className={"tag " + (sesion.email_verificado ? "ok" : "warn")}>{sesion.email_verificado ? "Verificado" : "Sin verificar"}</span>}</td></tr>
        </tbody></table>
        {sesion.email && !sesion.email_verificado && <div className="row"><button className="sec" onClick={() => run(async () => { await api("/auth/reenviar-verificacion", { body: {} }); setMsg("Te reenviamos el mail de confirmación."); })}>Reenviar confirmación</button></div>}
        {err && <p style={{ color: "var(--bad)" }}>{err}</p>}{msg && <p style={{ color: "var(--ok)" }}>{msg}</p>}
        <div className="row"><button className="sec" onClick={onSalir}>Cerrar sesión</button></div>
      </section>

      {dueno && <TarjetaSuscripcion />}
      {dueno && !sesion.email && (
        <section className="card"><h2>Agregar email y contraseña</h2>
          <p className="muted">Tu cuenta entra solo con PIN. Agregá un email para poder recuperar el acceso.</p>
          <label>Email<input type="email" value={alta.email} onChange={(e) => setAlta({ ...alta, email: e.target.value })} /></label>
          <label>Contraseña (mínimo 8)<input type="password" value={alta.password} onChange={(e) => setAlta({ ...alta, password: e.target.value })} /></label>
          <button onClick={() => run(async () => { const s = await api<Sesion>("/auth/completar", { body: alta }); guardarSesion(s); setMsg("Listo. Te enviamos un mail para confirmar tu dirección."); })}>Guardar</button>
        </section>)}

      {sesion.email && (
        <section className="card"><h2>{sesion.tiene_password === false ? "Crear contraseña" : "Cambiar contraseña"}</h2>
          {sesion.tiene_password !== false && <label>Contraseña actual<input type="password" value={pass.actual} onChange={(e) => setPass({ ...pass, actual: e.target.value })} /></label>}
          <label>Nueva contraseña (mínimo 8)<input type="password" value={pass.nueva} onChange={(e) => setPass({ ...pass, nueva: e.target.value })} /></label>
          <button onClick={() => run(async () => { const s = await api<Sesion>("/auth/cambiar-password", { body: pass }); guardarSesion(s); setPass({ actual: "", nueva: "" }); setMsg("Contraseña actualizada. Las demás sesiones se cerraron."); })}>Guardar contraseña</button>
        </section>)}

      {dueno && (
        <section className="card"><h2>Equipo (cajeros)</h2>
          <table><tbody>{equipo.map((m) => (
            <tr key={m.id}><td>{m.nombre}<br /><span className="muted">{m.rol === "dueno" ? "Dueño" : "Cajero"}</span></td>
              <td><span className={"tag " + (m.activo ? "ok" : "bad")}>{m.activo ? "Activo" : "Desactivado"}</span></td>
              <td className="n">{m.rol === "cajero" && m.id !== sesion.usuario_id && <>
                <button className="sec" onClick={() => run(async () => { await api(`/equipo/${m.id}`, { method: "PATCH", body: { activo: !m.activo } }); await cargarEquipo(); })}>{m.activo ? "Desactivar" : "Activar"}</button>{" "}
                <button className="sec" onClick={() => { const pin = prompt("Nuevo PIN (4 a 8 números)"); if (pin) void run(async () => { await api(`/equipo/${m.id}`, { method: "PATCH", body: { pin } }); setMsg("PIN actualizado"); }); }}>Cambiar PIN</button></>}</td></tr>))}</tbody></table>
          <h2 style={{ marginTop: "1rem" }}>Nuevo cajero</h2>
          <div className="row"><label>Usuario<input value={cajero.nombre} onChange={(e) => setCajero({ ...cajero, nombre: e.target.value })} /></label>
            <label>PIN (4 a 8 números)<input type="password" inputMode="numeric" value={cajero.pin} onChange={(e) => setCajero({ ...cajero, pin: e.target.value })} /></label></div>
          <button onClick={() => run(async () => { await api("/equipo", { body: cajero }); setCajero({ nombre: "", pin: "" }); await cargarEquipo(); setMsg("Cajero creado"); })}>Crear cajero</button>
          <p className="muted">Los cajeros pueden vender, cobrar fiados y manejar la caja. No pueden editar productos, ajustar stock ni anular ventas.</p>
        </section>)}
    </div>
  );
}
