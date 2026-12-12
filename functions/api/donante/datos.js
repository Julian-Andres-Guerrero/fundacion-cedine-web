/**
 * Fundación CEDINE · Portal del donante · Paso 2: ver donaciones y certificados
 * Ruta: GET /api/donante/datos   (Authorization: Bearer <token del enlace>)
 * Devuelve las donaciones del correo y enlaces de descarga temporales (10 min)
 * para los certificados archivados. No devuelve documento, teléfono ni dirección.
 */
import { json, configSupabase, hs } from '../../_lib/servidor.js';

async function sha256(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function onRequestGet({ request, env }) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return json({ error: 'El enlace no es válido. Pide uno nuevo.' }, 401);
  let cfg;
  try { cfg = configSupabase(env); } catch (e) { return json({ error: 'El portal no está disponible en este momento.' }, 503); }
  const h = hs(cfg);

  const acc = (await (await fetch(`${cfg.url}/rest/v1/donante_accesos?select=id,email,expira_en,usado_en&token_hash=eq.${await sha256(token)}`, { headers: h })).json())[0];
  if (!acc || new Date(acc.expira_en) < new Date()) return json({ error: 'El enlace venció. Pide uno nuevo: llega a tu correo en segundos.' }, 401);
  if (!acc.usado_en) fetch(`${cfg.url}/rest/v1/donante_accesos?id=eq.${acc.id}`, { method: 'PATCH', headers: hs(cfg, { Prefer: 'return=minimal' }), body: JSON.stringify({ usado_en: new Date().toISOString() }) }).catch(() => {});

  const r = await fetch(`${cfg.url}/rest/v1/rpc/portal_donante`, { method: 'POST', headers: h, body: JSON.stringify({ p_email: acc.email }) });
  if (!r.ok) return json({ error: 'El portal no está disponible en este momento.' }, 503);
  const d = await r.json();

  async function firmar(path) {
    if (!path || !/^donaciones\/\d{4}\/CD[OA]-\d{4}-\d{4}\.pdf$/.test(path)) return null;
    const s = await fetch(`${cfg.url}/storage/v1/object/sign/documentos/${path}`, { method: 'POST', headers: h, body: JSON.stringify({ expiresIn: 600 }) });
    if (!s.ok) return null;
    const j = await s.json();
    return j.signedURL ? cfg.url + '/storage/v1' + j.signedURL + '&download=' : null;
  }
  const limpiar = async (x) => { const url = await firmar(x.pdf_path); delete x.pdf_path; return { ...x, descarga: url }; };
  return json({
    email: acc.email,
    expira: acc.expira_en,
    donaciones: await Promise.all((d.donaciones || []).map(limpiar)),
    anuales: await Promise.all((d.anuales || []).map(limpiar))
  });
}
