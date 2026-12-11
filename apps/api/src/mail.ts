// Envío de emails por API HTTP (funciona en Render gratis, que bloquea SMTP).
// MAIL_PROVIDER = brevo | resend | console (default: imprime el mail en los logs, útil para probar sin proveedor)
export interface Cuerpo { html: string; texto: string }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function plantilla(o: { titulo: string; parrafos: string[]; boton: string; link: string }): Cuerpo {
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#14232b">
<h2 style="color:#0f4c5c">${esc(o.titulo)}</h2>${o.parrafos.map((p) => `<p>${esc(p)}</p>`).join("")}
<p style="margin:24px 0"><a href="${o.link}" style="background:#0f4c5c;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${esc(o.boton)}</a></p>
<p style="font-size:12px;color:#5b6b74">Si el botón no funciona, copiá este enlace en tu navegador:<br>${o.link}</p></div>`;
  return { html, texto: [o.titulo, "", ...o.parrafos, "", o.link].join("\n") };
}

function remitente() {
  const from = process.env.MAIL_FROM ?? "Kiosco POS <no-reply@example.com>";
  const m = from.match(/^\s*"?(.*?)"?\s*<(.+)>\s*$/);
  return m ? { name: m[1] || "Kiosco POS", email: m[2] } : { name: "Kiosco POS", email: from.trim() };
}

export async function enviarMail(to: string, asunto: string, c: Cuerpo) {
  const prov = (process.env.MAIL_PROVIDER ?? "console").toLowerCase();
  const from = remitente();
  let r: Response;
  if (prov === "brevo") {
    r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", headers: { "api-key": process.env.BREVO_API_KEY ?? "", "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: from, to: [{ email: to }], subject: asunto, htmlContent: c.html, textContent: c.texto }),
    });
  } else if (prov === "resend") {
    r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY ?? ""}`, "content-type": "application/json" },
      body: JSON.stringify({ from: `${from.name} <${from.email}>`, to: [to], subject: asunto, html: c.html, text: c.texto }),
    });
  } else {
    console.log(`\n[MAIL modo consola] Para: ${to}\nAsunto: ${asunto}\n${c.texto}\n`);
    return;
  }
  if (!r.ok) throw new Error(`Falló el envío de mail (${prov}): ${r.status} ${await r.text()}`);
}
