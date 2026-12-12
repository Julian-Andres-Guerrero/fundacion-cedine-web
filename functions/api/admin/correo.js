/**
 * Fundación CEDINE · Configuración del correo de la web (Panel → Correo)
 * Ruta: /api/admin/correo
 *   GET   → configuración actual (sin la contraseña: solo si existe y sus últimos 4 caracteres)
 *   PUT   → guarda { servidor, puerto, usuario, remitente_nombre, aviso_correo, activo, clave? }
 *   POST  → { accion: 'probar', para? } envía un correo de prueba
 * Solo administradores (con código de dos pasos si lo tienen activo). La contraseña
 * de aplicación se cifra (AES-256-GCM) antes de guardarse y nunca se devuelve.
 */
import { json, configSupabase, hs, exigirAdministrador, auditar } from '../../_lib/servidor.js';
import { cifrar } from '../../_lib/cifrado.js';
import { enviarCorreo, leerConfigCorreo, olvidarConfigCorreo } from '../../_lib/correo.js';

const esCorreo = (c) => /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(c);
const SERVIDORES = ['smtp.gmail.com', 'smtp-relay.gmail.com'];

function publica(c) {
  c = c || {};
  return {
    servidor: c.servidor || 'smtp.gmail.com', puerto: c.puerto || 465, usuario: c.usuario || '',
    remitente_nombre: c.remitente_nombre || 'Fundación CEDINE', aviso_correo: c.aviso_correo || '',
    activo: !!c.activo, tiene_clave: !!c.clave_cifrada, clave_pista: c.clave_pista || '',
    actualizado_en: c.actualizado_en || null, ultima_prueba: c.ultima_prueba || null, ultima_prueba_ok: c.ultima_prueba_ok
  };
}

async function manejar(request, env, fn) {
  try {
    const cfg = configSupabase(env);
    const actor = await exigirAdministrador(request, cfg, 'configurar el correo');
    return await fn(cfg, actor);
  } catch (e) {
    return json({ error: e.message || 'Error inesperado.' }, e.status || 500);
  }
}

export const onRequestGet = ({ request, env }) => manejar(request, env, async () => {
  const c = await leerConfigCorreo(env, { fresca: true });
  return json(publica(c));
});

export const onRequestPut = ({ request, env }) => manejar(request, env, async (cfg, actor) => {
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'Datos inválidos.' }, 400); }
  const actual = await leerConfigCorreo(env, { fresca: true }) || {};
  const servidor = String(b.servidor || 'smtp.gmail.com').trim().toLowerCase();
  const puerto = Number(b.puerto) || 465;
  const usuario = String(b.usuario || '').trim().toLowerCase();
  const remitente = String(b.remitente_nombre || 'Fundación CEDINE').replace(/[\r\n]+/g, ' ').replace(/[<>"]/g, '').trim().slice(0, 80) || 'Fundación CEDINE';
  const avisos = String(b.aviso_correo || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const clave = typeof b.clave === 'string' ? b.clave.replace(/\s+/g, '') : '';

  if (!SERVIDORES.includes(servidor)) return json({ error: 'Servidor no permitido. Usa smtp.gmail.com.' }, 400);
  if (![465, 587].includes(puerto)) return json({ error: 'El puerto debe ser 465 (recomendado) o 587.' }, 400);
  if (!esCorreo(usuario)) return json({ error: 'Escribe el correo de la cuenta que envía (por ejemplo contacto@fundacioncedine.org).' }, 400);
  if (avisos.length > 5 || avisos.some((x) => !esCorreo(x))) return json({ error: 'Revisa los correos que reciben los avisos (máximo 5, separados por coma).' }, 400);
  if (clave && !/^[A-Za-z]{16}$/.test(clave)) return json({ error: 'La contraseña de aplicación de Google tiene 16 letras (puedes pegarla con o sin espacios).' }, 400);
  if (b.activo && !clave && !actual.clave_cifrada) return json({ error: 'Para activar el envío, pega la contraseña de aplicación.' }, 400);

  const fila = {
    id: 1, servidor, puerto, usuario, remitente_nombre: remitente, aviso_correo: avisos.join(', ') || null,
    activo: !!b.activo, actualizado_en: new Date().toISOString(), actualizado_por: actor.id
  };
  if (clave) { fila.clave_cifrada = await cifrar(clave, cfg.secreta); fila.clave_pista = clave.slice(-4); }
  if (b.borrar_clave) { fila.clave_cifrada = null; fila.clave_pista = null; fila.activo = false; }

  const r = await fetch(`${cfg.url}/rest/v1/config_correo?on_conflict=id`, {
    method: 'POST', headers: hs(cfg, { Prefer: 'resolution=merge-duplicates,return=representation' }), body: JSON.stringify(fila)
  });
  if (!r.ok) {
    const t = await r.text();
    if (/config_correo/.test(t) && /exist|schema cache/i.test(t)) return json({ error: 'Falta crear la tabla: ejecuta 08-config-correo.sql en Supabase.' }, 500);
    return json({ error: 'No se pudo guardar: ' + t.slice(0, 160) }, 500);
  }
  olvidarConfigCorreo();
  await auditar(cfg, actor, 'CONFIGURACIÓN', 'correo', { servidor, puerto, usuario, aviso_correo: fila.aviso_correo, activo: fila.activo, cambio_clave: !!clave || !!b.borrar_clave });
  return json(publica((await r.json())[0]));
});

export const onRequestPost = ({ request, env }) => manejar(request, env, async (cfg, actor) => {
  let b = {};
  try { b = await request.json(); } catch (e) {}
  if (b.accion !== 'probar') return json({ error: 'Acción no válida.' }, 400);
  const para = esCorreo(String(b.para || '').trim()) ? String(b.para).trim() : actor.email;
  const c = await leerConfigCorreo(env, { fresca: true });
  if (!c || !c.usuario || !c.clave_cifrada) return json({ error: 'Primero guarda el correo y la contraseña de aplicación.' }, 400);
  let ok = true, mensaje = '';
  try {
    await enviarCorreo(env, {
      config: { ...c, activo: true },   // la prueba funciona aunque el envío aún esté desactivado
      to: [para],
      subject: 'Prueba de correo · Web Fundación CEDINE',
      text: ['¡Funciona! Este es un correo de prueba enviado desde la web de la Fundación CEDINE.', '',
        'Cuenta que envía: ' + c.usuario, 'Solicitado por: ' + actor.email, 'Fecha: ' + new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' }), '',
        'Si lo recibiste, ya puedes activar el envío en Panel → Correo.'].join('\n')
    });
  } catch (e) { ok = false; mensaje = e.message; }
  await fetch(`${cfg.url}/rest/v1/config_correo?id=eq.1`, { method: 'PATCH', headers: hs(cfg, { Prefer: 'return=minimal' }),
    body: JSON.stringify({ ultima_prueba: new Date().toISOString(), ultima_prueba_ok: ok }) }).catch(() => {});
  await auditar(cfg, actor, 'PRUEBA', 'correo', { para, ok });
  return ok ? json({ ok: true, para }) : json({ error: mensaje }, 502);
});
