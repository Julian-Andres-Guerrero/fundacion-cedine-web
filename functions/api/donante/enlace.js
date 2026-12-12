/**
 * Fundación CEDINE · Portal del donante · Paso 1: pedir enlace de acceso
 * Ruta: POST /api/donante/enlace   { email }
 * Si el correo tiene donaciones, envía un enlace de acceso válido por 30 minutos.
 * La respuesta es siempre la misma (no revela si un correo está registrado).
 * Límites: 3 enlaces por correo y 6 por visitante cada hora. El enlace no se
 * guarda: solo su huella SHA-256.
 */
import { json, configSupabase, hs } from '../../_lib/servidor.js';
import { enviarCorreo } from '../../_lib/correo.js';

const esCorreo = (c) => /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(c);
async function sha256(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function tokenAleatorio() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const RESPUESTA = { ok: true, mensaje: 'Si ese correo tiene donaciones registradas, te enviamos un enlace de acceso. Revisa tu bandeja de entrada (y la carpeta de spam). El enlace vence en 30 minutos.' };

export async function onRequestPost({ request, env, waitUntil }) {
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'Datos inválidos.' }, 400); }
  const email = String(b.email || '').trim().toLowerCase().slice(0, 150);
  if (!esCorreo(email)) return json({ error: 'Escribe un correo válido.' }, 400);
  if (b.sitio) return json(RESPUESTA);   // trampa para robots

  let cfg;
  try { cfg = configSupabase(env); } catch (e) { return json({ error: 'El portal no está disponible en este momento.' }, 503); }
  const h = hs(cfg);
  const ipHash = await sha256((request.headers.get('CF-Connecting-IP') || 'sin-ip') + '|portal|' + cfg.url);
  const haceUnaHora = encodeURIComponent(new Date(Date.now() - 3600e3).toISOString());

  const [porIp, porCorreo] = await Promise.all([
    fetch(`${cfg.url}/rest/v1/donante_accesos?select=id&ip_hash=eq.${ipHash}&creado_en=gte.${haceUnaHora}`, { headers: h }).then((r) => r.ok ? r.json() : []),
    fetch(`${cfg.url}/rest/v1/donante_accesos?select=id&email=eq.${encodeURIComponent(email)}&creado_en=gte.${haceUnaHora}`, { headers: h }).then((r) => r.ok ? r.json() : [])
  ]);
  if (porIp.length >= 6) return json({ error: 'Hiciste varias solicitudes seguidas. Intenta de nuevo en una hora.' }, 429);
  if (porCorreo.length >= 3) return json(RESPUESTA);

  const r = await fetch(`${cfg.url}/rest/v1/rpc/portal_donante`, { method: 'POST', headers: h, body: JSON.stringify({ p_email: email }) });
  if (!r.ok) return json({ error: 'El portal no está disponible en este momento.' }, 503);
  const datos = await r.json();
  const tiene = (datos.donaciones || []).length + (datos.anuales || []).length > 0;

  const token = tiene ? tokenAleatorio() : null;
  await fetch(`${cfg.url}/rest/v1/donante_accesos`, {
    method: 'POST', headers: hs(cfg, { Prefer: 'return=minimal' }),
    body: JSON.stringify({ email, token_hash: token ? await sha256(token) : null, ip_hash: ipHash, expira_en: new Date(Date.now() + 30 * 60e3).toISOString() })
  });

  if (token) {
    const enlace = 'https://fundacioncedine.org/mis-donaciones#acceso=' + token;
    const envio = enviarCorreo(env, {
      to: [email],
      subject: 'Tu enlace para ver tus donaciones · Fundación CEDINE',
      text: ['Hola:', '', 'Pediste acceso a tus donaciones y certificados en la web de la Fundación CEDINE.', '',
        'Entra con este enlace (vence en 30 minutos):', enlace, '',
        'Si no fuiste tú, ignora este correo: nadie puede entrar sin este enlace.', '',
        'Fundación CEDINE · NIT 900.773.102-4 · Bogotá D.C. · WhatsApp +57 317 263 7946'].join('\n')
    }).catch((e) => console.error('portal correo', e.message));
    if (waitUntil) waitUntil(envio); else await envio;
  }
  return json(RESPUESTA);
}
