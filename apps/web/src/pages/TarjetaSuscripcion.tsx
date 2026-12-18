import { useEffect, useState } from "react";
import { api } from "../sync/sesion";

interface Estado { estado: string; plan: string; vence_at: string | null; dias_restantes: number | null; bloquea_desde: string | null }
const ETQ: Record<string, [string, string]> = { activo: ["Activa", "ok"], prueba: ["Prueba gratis", ""], gracia: ["Vencida (en gracia)", "warn"], vencido: ["Vencida", "bad"], suspendido: ["Suspendida", "bad"], sin_vencimiento: ["Sin vencimiento", "ok"] };

/** Tarjeta de solo lectura para el dueño: plan, estado y fecha de vencimiento de su suscripción. */
export default function TarjetaSuscripcion() {
  const [e, setE] = useState<Estado | null>(null);
  useEffect(() => { api<Estado>("/cuenta/estado").then(setE).catch(() => {}); }, []);
  if (!e) return null;
  const [txt, clase] = ETQ[e.estado] ?? [e.estado, ""];
  return (
    <section className="card"><h2>Mi suscripción</h2>
      <table><tbody>
        <tr><td>Estado</td><td><span className={"tag " + clase}>{txt}</span></td></tr>
        <tr><td>Plan</td><td>{e.plan}</td></tr>
        <tr><td>Vence</td><td>{e.vence_at ? new Date(e.vence_at).toLocaleDateString("es-AR") : "sin vencimiento"}{e.dias_restantes !== null && e.dias_restantes > 0 ? ` (en ${e.dias_restantes} días)` : ""}</td></tr>
      </tbody></table>
      <p className="muted">Para renovar o consultar tu plan, contactá al administrador del sistema.</p>
    </section>
  );
}
