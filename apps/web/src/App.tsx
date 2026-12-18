import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db/db";
import { api, clearSesion, getSesion, setSesion as guardarSesion, type Sesion } from "./sync/sesion";
import { iniciarSync, sincronizar, useEstadoSync } from "./sync/syncManager";
import Login from "./pages/Login";
import Pos from "./pages/Pos";
import Inventario from "./pages/Inventario";
import Fiados from "./pages/Fiados";
import Caja from "./pages/Caja";
import Reportes from "./pages/Reportes";
import Cuenta from "./pages/Cuenta";
import Admin from "./pages/Admin";

const TABS = ["Vender", "Inventario", "Fiados", "Caja", "Reportes", "Cuenta"] as const;
type Tab = (typeof TABS)[number] | "Admin";

interface CuentaInfo { estado: string; vence_at: string | null; bloquea_desde: string | null; plan: string; mensaje?: string | null }
const fecha = (x: string | null) => (x ? new Date(x).toLocaleDateString("es-AR") : "");

export default function App() {
  const [sesion, setSesion] = useState<Sesion | null>(getSesion());
  const [tab, setTab] = useState<Tab>("Vender");
  const [online, setOnline] = useState(navigator.onLine);
  const [aviso, setAviso] = useState("");
  const sync = useEstadoSync();
  const pendientes = useLiveQuery(() => db.outbox.count(), [], 0);
  const fallidas = useLiveQuery(() => db.outbox.where("estado").equals("fallida").count(), [], 0);
  const cuenta = useLiveQuery(() => db.meta.get("cuenta"))?.valor as CuentaInfo | undefined;
  const bloqueo = useLiveQuery(() => db.meta.get("bloqueo"))?.valor as { mensaje: string } | null | undefined;

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  useEffect(() => { if (sesion) iniciarSync(); }, [sesion?.usuario_id]);
  // Refresca el perfil (rol, email verificado, si es superadmin) al abrir la app con conexión
  useEffect(() => {
    if (!sesion || !navigator.onLine) return;
    api<Omit<Sesion, "token">>("/auth/yo").then((p) => { const n = { ...sesion, ...p }; guardarSesion(n); setSesion(n); }).catch(() => {});
  }, [sesion?.usuario_id]);

  if (!sesion) return <Login onLogin={(s) => { setSesion(s); void sincronizar(); }} />;
  const salir = () => { clearSesion(); setSesion(null); };
  const rol = sesion.rol ?? "dueno";   // sesiones anteriores a esta versión no traen rol en el estado: eran del dueño
  const tabs: Tab[] = sesion.es_superadmin ? [...TABS, "Admin"] : [...TABS];

  // ---- Suscripción: avisos y bloqueo (funciona también sin conexión con los datos de la última sincronización) ----
  const ahora = Date.now();
  const bloqueadoLocal = !sesion.es_superadmin && !!cuenta && (cuenta.estado === "suspendido" || (!!cuenta.bloquea_desde && ahora >= Date.parse(cuenta.bloquea_desde)));
  const bloqueada = !sesion.es_superadmin && (!!bloqueo || bloqueadoLocal);
  const mensajeBloqueo = bloqueo?.mensaje
    ?? (cuenta?.estado === "suspendido" ? (cuenta.mensaje ?? "Tu cuenta está suspendida. Contactá al administrador.")
      : `Tu suscripción venció el ${fecha(cuenta?.vence_at ?? null)}. Regularizá el pago y sincronizá para seguir usando el sistema. Tus datos y ventas pendientes están a salvo.`);
  let avisoSuscripcion = "";
  if (!sesion.es_superadmin && cuenta?.vence_at && !bloqueada) {
    const dias = Math.ceil((Date.parse(cuenta.vence_at) - ahora) / 864e5);
    if (dias <= 0) avisoSuscripcion = `Tu suscripción venció. Tenés hasta el ${fecha(cuenta.bloquea_desde)} para regularizar el pago.`;
    else if (dias <= 7) avisoSuscripcion = cuenta.plan === "prueba" ? `Tu prueba gratis termina en ${dias} día${dias === 1 ? "" : "s"}.` : `Tu suscripción vence en ${dias} día${dias === 1 ? "" : "s"}.`;
  }

  return (
    <>
      <header>
        <h1>{sesion.comercio_nombre}</h1>
        <span className={"chip " + (online ? "" : "off")}>{online ? "En línea" : "Sin conexión"}</span>
        <span className={"chip " + (pendientes ? "off" : "")}>{pendientes ? `${pendientes} sin sincronizar` : "Sincronizado"}</span>
        {sync.error && <span className="chip err">{sync.error}</span>}
        {fallidas > 0 && <span className="chip err">{fallidas} operaciones rechazadas</span>}
        <button className="sec" onClick={() => void sincronizar()} disabled={!online || sync.sincronizando}>{sync.sincronizando ? "Sincronizando…" : "Sincronizar"}</button>
        <button className="sec" onClick={salir}>Salir</button>
      </header>
      {sesion.email && sesion.email_verificado === false && (
        <div className="banner">Confirmá tu email: te enviamos un enlace a <b>{sesion.email}</b>.{" "}
          <button className="link" onClick={() => api("/auth/reenviar-verificacion", { body: {} }).then(() => setAviso("Mail reenviado")).catch((e) => setAviso(e.message))}>Reenviar</button> {aviso}</div>)}
      {avisoSuscripcion && <div className="banner">{avisoSuscripcion}</div>}
      {bloqueada ? (
        <main style={{ maxWidth: 520 }}>
          <div className="card">
            <h2>Cuenta bloqueada</h2>
            <p>{mensajeBloqueo}</p>
            {pendientes > 0 && <p className="muted">Hay {pendientes} operaciones guardadas en este dispositivo: se enviarán apenas se regularice la cuenta.</p>}
            <div className="row"><button onClick={() => void sincronizar()} disabled={!online || sync.sincronizando}>{sync.sincronizando ? "Verificando…" : "Reintentar"}</button><button className="sec" onClick={salir}>Salir</button></div>
          </div>
        </main>
      ) : (
        <>
          <nav>{tabs.map((t) => <button key={t} className={t === tab ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</nav>
          <main>
            {tab === "Vender" && <Pos sesion={sesion} />}
            {tab === "Inventario" && <Inventario rol={rol} />}
            {tab === "Fiados" && <Fiados />}
            {tab === "Caja" && <Caja sesion={sesion} />}
            {tab === "Reportes" && <Reportes online={online} rol={rol} />}
            {tab === "Cuenta" && <Cuenta sesion={sesion} onSesion={setSesion} onSalir={salir} />}
            {tab === "Admin" && sesion.es_superadmin && <Admin online={online} />}
          </main>
        </>
      )}
    </>
  );
}
