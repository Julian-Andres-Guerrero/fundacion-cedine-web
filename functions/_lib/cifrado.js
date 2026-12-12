/**
 * Fundación CEDINE · Cifrado de secretos guardados en la base de datos
 * AES-256-GCM con una llave derivada (HKDF-SHA-256) de SUPABASE_SECRET_KEY,
 * que solo existe en Cloudflare. Si esa llave se rota, hay que volver a
 * escribir la contraseña de aplicación en el panel.
 */
const enc = new TextEncoder(), dec = new TextDecoder();
const aB64 = (b) => { let s = ''; b = new Uint8Array(b); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function llave(maestra) {
  if (!maestra) throw new Error('Falta SUPABASE_SECRET_KEY para cifrar.');
  const base = await crypto.subtle.importKey('raw', enc.encode(maestra), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('fundacioncedine.org'), info: enc.encode('cedine-correo-v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function cifrar(texto, maestra) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await llave(maestra), enc.encode(texto));
  return 'v1:' + aB64(iv) + ':' + aB64(ct);
}

export async function descifrar(valor, maestra) {
  const [v, iv, ct] = String(valor || '').split(':');
  if (v !== 'v1' || !iv || !ct) throw new Error('Contraseña guardada con un formato desconocido.');
  try {
    return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(iv) }, await llave(maestra), deB64(ct)));
  } catch (e) {
    throw new Error('No se pudo leer la contraseña de aplicación guardada (¿cambió la llave de Supabase?). Vuelve a escribirla en Panel → Correo.');
  }
}
