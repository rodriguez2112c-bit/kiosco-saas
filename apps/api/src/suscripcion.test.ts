import test from "node:test";
import assert from "node:assert/strict";
import { calcularEstado } from "./suscripcion.ts";

const base = { suspendido: false, plan: "mensual", graciaDias: 5 };
const ahora = new Date("2026-12-20T12:00:00Z");

test("vigente: activo, no bloquea", () => {
  const r = calcularEstado({ ...base, vence_at: "2027-01-10T00:00:00Z", ahora });
  assert.equal(r.estado, "activo"); assert.equal(r.bloqueado, false); assert.equal(r.dias_restantes, 21);
});
test("plan de prueba se informa como prueba", () => {
  assert.equal(calcularEstado({ ...base, plan: "prueba", vence_at: "2027-01-10T00:00:00Z", ahora }).estado, "prueba");
});
test("vencido dentro de la gracia: avisa pero no bloquea", () => {
  const r = calcularEstado({ ...base, vence_at: "2026-12-18T12:00:00Z", ahora });
  assert.equal(r.estado, "gracia"); assert.equal(r.bloqueado, false);
});
test("vencido pasada la gracia: bloquea", () => {
  const r = calcularEstado({ ...base, vence_at: "2026-12-10T12:00:00Z", ahora });
  assert.equal(r.estado, "vencido"); assert.equal(r.bloqueado, true);
});
test("suspendido bloquea aunque tenga días pagos", () => {
  const r = calcularEstado({ ...base, suspendido: true, vence_at: "2027-06-01T00:00:00Z", ahora });
  assert.equal(r.estado, "suspendido"); assert.equal(r.bloqueado, true);
});
test("sin vencimiento nunca bloquea (salvo suspensión)", () => {
  assert.equal(calcularEstado({ ...base, vence_at: null, ahora }).bloqueado, false);
  assert.equal(calcularEstado({ ...base, vence_at: null, suspendido: true, ahora }).bloqueado, true);
});
