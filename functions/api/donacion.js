/**
 * Fundación CEDINE · Reporte de donación para solicitar el certificado tributario
 * Ruta: POST /api/donacion  (multipart/form-data, con el comprobante adjunto)
 *
 * Variables de Cloudflare: SUPABASE_URL, SUPABASE_SECRET_KEY
 * Opcionales: TURNSTILE_SECRET, RESEND_API_KEY, AVISO_CORREO, AVISO_REMITENTE
 *
 * El comprobante se guarda en el bucket PRIVADO "comprobantes"; la donación queda
 * "pendiente" hasta que un administrador la verifique contra el extracto bancario.
 * Ley 1581 de 2012: se exige la autorización de tratamiento de datos.
 */

// Solo se certifican donaciones a la cuenta Bancolombia de la fundación (o en especie)
const MEDIOS = ['breb', 'transferencia', 'consignacion', 'especie'];
const DOCS = ['CC', 'CE', 'NIT', 'PAS', 'PPT'];
const MAX_ARCHIVO = 5 * 1024 * 1024;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}
const limpiar = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);

async function sha256(texto) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function origenPermitido(request) {
  const origen = request.headers.get('Origin') || '';
  try {
    const h = new URL(origen).hostname;
    return h === 'fundacioncedine.org' || h.endsWith('.fundacioncedine.org') || h.endsWith('.pages.dev') || h === 'localhost' || h === '127.0.0.1';
  } catch (e) { return false; }
}

// Tipo real del archivo por sus primeros bytes (no se confía en la extensión)
function tipoArchivo(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['image/jpeg', 'jpg'];
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ['image/png', 'png'];
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return ['image/webp', 'webp'];
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return ['application/pdf', 'pdf'];
  return null;
}

const pesos = (n) => '$' + Number(n).toLocaleString('es-CO');

export async function onRequestPost({ request, env, waitUntil }) {
  const url = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const secreta = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !secreta) return json({ error: 'El reporte de donaciones no está configurado todavía. Escríbenos por WhatsApp.' }, 503);
  if (!origenPermitido(request)) return json({ error: 'Solicitud no permitida.' }, 403);

  let f;
  try { f = await request.formData(); } catch (e) { return json({ error: 'Datos inválidos.' }, 400); }
  const g = (k, max) => limpiar(f.get(k), max || 200);

  if (g('sitio_web') || Number(g('t')) < 4000) return json({ ok: true, radicado: 'DON-OK' });

  if (env.TURNSTILE_SECRET) {
    const v = new FormData();
    v.append('secret', env.TURNSTILE_SECRET);
    v.append('response', g('turnstile', 2048));
    v.append('remoteip', request.headers.get('CF-Connecting-IP') || '');
    let ok = false;
    try { ok = (await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: v })).json()).success === true; } catch (e) {}
    if (!ok) return json({ error: 'No pudimos verificar que no eres un robot. Recarga la página e intenta de nuevo.' }, 400);
  }

  const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); // Bogotá (UTC-5)
  const d = {
    tipo_persona: g('tipo_persona', 10),
    tipo_documento: g('tipo_documento', 4).toUpperCase(),
    documento: g('documento', 25).replace(/[^0-9A-Za-z-]/g, '').toUpperCase(),
    nombre: g('nombre', 150),
    email: g('email', 254).toLowerCase(),
    telefono: g('telefono', 30) || null,
    ciudad: g('ciudad', 80) || null,
    direccion: g('direccion', 150) || null,
    clase_bien: g('clase_bien', 10) || 'dinero',
    descripcion_especie: g('descripcion_especie', 500) || null,
    valor_reportado: Math.round(Number(g('valor', 20).replace(/[^\d]/g, ''))),
    fecha_donacion: g('fecha', 10),
    medio: g('medio', 20),
    referencia: g('referencia', 80) || null,
    campana_id: g('campana_id', 36) || null,
    destinacion: g('destinacion', 400) || null,
    mensaje: g('mensaje', 500) || null,
    autoriza_datos: g('acepta', 5) === 'true',
    origen: 'web'
  };

  if (!['natural', 'juridica'].includes(d.tipo_persona)) return json({ error: 'Indica si eres persona natural o empresa.' }, 400);
  if (!DOCS.includes(d.tipo_documento)) return json({ error: 'Elige el tipo de documento.' }, 400);
  if (d.tipo_persona === 'juridica' && d.tipo_documento !== 'NIT') return json({ error: 'Para empresas el documento debe ser NIT.' }, 400);
  if (d.documento.length < 4) return json({ error: 'Escribe tu número de documento o NIT.' }, 400);
  if (d.nombre.length < 3) return json({ error: 'Escribe tu nombre completo o la razón social.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return json({ error: 'El correo no es válido: allí te enviaremos el certificado.' }, 400);
  if (!['dinero', 'especie'].includes(d.clase_bien)) return json({ error: 'Indica el tipo de donación.' }, 400);
  if (d.clase_bien === 'especie' && !d.descripcion_especie) return json({ error: 'Describe los bienes donados.' }, 400);
  if (!(d.valor_reportado >= 1000) || d.valor_reportado > 10000000000) return json({ error: 'Escribe el valor donado en pesos.' }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha_donacion) || d.fecha_donacion > hoy || d.fecha_donacion < '2014-01-01') return json({ error: 'La fecha de la donación no es válida.' }, 400);
  if (d.medio === 'nequi' || d.medio === 'daviplata') return json({ error: 'Las donaciones por Nequi o Daviplata no reciben certificado tributario. Se certifican las donaciones por Bre-B a la llave @cedine o a la cuenta de ahorros Bancolombia 589-000053-75.' }, 400);
  if (!MEDIOS.includes(d.medio)) return json({ error: 'Indica cómo hiciste la donación.' }, 400);
  if (d.clase_bien === 'dinero' && d.medio === 'especie') d.medio = 'transferencia';
  if (d.clase_bien === 'especie') d.medio = 'especie';
  if (d.campana_id && !/^[0-9a-f-]{36}$/i.test(d.campana_id)) d.campana_id = null;
  if (!d.autoriza_datos) return json({ error: 'Debes autorizar el tratamiento de tus datos para emitir el certificado.' }, 400);

  const h = { apikey: secreta };
  if (secreta.startsWith('eyJ')) h.Authorization = 'Bearer ' + secreta;

  // Límite: 3 reportes por visitante cada 10 minutos (se guarda solo una huella, no la IP)
  const huella = await sha256((request.headers.get('CF-Connecting-IP') || 'sin-ip') + '|' + (env.CONTACTO_SAL || url));
  try {
    const desde = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const r = await fetch(`${url}/rest/v1/donaciones?select=id&ip=eq.${huella}&creado_en=gte.${encodeURIComponent(desde)}`, { headers: h });
    if (r.ok && (await r.json()).length >= 3) return json({ error: 'Recibimos varios reportes tuyos hace poco. Intenta de nuevo en unos minutos.' }, 429);
  } catch (e) {}

  // La campaña debe existir y estar publicada
  if (d.campana_id) {
    try {
      const r = await fetch(`${url}/rest/v1/campanas?select=nombre&id=eq.${d.campana_id}&publicada=eq.true`, { headers: h });
      const c = r.ok ? await r.json() : [];
      if (!c.length) d.campana_id = null; else d._campana = c[0].nombre;
    } catch (e) { d.campana_id = null; }
  }

  // Comprobante (obligatorio para dinero; opcional para especie)
  const archivo = f.get('comprobante');
  let path = null;
  if (archivo && typeof archivo === 'object' && archivo.size) {
    if (archivo.size > MAX_ARCHIVO) return json({ error: 'El comprobante pesa más de 5 MB. Envía una captura o un PDF más liviano.' }, 400);
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const tipo = tipoArchivo(bytes);
    if (!tipo) return json({ error: 'El comprobante debe ser una imagen (JPG, PNG, WEBP) o un PDF.' }, 400);
    path = `${hoy.slice(0, 4)}/${crypto.randomUUID()}.${tipo[1]}`;
    const up = await fetch(`${url}/storage/v1/object/comprobantes/${path}`, {
      method: 'POST', headers: { ...h, 'Content-Type': tipo[0], 'x-upsert': 'false' }, body: bytes
    });
    if (!up.ok) return json({ error: 'No pudimos guardar el comprobante. Intenta de nuevo.' }, 502);
  } else if (d.clase_bien === 'dinero') {
    return json({ error: 'Adjunta el comprobante de la transferencia o consignación.' }, 400);
  }

  const campana = d._campana; delete d._campana;
  const ins = await fetch(`${url}/rest/v1/donaciones?select=radicado`, {
    method: 'POST',
    headers: { ...h, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ ...d, comprobante_path: path, ip: huella })
  });
  if (!ins.ok) {
    if (path) await fetch(`${url}/storage/v1/object/comprobantes/${path}`, { method: 'DELETE', headers: h }).catch(() => {});
    return json({ error: 'No pudimos registrar tu donación en este momento. Escríbenos por WhatsApp al +57 317 263 7946.' }, 502);
  }
  const radicado = ((await ins.json())[0] || {}).radicado || '';

  // Correos (no retrasan la respuesta)
  if (env.RESEND_API_KEY) {
    const de = env.AVISO_REMITENTE || 'Fundación CEDINE <contacto@fundacioncedine.org>';
    const enviar = (cuerpo) => fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo)
    }).catch(() => {});
    const tareas = [enviar({
      from: de, to: [d.email], subject: `Recibimos tu donación · ${radicado} · Fundación CEDINE`,
      text: [`Hola ${d.nombre}:`, '', `¡Gracias por apoyar a la Fundación CEDINE! Recibimos el reporte de tu donación por ${pesos(d.valor_reportado)} (radicado ${radicado}).`,
        'Vamos a verificarla con nuestro extracto bancario y te enviaremos el certificado de donación a este correo.', '',
        'Si tienes preguntas, escríbenos por WhatsApp al +57 317 263 7946.', '', 'Fundación CEDINE · NIT 900.773.102-4 · Bogotá D.C.'].join('\n')
    })];
    const avisoA = env.AVISO_CORREO || 'contacto@fundacioncedine.org';
    tareas.push(enviar({
      from: de, to: avisoA.split(',').map((x) => x.trim()), reply_to: d.email,
      subject: `Nueva donación por verificar ${radicado} · ${pesos(d.valor_reportado)} · ${d.nombre}`,
      text: [`Radicado: ${radicado}`, `Donante: ${d.nombre} (${d.tipo_documento} ${d.documento})`, `Valor reportado: ${pesos(d.valor_reportado)}`,
        `Fecha: ${d.fecha_donacion} · Medio: ${d.medio}${d.referencia ? ' · Ref. ' + d.referencia : ''}`, `Campaña: ${campana || '—'}`, '',
        'Verifícala contra el extracto y emite el certificado en https://fundacioncedine.org/admin/#donaciones',
        'Contiene datos personales: trátalos según la Política POL-001.'].join('\n')
    }));
    if (waitUntil) waitUntil(Promise.all(tareas));
  }
  return json({ ok: true, radicado }, 201);
}
