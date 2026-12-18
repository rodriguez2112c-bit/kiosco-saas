// Lógica pura del estado de una suscripción (sin base de datos, fácil de testear).
export type EstadoSuscripcion = "prueba" | "activo" | "gracia" | "vencido" | "suspendido" | "sin_vencimiento";

export interface ResultadoEstado {
  estado: EstadoSuscripcion;
  bloqueado: boolean;            // true => no puede sincronizar ni usar el sistema
  vence_at: string | null;
  bloquea_desde: string | null;  // vencimiento + días de gracia
  dias_restantes: number | null; // hasta el vencimiento (negativo si ya venció)
}

const DIA = 86_400_000;

export function calcularEstado(i: { suspendido: boolean; plan: string; vence_at: Date | string | null; graciaDias: number; ahora?: Date }): ResultadoEstado {
  const ahora = i.ahora ?? new Date();
  const vence = i.vence_at ? new Date(i.vence_at) : null;
  const bloquea = vence ? new Date(vence.getTime() + i.graciaDias * DIA) : null;
  const base = { vence_at: vence?.toISOString() ?? null, bloquea_desde: bloquea?.toISOString() ?? null, dias_restantes: vence ? Math.ceil((vence.getTime() - ahora.getTime()) / DIA) : null };
  if (i.suspendido) return { ...base, estado: "suspendido", bloqueado: true };
  if (!vence || !bloquea) return { ...base, estado: "sin_vencimiento", bloqueado: false };
  if (ahora >= bloquea) return { ...base, estado: "vencido", bloqueado: true };
  if (ahora >= vence) return { ...base, estado: "gracia", bloqueado: false };
  return { ...base, estado: i.plan === "prueba" ? "prueba" : "activo", bloqueado: false };
}
