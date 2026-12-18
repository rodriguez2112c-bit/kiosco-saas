# Actualización 2: Panel de superadministrador

1. Descomprimí el zip sobre la carpeta raíz del proyecto, aceptando reemplazar archivos.
2. `node aplicar-parches-2.mjs`
3. `pnpm --filter api typecheck` y `pnpm --filter web typecheck`
4. `pnpm --filter api test`  (tests de la lógica de suscripciones)
5. Variable nueva en Render y en apps/api/.env:  SUPERADMIN_EMAILS=tu-email@gmail.com   (opcional: DIAS_GRACIA, por defecto 5)
6. Migrar la base:  `pnpm db:init`  (en Neon: primero `$env:DATABASE_URL="..."`)
7. `git add . && git commit -m "panel admin" && git push`
