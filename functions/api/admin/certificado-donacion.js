/**
 * Fundación CEDINE · Envía por correo el certificado de donación al donante
 * Ruta: POST /api/admin/certificado-donacion   { id, pdf (base64), tipo?: 'anual' }
 * Solo administradores. El correo del destinatario se toma de la base de datos
 * (nunca del navegador). Envía desde contacto@ con la API de Gmail (functions/_lib/correo.js).
 */
import { enviarCorreo, correoConfigurado, destinoAvisos } from '../../_lib/correo.js';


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
    if (!(await correoConfigurado(env))) return json({ error: 'El envío de correos no está configurado. Un administrador debe configurarlo en Panel → Correo. Mientras tanto, descarga el PDF y envíalo desde tu correo.', sinCorreo: true }, 501);

    let b;
    try { b = await request.json(); } catch (e) { return json({ error: 'Datos inválidos.' }, 400); }
    const id = String(b.id || '');
    const pdf = String(b.pdf || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Donación inválida.' }, 400);
    if (!/^[A-Za-z0-9+/=]+$/.test(pdf) || pdf.length < 1000 || pdf.length > 7_000_000 || !atob(pdf.slice(0, 8)).startsWith('%PDF')) {
      return json({ error: 'El PDF no es válido.' }, 400);
    }

    const anual = b.tipo === 'anual';
    let d, tabla, consecutivo, valor, asunto, cuerpo;
    if (anual) {
      tabla = 'certificados_anuales';
      d = (await (await fetch(`${cfg.url}/rest/v1/certificados_anuales?id=eq.${id}&select=id,nombre,email,estado,consecutivo,total,anio,cantidad`, { headers: hs(cfg) })).json())[0];
      if (!d || d.estado !== 'vigente') return json({ error: 'Solo se envían certificados anuales vigentes.' }, 400);
      consecutivo = d.consecutivo;
      asunto = `Certificado anual de donaciones ${d.anio} (${consecutivo}) · Fundación CEDINE`;
      cuerpo = [`Hola ${d.nombre}:`, '',
        `Adjuntamos el certificado anual consolidado ${consecutivo}: ${d.cantidad} ${d.cantidad === 1 ? 'donación' : 'donaciones'} durante ${d.anio} por un total de ${pesos(d.total)}, para el descuento tributario del artículo 257 del Estatuto Tributario.`,
        '', 'También puedes descargar tus certificados cuando quieras en https://fundacioncedine.org/mis-donaciones', '',
        'Gracias por acompañarnos todo el año.', '', 'Fundación CEDINE · NIT 900.773.102-4 · Bogotá D.C. · WhatsApp +57 317 263 7946'];
    } else {
      tabla = 'donaciones';
      d = (await (await fetch(`${cfg.url}/rest/v1/donaciones?id=eq.${id}&select=id,nombre,email,estado,cert_consecutivo,valor_recibido`, { headers: hs(cfg) })).json())[0];
      if (!d || d.estado !== 'aprobada' || !d.cert_consecutivo) return json({ error: 'Solo se envían certificados de donaciones aprobadas.' }, 400);
      consecutivo = d.cert_consecutivo;
      asunto = `Certificado de donación ${consecutivo} · Fundación CEDINE`;
      cuerpo = [`Hola ${d.nombre}:`, '',
        `Adjuntamos el certificado de donación ${consecutivo} por ${pesos(d.valor_recibido)}, válido para el descuento tributario del artículo 257 del Estatuto Tributario.`,
        '', 'También puedes descargar tus certificados cuando quieras en https://fundacioncedine.org/mis-donaciones', '',
        'Gracias por creer en los niños, niñas y familias que acompañamos.', '',
        'Fundación CEDINE · NIT 900.773.102-4 · Bogotá D.C. · WhatsApp +57 317 263 7946'];
    }

    try {
      await enviarCorreo(env, {
        to: [d.email],
        replyTo: (await destinoAvisos(env)).split(',')[0].trim(),
        subject: asunto,
        text: cuerpo.join('\n'),
        attachments: [{ filename: `${consecutivo}.pdf`, content: pdf, type: 'application/pdf' }]
      });
    } catch (e) {
      return json({ error: e.message }, 424);
    }
    await fetch(`${cfg.url}/rest/v1/${tabla}?id=eq.${id}`, { method: 'PATCH', headers: hs(cfg, { Prefer: 'return=minimal' }),
      body: JSON.stringify(anual ? { enviado_en: new Date().toISOString() } : { cert_enviado_en: new Date().toISOString() }) });
    await fetch(`${cfg.url}/rest/v1/auditoria`, { method: 'POST', headers: hs(cfg, { Prefer: 'return=minimal' }),
      body: JSON.stringify({ usuario: actor.id, usuario_email: actor.email, accion: 'ENVÍO', tabla, registro: consecutivo, despues: { para: d.email } }) }).catch(() => {});
    return json({ ok: true, para: d.email });
  } catch (e) {
    return json({ error: e.message || 'Error inesperado.' }, e.status || 500);
  }
}
