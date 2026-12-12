/**
 * Fundación CEDINE · Firma ejecutiva de los correos que envía la web
 * (misma firma de PUBLICIDAD/FIRMA CORREO CEDINE.html). Sin onRequest: no es ruta pública.
 */
const LOGO = 'https://fundacioncedine.org/assets/img/firma/cedine-firma-logo.png';
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const AZUL = '#1C4B7C', NARANJA = '#B85400', VERDE = '#3D6B1E', GRIS = '#5B6472';
const A = `color:${AZUL};text-decoration:none;`;

export function firmaHtml({ nombre = 'Equipo de Atención', cargo = 'Fundación CEDINE', correo = 'contacto@fundacioncedine.org' } = {}) {
  const fila = (etq, contenido) => `<tr><td style="padding:0 8px 0 0;font-size:11px;font-weight:bold;color:${VERDE};vertical-align:top;line-height:19px;">${etq}</td><td style="font-size:12.5px;color:#2B2B2B;line-height:19px;">${contenido}</td></tr>`;
  const barra = ['#F79638', '#91BE66', '#1C4B7C'].map((c) => `<tr><td style="width:4px;height:36px;background:${c};font-size:0;line-height:0;">&nbsp;</td></tr>`).join('');
  return `<table cellpadding="0" cellspacing="0" border="0" style="font-family:Arial,Helvetica,sans-serif;color:#2B2B2B;border-collapse:collapse;"><tr>` +
    `<td style="vertical-align:middle;padding:0 16px 0 0;"><a href="https://fundacioncedine.org" style="text-decoration:none;"><img src="${LOGO}" width="100" height="94" alt="Fundación CEDINE" style="display:block;border:0;width:100px;height:94px;"></a></td>` +
    `<td style="vertical-align:middle;padding:0;"><table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${barra}</table></td>` +
    `<td style="vertical-align:middle;padding:0 0 0 16px;">` +
    `<div style="font-size:17px;font-weight:bold;color:${AZUL};line-height:22px;">${esc(nombre)}</div>` +
    (cargo ? `<div style="font-size:12.5px;font-weight:bold;color:${NARANJA};line-height:18px;">${esc(cargo)}</div>` : '') +
    `<div style="font-size:11.5px;color:${GRIS};line-height:17px;padding:0 0 7px 0;">Fundación Centro de Diagnóstico de Necesidades Educativas · NIT 900.773.102-4</div>` +
    `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">` +
    fila('TEL', `<a href="tel:+576019087403" style="${A}">(601) 908 7403</a> &nbsp;·&nbsp; <a href="https://wa.me/573172637946" style="${A}">WhatsApp 317 263 7946</a>`) +
    fila('EMAIL', `<a href="mailto:${esc(correo)}" style="${A}">${esc(correo)}</a>`) +
    fila('WEB', `<a href="https://fundacioncedine.org" style="${A}font-weight:bold;">fundacioncedine.org</a>`) +
    fila('DIR', 'Calle 11 A No. 35-23 · Bogotá D.C., Colombia') +
    `</table></td></tr>` +
    `<tr><td colspan="3" style="padding:14px 0 0 0;"><a href="https://fundacioncedine.org/donar" style="display:inline-block;background:${AZUL};color:#FFFFFF;font-size:12.5px;font-weight:bold;text-decoration:none;padding:7px 14px;border-radius:16px;">💚 Apoya a un niño · Bre-B llave @cedine</a><span style="font-size:11.5px;color:${GRIS};">&nbsp;&nbsp;Donaciones con certificado tributario</span></td></tr>` +
    `<tr><td colspan="3" style="padding:12px 0 0 0;font-size:12px;font-style:italic;color:${NARANJA};font-weight:bold;">“Cuestión de actitud”</td></tr>` +
    `<tr><td colspan="3" style="padding:8px 0 0 0;font-size:10px;line-height:14px;color:#8A919C;max-width:560px;">Este mensaje y sus anexos son confidenciales y están dirigidos solo a su destinatario. Si lo recibiste por error, avísanos y elimínalo. Tratamos tus datos personales conforme a la Ley 1581 de 2012 y nuestra <a href="https://fundacioncedine.org/politica-de-datos" style="color:#8A919C;">Política de Tratamiento de Datos</a>.</td></tr></table>`;
}

export function firmaTexto({ nombre = 'Equipo de Atención', cargo = 'Fundación CEDINE', correo = 'contacto@fundacioncedine.org' } = {}) {
  return ['--', nombre, cargo, 'Fundación Centro de Diagnóstico de Necesidades Educativas · NIT 900.773.102-4',
    'Tel. (601) 908 7403 · WhatsApp 317 263 7946', correo + ' · fundacioncedine.org', 'Calle 11 A No. 35-23 · Bogotá D.C., Colombia', '',
    '💚 Apoya a un niño: Bre-B llave @cedine · fundacioncedine.org/donar'].join('\n');
}

export { esc as escaparHtml };
