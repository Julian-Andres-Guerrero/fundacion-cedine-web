/**
 * Fundación CEDINE · Responder un mensaje de Contáctenos desde el panel
 * Ruta: POST /api/admin/responder-mensaje   { id, asunto, cuerpo }
 * Administrador o secretaría (con código de dos pasos si lo tienen activo).
 * El destinatario sale de la base de datos (nunca del navegador). Se envía desde
 * contacto@ con la firma ejecutiva, se cita el mensaje original y queda en el
 * historial (contacto_respuestas) y en Auditoría.
 */
import { json, configSupabase, hs, exigirRol, auditar } from '../../_lib/servidor.js';
import { enviarCorreo, destinoAvisos, correoConfigurado } from '../../_lib/correo.js';
import { firmaHtml, firmaTexto, escaparHtml as esc } from '../../_lib/firma.js';

const fechaCO = (f) => new Date(f).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' });

export async function onRequestPost({ request, env }) {
  try {
    const cfg = configSupabase(env);
    const actor = await exigirRol(request, cfg, ['administrador', 'secretaria'], 'Solo administración y secretaría pueden responder mensajes.');
    if (!(await correoConfigurado(env))) return json({ error: 'El envío de correos no está configurado. Un administrador debe configurarlo en Panel → Correo.' }, 400);

    let b;
    try { b = await request.json(); } catch (e) { return json({ error: 'Datos inválidos.' }, 400); }
    const id = String(b.id || '');
    const asunto = String(b.asunto || '').replace(/[\r\n]+/g, ' ').trim();
    const cuerpo = String(b.cuerpo || '').replace(/\r\n/g, '\n').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Mensaje inválido.' }, 400);
    if (asunto.length < 3 || asunto.length > 150) return json({ error: 'El asunto debe tener entre 3 y 150 caracteres.' }, 400);
    if (cuerpo.length < 5 || cuerpo.length > 5000) return json({ error: 'Escribe la respuesta (máximo 5.000 caracteres).' }, 400);

    const m = (await (await fetch(`${cfg.url}/rest/v1/contactos?id=eq.${id}&select=id,radicado,nombre,correo,mensaje,creado_en,estado`, { headers: hs(cfg) })).json())[0];
    if (!m) return json({ error: 'El mensaje no existe.' }, 404);

    const responsable = { nombre: actor.nombre || 'Equipo de Atención', cargo: 'Fundación CEDINE' };
    const original = String(m.mensaje || '');
    const texto = [cuerpo, '', firmaTexto(responsable), '', `— Mensaje original ${m.radicado} · ${fechaCO(m.creado_en)} —`,
      original.split('\n').map((l) => '> ' + l).join('\n')].join('\n');
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#2B2B2B;">` +
      esc(cuerpo).replace(/\n/g, '<br>') + `</div><br>` + firmaHtml(responsable) +
      `<div style="margin-top:22px;padding:10px 14px;border-left:3px solid #CBD5E1;color:#5B6472;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;line-height:1.5;">` +
      `<div style="font-weight:bold;margin-bottom:4px;">Tu mensaje ${esc(m.radicado)} · ${esc(fechaCO(m.creado_en))}</div>${esc(original).replace(/\n/g, '<br>')}</div>`;

    try {
      await enviarCorreo(env, {
        to: [m.correo], replyTo: (await destinoAvisos(env)).split(',')[0].trim(),
        subject: asunto, text: texto, html,
        cabeceras: { 'X-CEDINE-Radicado': m.radicado }
      });
    } catch (e) {
      return json({ error: e.message }, 424);
    }

    const ahora = new Date().toISOString();
    const ins = await fetch(`${cfg.url}/rest/v1/contacto_respuestas`, {
      method: 'POST', headers: hs(cfg, { Prefer: 'return=representation' }),
      body: JSON.stringify({ contacto_id: m.id, enviado_por: actor.id, enviado_por_email: actor.email, para: m.correo, asunto, cuerpo })
    });
    const fila = ins.ok ? (await ins.json())[0] : null;
    await fetch(`${cfg.url}/rest/v1/contactos?id=eq.${m.id}`, {
      method: 'PATCH', headers: hs(cfg, { Prefer: 'return=minimal' }),
      body: JSON.stringify({ respondido_en: ahora, ...(m.estado === 'nuevo' ? { estado: 'en_gestion' } : {}) })
    });
    await auditar(cfg, actor, 'RESPUESTA', m.radicado, { para: m.correo, asunto }, 'contactos');
    return json({ ok: true, para: m.correo, respuesta: fila, guardado: !!fila });
  } catch (e) {
    return json({ error: e.message || 'Error inesperado.' }, e.status || 500);
  }
}
