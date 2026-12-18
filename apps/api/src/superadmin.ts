// Quién es superadministrador: emails listados en SUPERADMIN_EMAILS (separados por coma) y con el email VERIFICADO.
const lista = () => (process.env.SUPERADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export const esSuperadmin = (email: string | null | undefined, verificado: boolean | null | undefined) =>
  !!email && !!verificado && lista().includes(email.toLowerCase());
