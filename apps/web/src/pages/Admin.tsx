import { useEffect, useState } from "react";
import { aCentavos, fmt } from "@kiosco/shared";
import { api } from "../sync/sesion";

interface Fila {
  id: string; nombre: string; codigo: string; plan: string; precio_mensual: number; vence_at: string | null; estado: string; bloqueado: boolean;
  dias_restantes: number | null; suspendido: boolean; suspendido_motivo: string | null; notas: string | null; creado_at: string;
  dueno: string | null; dueno_email: string | null; ultimo_login_at: string | null; usuarios: number; ventas_30d: number; ultima_sync: string | null;
}
interface Detalle {
  comercio: Fila;
  pagos: { id: string; monto: number; medio: string; meses: number; referencia: string | null; nota: string | null; periodo_hasta: string; creado_at: string }[];
  usuarios: { id: string; nombre: string; rol: string; email: string | null; activo: boolean; ultimo_login_at: string | null }[];
  bitacora: { accion: string; detalle: Record<string, unknown> | null; creado_at: string; admin: string | null }[];
}
interface Resumen { total: number; activos: number; prueba: number; gracia: number; vencidos: number; suspendidos: number; cobrado_mes: number; ingreso_mensual_estimado: number; por_vencer: number }

const ETQ: Record<string, [string, string]> = { activo: ["Activo", "ok"], prueba: ["En prueba", ""], gracia: ["En gracia", "warn"], vencido: ["Vencido", "bad"], suspendido: ["Suspendido", "bad"], sin_vencimiento: ["Sin vencimiento", "ok"] };
const dia = (x: string | null) => (x ? new Date(x).toLocaleDateString("es-AR") : "-");
const hora = (x: string | null) => (x ? new Date(x).toLocaleString("es-AR") : "nunca");
const Tag = ({ e }: { e: string }) => <span className={"tag " + (ETQ[e]?.[1] ?? "")}>{ETQ[e]?.[0] ?? e}</span>;
const num = (s: string) => aCentavos(parseFloat(s.replace(",", ".")) || 0);

export default function Admin({ online }: { online: boolean }) {
  const [res, setRes] = useState<Resumen | null>(null);
  const [lista, setLista] = useState<Fila[]>([]);
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const cargar = () => {
    setErr("");
    Promise.all([api<Resumen>("/admin/resumen"), api<Fila[]>(`/admin/comercios?q=${encodeURIComponent(q)}&estado=${estado}`)])
      .then(([r, l]) => { setRes(r); setLista(l); }).catch((e) => setErr(e.message));
  };
  useEffect(() => { if (online) cargar(); }, [q, estado, online]);

  if (!online) return <div className="card"><p>El panel de administración necesita conexión a internet.</p></div>;
  return (
    <>
      {err && <p style={{ color: "var(--bad)" }}>{err}</p>}
      {res && (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
          {([["Comercios", res.total], ["Activos", res.activos], ["En prueba", res.prueba], ["En gracia", res.gracia], ["Vencidos", res.vencidos], ["Suspendidos", res.suspendidos], ["Vencen en 7 días", res.por_vencer]] as [string, number][])
            .map(([t, v]) => <div key={t} className="card"><div className="muted">{t}</div><div className="total">{v}</div></div>)}
          <div className="card"><div className="muted">Cobrado este mes</div><div className="total">{fmt(res.cobrado_mes)}</div></div>
          <div className="card"><div className="muted">Ingreso mensual estimado</div><div className="total">{fmt(res.ingreso_mensual_estimado)}</div></div>
        </div>)}

      <section className="card scroll-x"><h2>Clientes</h2>
        <div className="row">
          <label>Buscar<input placeholder="Comercio, código o email" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <label>Estado<select value={estado} onChange={(e) => setEstado(e.target.value)}><option value="">Todos</option>{Object.entries(ETQ).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></label>
        </div>
        <table><thead><tr><th>Comercio</th><th>Dueño</th><th>Plan</th><th>Vence</th><th>Estado</th><th>Última sync</th><th /></tr></thead>
          <tbody>{lista.map((f) => (
            <tr key={f.id}>
              <td>{f.nombre}<br /><span className="muted">{f.codigo} · {f.usuarios} usuarios · {f.ventas_30d} ventas/30d</span></td>
              <td>{f.dueno}<br /><span className="muted">{f.dueno_email ?? "sin email"}</span></td>
              <td>{f.plan}<br /><span className="muted">{f.precio_mensual ? fmt(f.precio_mensual) + "/mes" : "sin precio"}</span></td>
              <td>{dia(f.vence_at)}{f.dias_restantes !== null && !f.suspendido && <><br /><span className="muted">{f.dias_restantes >= 0 ? `en ${f.dias_restantes} d` : `hace ${-f.dias_restantes} d`}</span></>}</td>
              <td><Tag e={f.estado} /></td>
              <td className="muted">{hora(f.ultima_sync)}</td>
              <td><button className="sec" onClick={() => setSel(f.id)}>Abrir</button></td>
            </tr>))}</tbody></table>
        {lista.length === 0 && <p className="muted">No hay comercios para mostrar.</p>}
      </section>
      {sel && <Ficha id={sel} onCambio={cargar} onCerrar={() => setSel(null)} />}
    </>
  );
}

function Ficha({ id, onCambio, onCerrar }: { id: string; onCambio: () => void; onCerrar: () => void }) {
  const [d, setD] = useState<Detalle | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [ed, setEd] = useState({ plan: "", precio: "", vence: "", notas: "" });
  const [pago, setPago] = useState({ monto: "", medio: "transferencia", meses: "1", referencia: "", nota: "", reactivar: true });

  const cargar = () => api<Detalle>(`/admin/comercios/${id}`).then((x) => {
    setD(x); const c = x.comercio;
    setEd({ plan: c.plan, precio: String(c.precio_mensual / 100), vence: c.vence_at ? c.vence_at.slice(0, 10) : "", notas: c.notas ?? "" });
  }).catch((e) => setErr(e.message));
  useEffect(() => { void cargar(); }, [id]);

  const run = async (ok: string, fn: () => Promise<unknown>) => {
    setErr(""); setMsg("");
    try { await fn(); setMsg(ok); await cargar(); onCambio(); } catch (e) { setErr((e as Error).message); }
  };
  if (!d) return <div className="modal"><div className="modal-box"><p>Cargando…</p>{err && <p style={{ color: "var(--bad)" }}>{err}</p>}<button className="sec" onClick={onCerrar}>Cerrar</button></div></div>;
  const c = d.comercio;
  const base = `/admin/comercios/${id}`;

  return (
    <div className="modal"><div className="modal-box" style={{ maxWidth: 760 }}>
      <div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>{c.nombre} <Tag e={c.estado} /></h2><button className="sec" onClick={onCerrar}>Cerrar</button></div>
      <p className="muted">Código {c.codigo} · alta {dia(c.creado_at)} · último ingreso del dueño {hora(c.ultimo_login_at)}{c.suspendido && c.suspendido_motivo ? ` · Motivo de la suspensión: ${c.suspendido_motivo}` : ""}</p>
      {err && <p style={{ color: "var(--bad)" }}>{err}</p>}{msg && <p style={{ color: "var(--ok)" }}>{msg}</p>}

      <h2>Estado de la cuenta</h2>
      <div className="row">
        {[7, 15, 30].map((n) => <button key={n} className="sec" onClick={() => void run(`Se extendió ${n} días`, () => api(`${base}/extender`, { body: { dias: n } }))}>+{n} días</button>)}
        {c.suspendido
          ? <button className="ok" onClick={() => void run("Cuenta reactivada", () => api(`${base}/reactivar`, { body: {} }))}>Reactivar</button>
          : <button className="bad" onClick={() => { const m = prompt("Motivo de la suspensión (lo ve el cliente)", "Falta de pago"); if (m !== null) void run("Cuenta suspendida", () => api(`${base}/suspender`, { body: { motivo: m } })); }}>Suspender</button>}
      </div>

      <h2>Registrar pago</h2>
      <div className="row">
        <label>Monto ($)<input inputMode="decimal" value={pago.monto} onChange={(e) => setPago({ ...pago, monto: e.target.value })} /></label>
        <label>Medio<select value={pago.medio} onChange={(e) => setPago({ ...pago, medio: e.target.value })}><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="mercadopago">Mercado Pago</option><option value="otro">Otro</option></select></label>
        <label>Meses que cubre<input type="number" min="1" max="24" value={pago.meses} onChange={(e) => setPago({ ...pago, meses: e.target.value })} /></label>
      </div>
      <div className="row">
        <label>Referencia / comprobante<input value={pago.referencia} onChange={(e) => setPago({ ...pago, referencia: e.target.value })} /></label>
        <label>Nota<input value={pago.nota} onChange={(e) => setPago({ ...pago, nota: e.target.value })} /></label>
      </div>
      <label style={{ flexDirection: "row", alignItems: "center", gap: ".5rem", fontSize: ".9rem" }}><input type="checkbox" checked={pago.reactivar} onChange={(e) => setPago({ ...pago, reactivar: e.target.checked })} style={{ minWidth: 0 }} />Reactivar la cuenta si estaba suspendida</label>
      <p className="muted">El período se suma a continuación del vencimiento actual (o desde hoy si ya venció).</p>
      <button className="ok" onClick={() => void run("Pago registrado", async () => {
        await api(`${base}/pagos`, { body: { monto: num(pago.monto), medio: pago.medio, meses: Number(pago.meses), referencia: pago.referencia || undefined, nota: pago.nota || undefined, reactivar: pago.reactivar } });
        setPago({ ...pago, monto: "", referencia: "", nota: "" });
      })}>Registrar pago</button>

      <h2>Datos comerciales</h2>
      <div className="row">
        <label>Plan<input value={ed.plan} onChange={(e) => setEd({ ...ed, plan: e.target.value })} /></label>
        <label>Precio mensual ($)<input inputMode="decimal" value={ed.precio} onChange={(e) => setEd({ ...ed, precio: e.target.value })} /></label>
        <label>Vence (vacío = sin vencimiento)<input type="date" value={ed.vence} onChange={(e) => setEd({ ...ed, vence: e.target.value })} /></label>
      </div>
      <label>Notas internas<input value={ed.notas} onChange={(e) => setEd({ ...ed, notas: e.target.value })} /></label>
      <button onClick={() => void run("Datos guardados", () => api(base, { method: "PATCH", body: { plan: ed.plan, precio_mensual: num(ed.precio), notas: ed.notas || null, vence_at: ed.vence ? `${ed.vence}T23:59:59-03:00` : null } }))}>Guardar datos</button>

      <h2>Pagos ({d.pagos.length})</h2>
      {d.pagos.length === 0 ? <p className="muted">Todavía no hay pagos registrados.</p> : (
        <div className="scroll-x"><table><thead><tr><th>Fecha</th><th className="n">Monto</th><th>Medio</th><th>Cubre hasta</th><th>Referencia</th></tr></thead>
          <tbody>{d.pagos.map((p) => <tr key={p.id}><td>{dia(p.creado_at)}</td><td className="n">{fmt(p.monto)}</td><td>{p.medio}</td><td>{dia(p.periodo_hasta)} ({p.meses} m)</td><td className="muted">{p.referencia ?? p.nota ?? ""}</td></tr>)}</tbody></table></div>)}

      <h2>Usuarios</h2>
      <table><tbody>{d.usuarios.map((u) => <tr key={u.id}><td>{u.nombre}</td><td>{u.rol === "dueno" ? "Dueño" : "Cajero"}</td><td className="muted">{u.email ?? "sin email"}</td><td><span className={"tag " + (u.activo ? "ok" : "bad")}>{u.activo ? "Activo" : "Inactivo"}</span></td><td className="muted">{hora(u.ultimo_login_at)}</td></tr>)}</tbody></table>

      <h2>Historial de acciones</h2>
      {d.bitacora.length === 0 ? <p className="muted">Sin acciones registradas.</p> : (
        <table><tbody>{d.bitacora.map((b, i) => <tr key={i}><td>{hora(b.creado_at)}</td><td>{b.accion}</td><td className="muted">{b.admin ?? ""}</td></tr>)}</tbody></table>)}
    </div></div>
  );
}
