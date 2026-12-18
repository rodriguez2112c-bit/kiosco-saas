import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import { ZodError } from "zod";
import { authRoutes } from "./auth.js";
import { syncRoutes } from "./sync.js";
import { cuentaRoutes } from "./cuenta.js";
import { adminRoutes } from "./admin.js";

const app = Fastify({ logger: true, trustProxy: true }); // detrás de Render/Netlify: la IP real viene en X-Forwarded-For

// IMPORTANTE: va ANTES de registrar las rutas; los plugins heredan el manejador que exista cuando se cargan.
app.setErrorHandler((e, _req, reply) => {
  if (e instanceof ZodError) return reply.code(400).send({ error: e.issues[0]?.message ?? "Datos inválidos" });
  const status = (e as { statusCode?: number }).statusCode;
  if (status === undefined) { app.log.error(e); return reply.code(500).send({ error: "Error interno del servidor" }); }
  return reply.code(status).send({ error: (e as Error).message, codigo: (e as { codigo?: string }).codigo });
});

await app.register(cors, { origin: true });
await app.register(rateLimit, { global: false });        // límites por ruta (login, registro, recuperación)
if (!process.env.JWT_SECRET) app.log.warn("JWT_SECRET no está definido: se usa un secreto de desarrollo. NO usar así en producción.");
await app.register(jwt, { secret: process.env.JWT_SECRET ?? "dev-secret-cambiar" });

app.get("/api/health", async () => ({ ok: true }));
await app.register(authRoutes, { prefix: "/api" });
await app.register(syncRoutes, { prefix: "/api" });
await app.register(cuentaRoutes, { prefix: "/api" });
await app.register(adminRoutes, { prefix: "/api" });

await app.listen({ port: Number(process.env.PORT ?? 3000), host: "0.0.0.0" });
