# Actualización 1: Autenticación

1. Descomprimí este zip **sobre la carpeta raíz de tu proyecto** (la que tiene pnpm-workspace.yaml), aceptando reemplazar archivos.
2. En esa carpeta corré:  `node aplicar-parches.mjs`
3. Borrá `apps/api/src/initdb.ts` (lo reemplaza `migrate.ts`).
4. `pnpm install`
5. Variables de entorno nuevas (en `apps/api/.env` y en Render):
   APP_URL, GOOGLE_CLIENT_ID, MAIL_PROVIDER, MAIL_FROM, BREVO_API_KEY (o RESEND_API_KEY)
6. Variable nueva en Netlify (y en `apps/web/.env` para pruebas locales): VITE_GOOGLE_CLIENT_ID
7. Migrar la base:  `pnpm db:init`  (en Neon: primero `$env:DATABASE_URL="..."` en PowerShell)
8. `git add . && git commit -m "autenticacion" && git push`
