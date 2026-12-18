-- Panel de superadministrador: suscripciones, pagos, suspensiones y bitácora de acciones.
ALTER TABLE comercios
  ADD COLUMN vence_at timestamptz DEFAULT now() + interval '14 days',   -- los comercios nuevos arrancan con 14 días de prueba
  ADD COLUMN precio_mensual bigint NOT NULL DEFAULT 0,                   -- en centavos; se pacta con cada cliente
  ADD COLUMN suspendido boolean NOT NULL DEFAULT false,
  ADD COLUMN suspendido_motivo text,
  ADD COLUMN suspendido_at timestamptz,
  ADD COLUMN notas text;
ALTER TABLE comercios ALTER COLUMN plan SET DEFAULT 'prueba';
-- Los comercios que ya existían reciben 30 días de prueba (después se ajustan desde el panel).
UPDATE comercios SET plan = 'prueba', vence_at = now() + interval '30 days';

CREATE TABLE pagos_suscripcion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comercio_id uuid NOT NULL REFERENCES comercios(id),
  monto bigint NOT NULL CHECK (monto >= 0),
  medio text NOT NULL CHECK (medio IN ('transferencia','efectivo','mercadopago','otro')),
  meses int NOT NULL CHECK (meses BETWEEN 1 AND 24),
  referencia text,
  nota text,
  periodo_desde timestamptz NOT NULL,
  periodo_hasta timestamptz NOT NULL,
  registrado_por uuid REFERENCES usuarios(id),
  creado_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON pagos_suscripcion (comercio_id, creado_at DESC);

CREATE TABLE admin_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES usuarios(id),
  comercio_id uuid REFERENCES comercios(id),
  accion text NOT NULL,
  detalle jsonb,
  creado_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON admin_log (comercio_id, creado_at DESC);
