/*!
 * Fundación CEDINE · Envío de correo desde contacto@fundacioncedine.org
 *
 * 1) Principal: Gmail SMTP con contraseña de aplicación, configurado desde
 *    Panel → Correo (tabla config_correo; la contraseña se guarda cifrada y
 *    solo el servidor puede leerla). Lo enviado queda en «Enviados» de contacto@.
 * 2) Respaldo opcional por variables de Cloudflare: GMAIL_CLIENT_ID/SECRET/REFRESH_TOKEN
 *    (API de Gmail) o RESEND_API_KEY.
 * Este archivo no exporta onRequest, así que no es una ruta pública.
 */
import { configSupabase, hs } from './servidor.js';
import { descifrar } from './cifrado.js';
import { enviarSmtp } from './smtp.js';
const REMITENTE = 'Fundación CEDINE <contacto@fundacioncedine.org>';
const enc = new TextEncoder();

function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const b64Texto = (t) => b64(enc.encode(String(t)));
const sinSaltos = (s) => String(s || '').replace(/[\r\n\t]+/g, ' ').trim();   // evita inyección de encabezados
const encabezado = (t) => (/^[\x20-\x7e]*$/.test(t) ? t : '=?UTF-8?B?' + b64Texto(t) + '?=');
const lineas76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');
const esCorreo = (c) => /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(c);

function direccion(d) {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(sinSaltos(d));
  if (!m) return sinSaltos(d);
  const nombre = m[1].replace(/["\\]/g, '');
  return (nombre ? encabezado(nombre) + ' ' : '') + '<' + m[2] + '>';
}

/** Arma el mensaje MIME (RFC 5322) con texto UTF-8 y adjuntos en base64. */
export function armarMime({ from, to, replyTo, subject, text, html, attachments = [], cabeceras = {} }) {
  const cab = [
    'From: ' + direccion(from),
    'To: ' + to.join(', '),
    ...(replyTo ? ['Reply-To: ' + replyTo] : []),
    'Subject: ' + encabezado(sinSaltos(subject)),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + crypto.randomUUID() + '@fundacioncedine.org>',
    ...Object.entries(cabeceras).map(([k, v]) => k.replace(/[^A-Za-z-]/g, '') + ': ' + sinSaltos(v)),
    'MIME-Version: 1.0'
  ];
  const parteTexto = ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lineas76(b64Texto(text))].join('\r\n');
  let cuerpo = parteTexto;
  if (html) {   // texto + HTML (el cliente de correo muestra el que soporte)
    const alt = 'alt_' + crypto.randomUUID().replace(/-/g, '');
    const parteHtml = ['Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lineas76(b64Texto(html))].join('\r\n');
    cuerpo = 'Content-Type: multipart/alternative; boundary="' + alt + '"\r\n\r\n' +
      '--' + alt + '\r\n' + parteTexto + '\r\n--' + alt + '\r\n' + parteHtml + '\r\n--' + alt + '--\r\n';
  }
  if (!attachments.length) return cab.join('\r\n') + '\r\n' + cuerpo;
  const lim = 'cedine_' + crypto.randomUUID().replace(/-/g, '');
  const partes = [cuerpo].concat(attachments.map((a) => {
    const nombre = sinSaltos(a.filename).replace(/["\\]/g, '') || 'adjunto.pdf';
    return ['Content-Type: ' + (a.type || 'application/pdf') + '; name="' + nombre + '"',
      'Content-Disposition: attachment; filename="' + nombre + '"',
      'Content-Transfer-Encoding: base64', '', lineas76(String(a.content).replace(/\s+/g, ''))].join('\r\n');
  }));
  return cab.concat(['Content-Type: multipart/mixed; boundary="' + lim + '"', '']).join('\r\n') + '\r\n' +
    partes.map((p) => '--' + lim + '\r\n' + p).join('\r\n') + '\r\n--' + lim + '--\r\n';
}

let cacheCfg = null;   // configuración SMTP leída de la base (se refresca cada 60 s)
export async function leerConfigCorreo(env, { fresca = false } = {}) {
  if (!fresca && cacheCfg && cacheCfg.vence > Date.now()) return cacheCfg.datos;
  let datos = null;
  try {
    const cfg = configSupabase(env);
    const r = await fetch(`${cfg.url}/rest/v1/config_correo?id=eq.1&select=*`, { headers: hs(cfg) });
    if (r.ok) datos = (await r.json())[0] || null;
  } catch (e) { datos = null; }
  cacheCfg = { datos, vence: Date.now() + 60000 };
  return datos;
}
export function olvidarConfigCorreo() { cacheCfg = null; }
const smtpListo = (c) => !!(c && c.activo && c.usuario && c.clave_cifrada);

/** Correo(s) que reciben los avisos de la web (donaciones y mensajes). */
export async function destinoAvisos(env) {
  const c = await leerConfigCorreo(env);
  return (c && c.aviso_correo) || env.AVISO_CORREO || 'contacto@fundacioncedine.org';
}

const gmailListo = (env) => !!(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
export const correoConfigurado = async (env) => smtpListo(await leerConfigCorreo(env)) || gmailListo(env) || !!env.RESEND_API_KEY;

let tokenCache = null;   // se reutiliza mientras el Worker siga vivo (~1 h)
async function tokenGmail(env) {
  if (tokenCache && tokenCache.vence > Date.now() + 60000) return tokenCache.token;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: 'refresh_token' })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    tokenCache = null;
    throw new Error(j.error === 'invalid_grant'
      ? 'La autorización de Gmail venció o fue revocada. Hay que volver a autorizar contacto@ y actualizar GMAIL_REFRESH_TOKEN.'
      : 'Google no autorizó el envío (' + (j.error || ('HTTP ' + r.status)) + ').');
  }
  tokenCache = { token: j.access_token, vence: Date.now() + (j.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

/**
 * Envía un correo. msg: { to: string|string[], replyTo?, subject, text, attachments?: [{ filename, content(base64), type? }] }
 * Devuelve { ok: true, via } o lanza un Error con un mensaje en español.
 */
export async function enviarCorreo(env, msg) {
  const to = (Array.isArray(msg.to) ? msg.to : String(msg.to || '').split(',')).map((x) => sinSaltos(x)).filter(esCorreo);
  if (!to.length) throw new Error('No hay un destinatario válido.');
  const replyTo = msg.replyTo && esCorreo(sinSaltos(msg.replyTo)) ? sinSaltos(msg.replyTo) : null;
  const c = msg.config || await leerConfigCorreo(env);

  if (smtpListo(c)) {
    // Gmail solo permite enviar como la cuenta autenticada (o sus alias)
    const from = (c.remitente_nombre || 'Fundación CEDINE') + ' <' + c.usuario + '>';
    const mime = armarMime({ from, to, replyTo, subject: msg.subject, text: msg.text, html: msg.html, attachments: msg.attachments || [], cabeceras: msg.cabeceras || {} });
    const clave = await descifrar(c.clave_cifrada, configSupabase(env).secreta);
    await enviarSmtp({ host: c.servidor || 'smtp.gmail.com', puerto: c.puerto || 465, usuario: c.usuario, clave, de: c.usuario, para: to, mime, conectar: msg.conectar });
    return { ok: true, via: 'smtp' };
  }

  const from = env.AVISO_REMITENTE || REMITENTE;
  if (gmailListo(env)) {
    const mime = armarMime({ from, to, replyTo, subject: msg.subject, text: msg.text, html: msg.html, attachments: msg.attachments || [], cabeceras: msg.cabeceras || {} });
    const token = await tokenGmail(env);
    // Carga «media»: admite mensajes de hasta 35 MB (certificados con adjunto)
    const r = await fetch('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'message/rfc822' }, body: mime
    });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      if (r.status === 401) tokenCache = null;
      throw new Error('Gmail rechazó el envío (HTTP ' + r.status + '): ' + t.slice(0, 160));
    }
    return { ok: true, via: 'gmail' };
  }

  if (env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, ...(replyTo ? { reply_to: replyTo } : {}), subject: sinSaltos(msg.subject), text: msg.text, ...(msg.html ? { html: msg.html } : {}),
        ...(msg.attachments && msg.attachments.length ? { attachments: msg.attachments.map((a) => ({ filename: a.filename, content: a.content })) } : {}) })
    });
    if (!r.ok) throw new Error('El servicio de correo rechazó el envío: ' + (await r.text().catch(() => '')).slice(0, 160));
    return { ok: true, via: 'resend' };
  }

  throw new Error('El envío de correos no está configurado. Un administrador debe configurarlo en Panel → Correo.');
}

