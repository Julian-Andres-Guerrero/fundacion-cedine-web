/**
 * Fundación CEDINE · Utilidades compartidas de las funciones del servidor
 * (sin onRequest: no es una ruta pública).
 */
export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

export function configSupabase(env) {
  const url = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const secreta = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
  const publica = env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || '';
  if (!url || !secreta) { const e = new Error('Faltan variables de Supabase en Cloudflare.'); e.status = 503; throw e; }
  return { url, secreta, publica };
}

export function hs(cfg, extra = {}) {
  const h = { apikey: cfg.secreta, 'Content-Type': 'application/json', ...extra };
  if (cfg.secreta.startsWith('eyJ')) h.Authorization = 'Bearer ' + cfg.secreta;
  return h;
}

function error(msg, status) { const e = new Error(msg); e.status = status; return e; }

/** Exige sesión de administrador activo (y código de dos pasos si lo tiene activado). */
export function exigirAdministrador(request, cfg, accion = 'hacer esto') {
  return exigirRol(request, cfg, ['administrador'], 'Solo un administrador puede ' + accion + '.');
}

/** Exige sesión activa con alguno de los roles indicados (y código de dos pasos si lo tiene activado). */
export async function exigirRol(request, cfg, roles, mensaje = 'No tienes permiso para esta acción.') {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) throw error('Debes iniciar sesión.', 401);
  if (!cfg.publica) throw error('Faltan variables de Supabase en Cloudflare.', 503);
  const r = await fetch(cfg.url + '/auth/v1/user', { headers: { apikey: cfg.publica, Authorization: 'Bearer ' + token } });
  if (!r.ok) throw error('Tu sesión expiró. Vuelve a iniciar sesión.', 401);
  const u = await r.json();
  if ((u.factors || []).some((f) => f.status === 'verified')) {
    let aal = 'aal1';
    try { aal = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal || 'aal1'; } catch (e) {}
    if (aal !== 'aal2') throw error('Ingresa tu código de verificación en dos pasos para continuar.', 401);
  }
  const p = await (await fetch(`${cfg.url}/rest/v1/perfiles?id=eq.${encodeURIComponent(u.id)}&select=rol,activo,email,nombre`, { headers: hs(cfg) })).json();
  if (!p[0] || !p[0].activo || !roles.includes(p[0].rol)) throw error(mensaje, 403);
  return { id: u.id, email: p[0].email || u.email, nombre: p[0].nombre || '', rol: p[0].rol };
}

export async function auditar(cfg, actor, accion, registro, despues, tabla = 'config_correo') {
  await fetch(`${cfg.url}/rest/v1/auditoria`, {
    method: 'POST', headers: hs(cfg, { Prefer: 'return=minimal' }),
    body: JSON.stringify({ usuario: actor.id, usuario_email: actor.email, accion, tabla, registro, despues })
  }).catch(() => {});
}
