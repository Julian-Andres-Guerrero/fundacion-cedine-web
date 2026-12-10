/**
 * Fundación CEDINE · Envía por correo el certificado de donación al donante
 * Ruta: POST /api/admin/certificado-donacion   { id, pdf (base64) }
 * Solo administradores. El correo del destinatario se toma de la base de datos
 * (nunca del navegador). Requiere RESEND_API_KEY y AVISO_REMITENTE en Cloudflare.
 */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

function config(env) {
  const url = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const secreta = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
  const publica = env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || '';
  if (!url || !secreta || !publica) { const e = new Error('Faltan variables de Supabase en Cloudflare.'); e.status = 503; throw e; }
  return { url, secreta, publica };
}
function hs(cfg, extra = {}) {
  const h = { apikey: cfg.secreta, 'Content-Type': 'application/json', ...extra };
  if (cfg.secreta.startsWith('eyJ')) h.Authorization = 'Bearer ' + cfg.secreta;
  return h;
}

// Si el usuario activó la verificación en dos pasos, su sesión debe ser aal2
// (igual que exige mi_rol() en la base de datos). Evita que con solo la
// contraseña se llame a esta API saltándose el código. ISO 27001 A.8.5.
function exigirMfa(token, usuario) {
  const tieneMfa = (usuario.factors || []).some((f) => f.status === 'verified');
  if (!tieneMfa) return;
  let aal = 'aal1';
  try { aal = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal || 'aal1'; } catch (e) {}
  if (aal !== 'aal2') { const e = new Error('Ingresa tu código de verificación en dos pasos para continuar.'); e.status = 401; throw e; }
}

async function exigirAdministrador(request, cfg) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) { const e = new Error('Debes iniciar sesión.'); e.status = 401; throw e; }
  const r = await fetch(cfg.url + '/auth/v1/user', { headers: { apikey: cfg.publica, Authorization: 'Bearer ' + token } });
  if (!r.ok) { const e = new Error('Tu sesión expiró. Vuelve a iniciar sesión.'); e.status = 401; throw e; }
  const u = await r.json();
  exigirMfa(token, u);
  const p = await (await fetch(`${cfg.url}/rest/v1/perfiles?id=eq.${encodeURIComponent(u.id)}&select=rol,activo,email`, { headers: hs(cfg) })).json();
  if (!p[0] || !p[0].activo || p[0].rol !== 'administrador') { const e = new Error('Solo un administrador puede enviar certificados.'); e.status = 403; throw e; }
  return { id: u.id, email: p[0].email || u.email };
}

const pesos = (n) => '$' + Number(n).toLocaleString('es-CO');

export async function onRequestPost({ request, env }) {
  try {
    const cfg = config(env);
    const actor = await exigirAdministrador(request, cfg);
    if (!env.RESEND_API_KEY) return json({ error: 'El envío de correos no está configurado (RESEND_API_KEY). Descarga el PDF y envíalo desde tu correo.', sinCorreo: true }, 501);

    let b;
    try { b = await request.json(); } catch (e) { return json({ error: 'Datos inválidos.' }, 400); }
    const id = String(b.id || '');
    const pdf = String(b.pdf || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Donación inválida.' }, 400);
    if (!/^[A-Za-z0-9+/=]+$/.test(pdf) || pdf.length < 1000 || pdf.length > 7_000_000 || !atob(pdf.slice(0, 8)).startsWith('%PDF')) {
      return json({ error: 'El PDF no es válido.' }, 400);
    }

    const d = (await (await fetch(`${cfg.url}/rest/v1/donaciones?id=eq.${id}&select=id,nombre,email,estado,cert_consecutivo,valor_recibido`, { headers: hs(cfg) })).json())[0];
    if (!d || d.estado !== 'aprobada' || !d.cert_consecutivo) return json({ error: 'Solo se envían certificados de donaciones aprobadas.' }, 400);

    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.AVISO_REMITENTE || 'Fundación CEDINE <contacto@fundacioncedine.org>',
        to: [d.email],
        reply_to: (env.AVISO_CORREO || 'contacto@fundacioncedine.org').split(',')[0].trim(),
        subject: `Certificado de donación ${d.cert_consecutivo} · Fundación CEDINE`,
        text: [`Hola ${d.nombre}:`, '',
          `Adjuntamos el certificado de donación ${d.cert_consecutivo} por ${pesos(d.valor_recibido)}, válido para el descuento tributario del artículo 257 del Estatuto Tributario.`,
          '', 'Gracias por creer en los niños, niñas y familias que acompañamos.', '',
          'Fundación CEDINE · NIT 900.773.102-4 · Bogotá D.C. · WhatsApp +57 317 263 7946'].join('\n'),
        attachments: [{ filename: `${d.cert_consecutivo}.pdf`, content: pdf }]
      })
    });
    if (!r.ok) {
      const t = await r.text();
      return json({ error: 'El servicio de correo rechazó el envío: ' + t.slice(0, 200) }, 502);
    }
    await fetch(`${cfg.url}/rest/v1/donaciones?id=eq.${id}`, { method: 'PATCH', headers: hs(cfg, { Prefer: 'return=minimal' }), body: JSON.stringify({ cert_enviado_en: new Date().toISOString() }) });
    await fetch(`${cfg.url}/rest/v1/auditoria`, { method: 'POST', headers: hs(cfg, { Prefer: 'return=minimal' }),
      body: JSON.stringify({ usuario: actor.id, usuario_email: actor.email, accion: 'ENVÍO', tabla: 'donaciones', registro: d.cert_consecutivo, despues: { para: d.email } }) }).catch(() => {});
    return json({ ok: true, para: d.email });
  } catch (e) {
    return json({ error: e.message || 'Error inesperado.' }, e.status || 500);
  }
}
