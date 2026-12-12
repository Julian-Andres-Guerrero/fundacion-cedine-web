/**
 * Fundación CEDINE · Cliente SMTP mínimo para Cloudflare (TCP con cloudflare:sockets)
 * Puerto 465 (TLS directo) o 587 (STARTTLS). Autenticación AUTH PLAIN.
 * La contraseña nunca se escribe en mensajes de error ni en registros.
 */
import { connect } from 'cloudflare:sockets';

const enc = new TextEncoder();
const b64 = (t) => { const b = enc.encode(t); let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
const ESPERA_MS = 15000;

function errorSmtp(r, paso, usuario) {
  const t = (r.texto || '').replace(/\s+/g, ' ').slice(0, 180);
  if (r.codigo === 534 || /application-specific password/i.test(t))
    return new Error('Gmail exige una contraseña de aplicación (no la contraseña normal de la cuenta). Créala en myaccount.google.com → Seguridad → Contraseñas de aplicaciones.');
  if (r.codigo === 535) return new Error('Gmail rechazó el usuario «' + usuario + '» o la contraseña de aplicación. Revisa que el correo esté bien escrito (por ejemplo …@fundacioncedine.org) y que la contraseña de aplicación sea de esa misma cuenta.');
  if (paso === 'RCPT') return new Error('El servidor de correo rechazó el destinatario (' + r.codigo + '): ' + t);
  if (r.codigo === 421 || r.codigo === 454 || r.codigo === 550 && /limit/i.test(t)) return new Error('Gmail limitó temporalmente los envíos (' + r.codigo + '). Intenta más tarde.');
  return new Error('El servidor de correo respondió ' + r.codigo + ' en ' + paso + ': ' + t);
}

/**
 * @param {object} o { host, puerto, usuario, clave, de (correo), para: string[], mime, conectar? }
 */
export async function enviarSmtp(o) {
  const conectar = o.conectar || connect;
  const puerto = Number(o.puerto) || 465;
  let sock = conectar({ hostname: o.host, port: puerto }, { secureTransport: puerto === 465 ? 'on' : 'starttls', allowHalfOpen: false });
  let lector, escritor, buf = '';
  const dec = new TextDecoder();
  const abrir = (s) => { lector = s.readable.getReader(); escritor = s.writable.getWriter(); };
  abrir(sock);

  const conTiempo = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('El servidor de correo no respondió a tiempo.')), ESPERA_MS))]);
  async function leer() {
    const lineas = [];
    for (;;) {
      let k;
      while ((k = buf.indexOf('\r\n')) >= 0) {
        const l = buf.slice(0, k); buf = buf.slice(k + 2); lineas.push(l);
        if (/^\d{3}(?: |$)/.test(l)) return { codigo: Number(l.slice(0, 3)), texto: lineas.join('\n') };
      }
      const { value, done } = await conTiempo(lector.read());
      if (done) throw new Error('El servidor de correo cerró la conexión.');
      buf += dec.decode(value, { stream: true });
    }
  }
  const escribir = (t) => conTiempo(escritor.write(enc.encode(t)));
  async function orden(linea, esperados, paso) {
    await escribir(linea + '\r\n');
    const r = await leer();
    if (!esperados.includes(r.codigo)) throw errorSmtp(r, paso, o.usuario);
    return r;
  }

  try {
    let r = await leer();
    if (r.codigo !== 220) throw errorSmtp(r, 'conexión', o.usuario);
    await orden('EHLO fundacioncedine.org', [250], 'EHLO');
    if (puerto !== 465) {
      await orden('STARTTLS', [220], 'STARTTLS');
      lector.releaseLock(); escritor.releaseLock();
      sock = sock.startTls(); abrir(sock); buf = '';
      await orden('EHLO fundacioncedine.org', [250], 'EHLO');
    }
    await orden('AUTH PLAIN ' + b64('\u0000' + o.usuario + '\u0000' + o.clave), [235], 'AUTH');
    await orden('MAIL FROM:<' + o.de + '>', [250], 'MAIL');
    for (const d of o.para) await orden('RCPT TO:<' + d + '>', [250, 251], 'RCPT');
    await orden('DATA', [354], 'DATA');
    // Normaliza saltos a CRLF y duplica los puntos al inicio de línea (RFC 5321 §4.5.2)
    const cuerpo = o.mime.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    await escribir(cuerpo + (cuerpo.endsWith('\r\n') ? '' : '\r\n'));
    await orden('.', [250], 'envío');
    try { await escribir('QUIT\r\n'); } catch (e) { /* ya enviado */ }
  } finally {
    try { lector.releaseLock(); escritor.releaseLock(); } catch (e) {}
    try { await sock.close(); } catch (e) {}
  }
}
