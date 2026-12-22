// supabase/functions/enviar-notificaciones/index.ts
// Edge Function: envía emails de notificación vía Resend.
//  - tipo "solicitud"    → avisa al Ayuntamiento (ayuntamiento@anso.es) de una nueva solicitud.
//  - tipo "confirmada"   → avisa al usuario de que su reserva ha sido aceptada.
//  - tipo "rechazada"    → avisa al usuario de que su solicitud ha sido rechazada.
//  - tipo "cancelada"    → avisa al usuario de que el Ayuntamiento ha cancelado su reserva.
//
// Se invoca desde la base de datos (triggers de reservas / reservas_recurrentes)
// mediante pg_net. Requiere los secretos: RESEND_API_KEY, AYUNTAMIENTO_EMAIL y
// FROM_EMAIL (ver "Secretos de la edge function" en el README).
//
// Payload esperado (JSON):
// {
//   tipo: "solicitud" | "confirmada" | "rechazada" | "cancelada",
//   user_email: string,
//   user_name: string,
//   user_phone?: string,
//   espacio: string,                 // nombre del espacio
//   fecha?: string,                  // "YYYY-MM-DD" (reservas puntuales)
//   hora_inicio?: string,            // "HH:MM"
//   hora_fin?: string,               // "HH:MM"
//   tipo_solicitud: "gratis" | "pago" | "fianza" | "recurrente",
//   titulo?: string,
//   dias_semana?: number[],          // recurrente
//   fecha_inicio?: string,           // recurrente
//   fecha_fin?: string               // recurrente
// }

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");

// Destinatario de las solicitudes y remitente de todos los correos.
// Se configuran por secretos para que cada pueblo ponga los suyos:
//   supabase secrets set AYUNTAMIENTO_EMAIL=ayuntamiento@supabase... FROM_EMAIL="..."
const AYUNTAMIENTO_EMAIL = Deno.env.get("AYUNTAMIENTO_EMAIL") ?? "ayuntamiento@anso.es";
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") ?? "Ansó Espacios <noreply@anso.es>";

type TipoNotificacion = "solicitud" | "confirmada" | "rechazada" | "cancelada";
type TipoSolicitud = "gratis" | "pago" | "fianza" | "recurrente";

interface Payload {
  tipo: TipoNotificacion;
  user_email: string;
  user_name: string;
  user_phone?: string;
  espacio: string;
  fecha?: string;
  hora_inicio?: string;
  hora_fin?: string;
  tipo_solicitud?: TipoSolicitud;
  titulo?: string;
  dias_semana?: number[];
  fecha_inicio?: string;
  fecha_fin?: string;
  semana_altas?: boolean;
  franjas?: { start: string; end: string }[];
}

const DOW_LABELS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function fmtDate(s?: string): string {
  if (!s) return "";
  const [y, m, d] = s.slice(0, 10).split("-");
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

function hora(s?: string): string {
  return s ? s.slice(0, 5) : "—";
}

function diasLabel(dias?: number[]): string {
  if (!dias || dias.length === 0) return "";
  return [...new Set(dias)]
    .sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b))
    .map(d => DOW_LABELS[d] ?? d)
    .join(" ");
}

function solicitudLabel(tipo: TipoSolicitud | undefined): string {
  switch (tipo) {
    case "gratis": return "Gratuita";
    case "pago": return "De pago";
    case "fianza": return "Con fianza";
    case "recurrente": return "Recurrente";
    default: return "—";
  }
}

function buildTable(rows: [string, string][]): string {
  const body = rows
    .filter(([, v]) => v && v !== "—")
    .map(([k, v]) => `
      <tr>
        <td style="color: #94a3b8; padding: 5px 0; white-space: nowrap;">${k}</td>
        <td style="font-weight: 600; color: #0f172a; text-align: right;">${v}</td>
      </tr>`)
    .join("");
  return `<table style="width: 100%; font-size: 14px;">${body}</table>`;
}

function wrap(title: string, intro: string, content: string, footerNote: string): string {
  return `
    <div style="font-family: system-ui, -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px;">
      <h1 style="font-size: 24px; color: #0f172a; margin-bottom: 8px;">${title}</h1>
      <p style="color: #64748b; margin-bottom: 24px;">${intro}</p>
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin-bottom: 24px;">
        ${content}
      </div>
      <p style="color: #94a3b8; font-size: 13px; text-align: center;">${footerNote}</p>
    </div>`;
}

function buildEmail(p: Payload): { to: string[]; subject: string; html: string } {
  if (p.tipo === "solicitud") {
    const rows: [string, string][] = [
      ["Solicitante", p.user_name],
      ["Email", p.user_email],
      ["Teléfono", p.user_phone || "—"],
      ["Espacio", p.espacio],
      ["Tipo de solicitud", solicitudLabel(p.tipo_solicitud)],
      ["Título", p.titulo || "—"],
    ];

    let extra: string;
    if (p.tipo_solicitud === "recurrente") {
      const franjas = p.franjas && p.franjas.length > 0
        ? p.franjas.map(f => `${hora(f.start)} – ${hora(f.end)}`).join(" · ")
        : `${hora(p.hora_inicio)} – ${hora(p.hora_fin)}`;
      extra = buildTable([
        ["Días", diasLabel(p.dias_semana)],
        ["Franjas", franjas],
        ["Período", `${fmtDate(p.fecha_inicio)} → ${fmtDate(p.fecha_fin)}`],
        ["Frecuencia", p.semana_altas ? "Quincenal (cada dos semanas)" : "Semanal"],
      ]);
    } else {
      extra = buildTable([
        ["Fecha", fmtDate(p.fecha)],
        ["Franja", `${hora(p.hora_inicio)} – ${hora(p.hora_fin)}`],
      ]);
    }

    const subject = `Nueva solicitud — ${p.espacio} (${solicitudLabel(p.tipo_solicitud)})`;
    const html = wrap(
      "Nueva solicitud de reserva",
      "Se ha recibido una nueva solicitud en la plataforma de reservas de espacios.",
      `${buildTable(rows)}${extra}`,
      "Revisa las solicitudes pendientes desde el panel de administración."
    );
    return { to: [AYUNTAMIENTO_EMAIL], subject, html };
  }

  const franjasText = p.franjas && p.franjas.length > 0
    ? p.franjas.map(f => `${hora(f.start)} – ${hora(f.end)}`).join(" · ")
    : `${hora(p.hora_inicio)} – ${hora(p.hora_fin)}`;

  const rows: [string, string][] = p.tipo_solicitud === "recurrente"
    ? [
        ["Espacio", p.espacio],
        ["Días", diasLabel(p.dias_semana)],
        ["Franjas", franjasText],
        ["Período", `${fmtDate(p.fecha_inicio)} → ${fmtDate(p.fecha_fin)}`],
        ["Frecuencia", p.semana_altas ? "Quincenal (cada dos semanas)" : "Semanal"],
        ["Título", p.titulo || "—"],
      ]
    : [
        ["Espacio", p.espacio],
        ["Fecha", fmtDate(p.fecha)],
        ...(p.tipo_solicitud === "fianza" ? [] : [["Franja", `${hora(p.hora_inicio)} – ${hora(p.hora_fin)}`] as [string, string]]),
        ["Tipo de solicitud", solicitudLabel(p.tipo_solicitud)],
        ["Título", p.titulo || "—"],
      ];

  const esBloque = p.tipo_solicitud === "recurrente";

  if (p.tipo === "confirmada") {
    const subject = esBloque
      ? `Bloque recurrente confirmado — ${p.espacio}`
      : `Reserva confirmada — ${p.espacio}`;
    const html = wrap(
      esBloque ? "Bloque recurrente confirmado" : "Reserva confirmada",
      esBloque
        ? `Hola ${p.user_name}, el Ayuntamiento ha aceptado tu bloque recurrente con todas sus franjas.`
        : `Hola ${p.user_name}, tu solicitud ha sido aceptada por el Ayuntamiento.`,
      buildTable(rows),
      "Si tienes cualquier duda, contacta con el Ayuntamiento."
    );
    return { to: [p.user_email], subject, html };
  }

  if (p.tipo === "cancelada") {
    const subject = esBloque
      ? `Bloque recurrente cancelado — ${p.espacio}`
      : `Reserva cancelada — ${p.espacio}`;
    const html = wrap(
      esBloque ? "Bloque recurrente cancelado" : "Reserva cancelada",
      esBloque
        ? `Hola ${p.user_name}, lamentablemente el Ayuntamiento ha cancelado tu bloque recurrente. Las fechas futuras que aparecen abajo han quedado disponibles.`
        : `Hola ${p.user_name}, lamentablemente el Ayuntamiento ha cancelado tu reserva.`,
      buildTable(rows),
      "Si tienes cualquier duda, contacta con el Ayuntamiento."
    );
    return { to: [p.user_email], subject, html };
  }

  const subject = esBloque
    ? `Bloque recurrente rechazado — ${p.espacio}`
    : `Solicitud rechazada — ${p.espacio}`;
  const html = wrap(
    esBloque ? "Bloque recurrente rechazado" : "Solicitud rechazada",
    esBloque
      ? `Hola ${p.user_name}, lamentablemente tu bloque recurrente no ha podido ser aceptado.`
      : `Hola ${p.user_name}, lamentablemente tu solicitud no ha podido ser aceptada.`,
    buildTable(rows),
    "Si tienes cualquier duda, contacta con el Ayuntamiento."
  );
  return { to: [p.user_email], subject, html };
}

serve(async (req) => {
  try {
    if (!RESEND_API_KEY) {
      return new Response(
        JSON.stringify({ error: "RESEND_API_KEY no configurada" }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      );
    }

    const payload = await req.json() as Payload;
    if (!payload.tipo || !["solicitud", "confirmada", "rechazada", "cancelada"].includes(payload.tipo)) {
      return new Response(
        JSON.stringify({ error: "Tipo de notificación no válido" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const { to, subject, html } = buildEmail(payload);

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: FROM_EMAIL, to, subject, html }),
    });

    if (!res.ok) {
      const err = await res.text();
      console.error("[Resend] Error:", err);
      return new Response(
        JSON.stringify({ error: "Error enviando email", details: err }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("[Resend] Error inesperado:", error);
    return new Response(
      JSON.stringify({ error: "Error interno" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});