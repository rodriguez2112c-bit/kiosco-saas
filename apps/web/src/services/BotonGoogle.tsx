import { useEffect, useRef } from "react";
import { GOOGLE_CLIENT_ID } from "../sync/sesion";

declare global { interface Window { google?: any } }

/** Botón oficial "Continuar con Google" (Google Identity Services). Solo se muestra si VITE_GOOGLE_CLIENT_ID está configurado. */
export function BotonGoogle({ onCredential }: { onCredential: (credential: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    const iniciar = () => {
      window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r: { credential: string }) => onCredential(r.credential) });
      window.google.accounts.id.renderButton(ref.current, { theme: "outline", size: "large", text: "continue_with", locale: "es", width: 300 });
    };
    if (window.google?.accounts) { iniciar(); return; }
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.onload = iniciar;
    document.head.appendChild(s);
  }, []);
  if (!GOOGLE_CLIENT_ID) return null;
  return <div ref={ref} style={{ display: "flex", justifyContent: "center", margin: ".6rem 0", minHeight: 44 }} />;
}
