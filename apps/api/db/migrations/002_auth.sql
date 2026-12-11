-- Autenticación: email + contraseña, Google, recuperación y revocación de sesiones.
ALTER TABLE usuarios ALTER COLUMN pin_hash DROP NOT NULL;   -- el dueño entra con email/Google; el PIN es para cajeros
ALTER TABLE usuarios
  ADD COLUMN email text,
  ADD COLUMN email_verificado boolean NOT NULL DEFAULT false,
  ADD COLUMN password_hash text,
  ADD COLUMN google_sub text,
  ADD COLUMN token_version int NOT NULL DEFAULT 0,          -- subirlo invalida todas las sesiones del usuario
  ADD COLUMN ultimo_login_at timestamptz,
  ADD COLUMN creado_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX usuarios_email_uq ON usuarios (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX usuarios_google_uq ON usuarios (google_sub) WHERE google_sub IS NOT NULL;

CREATE TABLE tokens_usuario (                                -- enlaces de recuperación / verificación (se guarda solo el hash)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('reset_password','verificar_email')),
  token_hash text NOT NULL UNIQUE,
  expira_at timestamptz NOT NULL,
  usado_at timestamptz,
  creado_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON tokens_usuario (usuario_id, tipo);
