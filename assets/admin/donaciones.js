/*!
 * Fundación CEDINE · Módulo de Donaciones del panel
 *  - Bandeja de reportes (pendientes / aprobadas / rechazadas y anuladas)
 *  - Verificación contra el extracto, aprobación y certificado CDO-001 en PDF
 *    (art. 125-1, 125-3 y 257 E.T. y art. 1.2.1.4.3 DUR 1625 de 2016)
 *  - Campañas (termómetro público), ajustes de firmantes y exportación DON-001
 *  - Transparencia RTE (art. 364-5 E.T.)
 * Ver: administrador y secretaría. Aprobar, anular y configurar: solo administrador.
 */
(window.CedineAdminModulos = window.CedineAdminModulos || []).push(function (A) {
  'use strict';
  var sb = A.sb, esc = A.esc, $ = A.$, $$ = A.$$;
  var esAdmin = function () { return A.S.perfil && A.S.perfil.rol === 'administrador'; };

  var MEDIOS = { breb: 'Bre-B (llave @cedine)', transferencia: 'Transferencia bancaria', consignacion: 'Consignación bancaria', nequi: 'Nequi', daviplata: 'Daviplata', pse: 'PSE',
    cheque: 'Cheque', efectivo: 'Efectivo', especie: 'Entrega de bienes en especie', otro: 'Otro' };
  var DOCS = { CC: 'C.C.', CE: 'C.E.', NIT: 'NIT', PAS: 'Pasaporte', PPT: 'PPT' };
  var ESTADOS = { pendiente: ['Por verificar', 'chip-naranja'], aprobada: ['Certificada', 'chip-verde'], rechazada: ['Rechazada', 'chip-gris'], anulada: ['Anulada', 'chip-rojo'] };

  function pesos(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-CO'); }
  function fecha(v) { return v ? window.CedineDocPDF.fechaCorta(v) : '—'; }
  function hoy() { return A.hoyISO ? A.hoyISO() : new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); }
  function csv(filas, nombre) {
    var txt = '﻿' + filas.map(function (f) {
      return f.map(function (c) { var s = String(c == null ? '' : c); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(';');
    }).join('\r\n');
    A.descargarBlob(new Blob([txt], { type: 'text/csv;charset=utf-8' }), nombre);
  }

  // --- Número a letras (pesos colombianos) ----------------------------------
  var U = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
    'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco',
    'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
  var D = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
  var C = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
  function cientos(n) {
    if (n === 100) return 'cien';
    var c = Math.floor(n / 100), r = n % 100, t = C[c];
    if (r) t += (t ? ' ' : '') + (r < 30 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? ' y ' + U[r % 10] : ''));
    return t;
  }
  function apocope(t) { return t.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un'); }
  function letras(n) {
    n = Math.round(n);
    if (n === 0) return 'cero';
    var partes = [], mm = Math.floor(n / 1e6), resto = n % 1e6, miles = Math.floor(resto / 1000), uni = resto % 1000;
    if (mm) partes.push(mm === 1 ? 'un millón' : apocope(letras(mm)) + ' millones');
    if (miles) partes.push(miles === 1 ? 'mil' : apocope(cientos(miles)) + ' mil');
    if (uni) partes.push(cientos(uni));
    return partes.join(' ');
  }
  function valorEnLetras(n) {
    var t = apocope(letras(n));
    var deMillon = n >= 1e6 && n % 1e6 === 0;
    return (t.charAt(0).toUpperCase() + t.slice(1)) + (deMillon ? ' de pesos' : ' pesos') + ' m/cte.';
  }
  A.valorEnLetras = valorEnLetras; // para pruebas

  // --- Configuración y firmas ------------------------------------------------
  var cfgCache = null;
  async function config(forzar) {
    if (cfgCache && !forzar) return cfgCache;
    var r = await sb.from('donacion_config').select('*').eq('id', 1).maybeSingle();
    if (r.error) throw r.error;
    cfgCache = r.data || {};
    return cfgCache;
  }
  async function imagenFirma(path) {
    if (!path) return null;
    var r = await sb.storage.from('firmas').download(path);
    if (r.error || !r.data) return null;
    var blob = r.data;
    var data = await new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.readAsDataURL(blob); });
    var dims = await new Promise(function (res) { var im = new Image(); im.onload = function () { res([im.naturalWidth, im.naturalHeight]); }; im.onerror = function () { res([3, 1]); }; im.src = data; });
    return { data: data, tipo: blob.type === 'image/jpeg' ? 'JPEG' : 'PNG', ancho: dims[0], alto: dims[1] };
  }

  // --- Certificado PDF (CDO-001) --------------------------------------------
  async function generarCertificado(d) {
    var cfg = await config(true);
    if (!cfg.contador_nombre || !cfg.contador_tp) throw new Error('Antes de emitir certificados registra el nombre y la tarjeta profesional del contador en Donaciones → Ajustes.');
    if (!cfg.rep_legal_documento) throw new Error('Registra la cédula del representante legal en Donaciones → Ajustes.');
    var firmas = await Promise.all([imagenFirma(cfg.firma_rep_path), imagenFirma(cfg.firma_contador_path)]);
    var campana = null;
    if (d.campana_id) { var rc = await sb.from('campanas').select('nombre').eq('id', d.campana_id).maybeSingle(); campana = rc.data && rc.data.nombre; }
    var emision = (d.cert_emitido_en || new Date().toISOString()).slice(0, 10);

    var res = await window.CedineDocPDF.generar({
      codigo: 'CDO-001', nombre: 'Certificado de donación', version: '01', vigencia: '2026-12-09', consecutivo: d.cert_consecutivo
    }, function (b, x, u) {
      b.titulo('CERTIFICADO DE DONACIÓN', { pt: 17 });
      b.subtitulo('Artículos 125-1, 125-3 y 257 del Estatuto Tributario · Artículo 1.2.1.4.3 del Decreto 1625 de 2016');
      b.espacio(3);
      b.parrafo(['Los suscritos ', { t: 'representante legal', b: true }, ' y ', { t: 'contador público', b: true }, ' de la ',
        { t: 'FUNDACIÓN CENTRO DE DIAGNÓSTICO DE NECESIDADES EDUCATIVAS — CEDINE', b: true }, ', identificada con ', { t: 'NIT 900.773.102-4', b: true },
        ', entidad sin ánimo de lucro con domicilio en ' + (cfg.ciudad || 'Bogotá D.C.') + ', ',
        cfg.rte_activo ? 'contribuyente del Régimen Tributario Especial del impuesto sobre la renta (artículo 19 del Estatuto Tributario)' : 'entidad sin ánimo de lucro',
        cfg.rte_activo && cfg.rte_resolucion ? ' (' + cfg.rte_resolucion + ')' : '', ','], { despues: 3 });
      b.titulo('CERTIFICAN:', { pt: 12 });
      b.parrafo(['Que la fundación recibió la siguiente donación:'], { despues: 2 });
      var clase = x.clase_bien === 'especie' ? 'Bienes en especie: ' + (x.descripcion_especie || '') : 'Dinero';
      var forma = MEDIOS[x.medio] || x.medio;
      if (x.medio === 'breb' || x.medio === 'transferencia' || x.medio === 'consignacion' || x.medio === 'pse') forma += ' a la cuenta de ' + (cfg.tipo_cuenta || 'ahorros').toLowerCase() + ' ' + (cfg.banco || 'Bancolombia') + ' No. ' + (cfg.numero_cuenta || '') + ' a nombre de la fundación';
      if (x.referencia) forma += ' (comprobante ' + x.referencia + ')';
      b.tabla(['Concepto', 'Detalle'], [
        ['Donante', x.nombre],
        ['Identificación del donante', (DOCS[x.tipo_documento] || x.tipo_documento) + ' ' + x.documento],
        ['Fecha de la donación', u.fechaLarga(x.fecha_recibido).texto],
        ['Tipo de entidad donataria', cfg.rte_activo ? 'Entidad sin ánimo de lucro (fundación) del Régimen Tributario Especial, art. 19 E.T.' : 'Entidad sin ánimo de lucro (fundación)'],
        ['Clase de bien donado', clase],
        ['Valor de la donación', pesos(x.valor_recibido) + ' (' + valorEnLetras(Number(x.valor_recibido)) + ')'],
        ['Forma de la donación', forma],
        ['Destinación', x.destinacion + (campana && x.destinacion.indexOf(campana) === -1 ? ' — Campaña: ' + campana : '')]
      ], [0.3, 0.7], { pt: 9.5 });
      b.espacio(2);
      if (cfg.rte_activo) {
        b.parrafo(['Que la fundación cumple las condiciones del artículo 125-1 del Estatuto Tributario: fue calificada en el Régimen Tributario Especial antes de recibir la donación, presentó la declaración de renta del año gravable inmediatamente anterior y maneja los ingresos por donaciones en depósitos de establecimientos financieros autorizados.'], { despues: 2 });
        b.parrafo(['La presente certificación se expide con destino al donante para efectos del ', { t: 'descuento tributario del artículo 257 del Estatuto Tributario', b: true },
          ', se entiende emitida bajo la gravedad del juramento y el valor certificado solo puede ser utilizado por el donante aquí identificado.'], { despues: 2 });
      } else {
        b.parrafo([{ t: 'Nota: ', b: true }, 'esta constancia acredita la recepción de la donación; no otorga el descuento del artículo 257 del Estatuto Tributario.'], { despues: 2 });
      }
      b.parrafo(['Se expide en ' + (cfg.ciudad || 'Bogotá D.C.') + ', el ' + u.fechaLarga(emision).texto + '.']);
      b.firmas([
        { nombre: String(cfg.rep_legal_nombre || '').toUpperCase(), documento: 'C.C. ' + cfg.rep_legal_documento, cargo: 'Representante Legal', imagen: firmas[0] },
        { nombre: String(cfg.contador_nombre || '').toUpperCase(), documento: 'C.C. ' + (cfg.contador_documento || '') + ' · T.P. ' + cfg.contador_tp, cargo: 'Contador Público', imagen: firmas[1] }
      ]);
      var urlVer = 'https://fundacioncedine.org/verificar-donacion?c=' + x.cert_codigo;
      b.verificacion(window.CedineQR.matriz(urlVer), [{ t: 'Código de verificación: ' + x.cert_codigo, b: true }, ' · Radicado ' + x.radicado + '. ',
        'Documento firmado electrónicamente (Ley 527 de 1999). Verifica su autenticidad escaneando el código o en ', { t: 'fundacioncedine.org/verificar-donacion', b: true }, '.']);
    }, d);
    return res.blob;
  }

  async function archivarYDescargar(d, btn, enviar) {
    A.ocupado(btn, true, 'Generando PDF...');
    try {
      var blob;
      if (d.cert_path) {
        var r = await sb.storage.from('documentos').download(d.cert_path);
        if (r.error) throw r.error;
        blob = r.data;
      } else {
        blob = await generarCertificado(d);
        var path = 'donaciones/' + d.cert_consecutivo.slice(4, 8) + '/' + d.cert_consecutivo + '.pdf';
        var up = await sb.storage.from('documentos').upload(path, blob, { contentType: 'application/pdf', upsert: false });
        if (up.error && !/exists|duplicate/i.test(up.error.message || '')) throw up.error;
        var hash = await window.CedineDocPDF.sha256(blob);
        var reg = await sb.rpc('registrar_pdf_donacion', { p_id: d.id, p_path: path, p_hash: hash, p_enviado: false });
        if (reg.error) throw reg.error;
        d.cert_path = path; d.cert_hash = hash;
      }
      if (enviar) {
        var b64 = await new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result).split(',')[1]); }; fr.readAsDataURL(blob); });
        var token = (await sb.auth.getSession()).data.session.access_token;
        var rr = await fetch('/api/admin/certificado-donacion', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ id: d.id, pdf: b64 }) });
        var j = await rr.json().catch(function () { return {}; });
        if (!rr.ok) {
          A.descargarBlob(blob, d.cert_consecutivo + '.pdf');
          if (j.sinCorreo) {
            location.href = 'mailto:' + encodeURIComponent(d.email) + '?subject=' + encodeURIComponent('Certificado de donación ' + d.cert_consecutivo + ' · Fundación CEDINE') +
              '&body=' + encodeURIComponent('Hola ' + d.nombre + ':\n\nAdjuntamos el certificado de donación ' + d.cert_consecutivo + '. ¡Gracias por tu apoyo!\n\nFundación CEDINE');
            A.toast('Se descargó el PDF y se abrió tu correo: adjúntalo y envíalo.', 'info');
          } else throw new Error(j.error || 'No se pudo enviar el correo.');
        } else A.toast('Certificado enviado a ' + j.para + '.', 'ok');
      } else A.descargarBlob(blob, d.cert_consecutivo + '.pdf');
    } catch (e) { A.toast(A.errorTexto(e), 'error'); }
    A.ocupado(btn, false);
  }


  // --- Certificado anual consolidado (CDA-001) -------------------------------
  async function generarCertificadoAnual(c) {
    var cfg = await config(true);
    if (!cfg.contador_nombre || !cfg.contador_tp) throw new Error('Antes de emitir certificados registra el nombre y la tarjeta profesional del contador en Donaciones → Ajustes.');
    if (!cfg.rep_legal_documento) throw new Error('Registra la cédula del representante legal en Donaciones → Ajustes.');
    var rd = await sb.from('donaciones').select('id,fecha_recibido,cert_consecutivo,clase_bien,descripcion_especie,medio,valor_recibido,destinacion').in('id', c.donaciones).order('fecha_recibido');
    if (rd.error) throw rd.error;
    var dons = rd.data || [];
    var firmas = await Promise.all([imagenFirma(cfg.firma_rep_path), imagenFirma(cfg.firma_contador_path)]);
    var emision = (c.emitido_en || new Date().toISOString()).slice(0, 10);
    var res = await window.CedineDocPDF.generar({
      codigo: 'CDA-001', nombre: 'Certificado anual consolidado de donaciones', version: '01', vigencia: '2026-12-11', consecutivo: c.consecutivo
    }, function (b, x, u) {
      b.tamano(10);
      b.titulo('CERTIFICADO ANUAL DE DONACIONES · AÑO GRAVABLE ' + x.anio, { pt: 16 });
      b.subtitulo('Artículos 125-1, 125-3 y 257 del Estatuto Tributario · Artículo 1.2.1.4.3 del Decreto 1625 de 2016');
      b.espacio(3);
      b.parrafo(['Los suscritos ', { t: 'representante legal', b: true }, ' y ', { t: 'contador público', b: true }, ' de la ',
        { t: 'FUNDACIÓN CENTRO DE DIAGNÓSTICO DE NECESIDADES EDUCATIVAS — CEDINE', b: true }, ', identificada con ', { t: 'NIT 900.773.102-4', b: true },
        ', entidad sin ánimo de lucro con domicilio en ' + (cfg.ciudad || 'Bogotá D.C.') + ', ',
        cfg.rte_activo ? 'contribuyente del Régimen Tributario Especial del impuesto sobre la renta (artículo 19 del Estatuto Tributario)' : 'entidad sin ánimo de lucro',
        cfg.rte_activo && cfg.rte_resolucion ? ' (' + cfg.rte_resolucion + ')' : '', ','], { despues: 3 });
      b.titulo('CERTIFICAN:', { pt: 12 });
      b.parrafo(['Que durante el año gravable ', { t: String(x.anio), b: true }, ' la fundación recibió de ', { t: x.nombre, b: true },
        ', identificado(a) con ' + (DOCS[x.tipo_documento] || x.tipo_documento) + ' ', { t: x.documento, b: true }, ', las siguientes donaciones, cada una con su certificado individual:'], { despues: 2 });
      b.tabla(['Fecha', 'Certificado', 'Clase y forma', 'Destinación', 'Valor'], dons.map(function (d) {
        var clase = d.clase_bien === 'especie' ? 'Especie: ' + (d.descripcion_especie || '') : 'Dinero · ' + (MEDIOS[d.medio] || d.medio);
        return [u.fechaLarga(d.fecha_recibido).texto, d.cert_consecutivo || '—', clase, d.destinacion || '—', pesos(d.valor_recibido)];
      }).concat([['', '', '', 'TOTAL ' + x.anio, pesos(x.total)]]), [0.17, 0.17, 0.24, 0.26, 0.16], { pt: 8.5 });
      b.espacio(1);
      b.parrafo(['Valor total donado en ' + x.anio + ': ', { t: pesos(x.total) + ' (' + valorEnLetras(Number(x.total)) + ')', b: true },
        '. Tipo de entidad donataria: ', cfg.rte_activo ? 'entidad sin ánimo de lucro (fundación) del Régimen Tributario Especial, art. 19 del E.T.' : 'entidad sin ánimo de lucro (fundación).',
        ' Las donaciones en dinero se recibieron en la cuenta de ' + (cfg.tipo_cuenta || 'ahorros').toLowerCase() + ' ' + (cfg.banco || 'Bancolombia') + ' No. ' + (cfg.numero_cuenta || '') + ' de la fundación.'], { despues: 2 });
      if (cfg.rte_activo) {
        b.parrafo(['La presente certificación consolida los certificados individuales relacionados, se expide con destino al donante para efectos del ', { t: 'descuento tributario del artículo 257 del Estatuto Tributario', b: true },
          ', se entiende emitida bajo la gravedad del juramento y el valor certificado solo puede ser utilizado por el donante aquí identificado. No es un valor adicional a los certificados individuales.'], { despues: 2 });
      } else {
        b.parrafo([{ t: 'Nota: ', b: true }, 'esta constancia acredita la recepción de las donaciones; no otorga el descuento del artículo 257 del Estatuto Tributario.'], { despues: 2 });
      }
      b.parrafo(['Se expide en ' + (cfg.ciudad || 'Bogotá D.C.') + ', el ' + u.fechaLarga(emision).texto + '.']);
      b.firmas([
        { nombre: String(cfg.rep_legal_nombre || '').toUpperCase(), documento: 'C.C. ' + cfg.rep_legal_documento, cargo: 'Representante Legal', imagen: firmas[0] },
        { nombre: String(cfg.contador_nombre || '').toUpperCase(), documento: 'C.C. ' + (cfg.contador_documento || '') + ' · T.P. ' + cfg.contador_tp, cargo: 'Contador Público', imagen: firmas[1] }
      ]);
      var urlVer = 'https://fundacioncedine.org/verificar-donacion?c=' + x.codigo;
      b.verificacion(window.CedineQR.matriz(urlVer), [{ t: 'Código de verificación: ' + x.codigo, b: true }, ' · ' + x.cantidad + ' donación(es). ',
        'Documento firmado electrónicamente (Ley 527 de 1999). Verifica su autenticidad escaneando el código o en ', { t: 'fundacioncedine.org/verificar-donacion', b: true }, '.']);
    }, c);
    return res.blob;
  }

  async function procesarAnual(anio, fila, enviar) {
    var r = await sb.rpc('emitir_certificado_anual', { p_anio: anio, p_documento: fila.documento });
    if (r.error) throw r.error;
    var c = r.data, blob;
    if (c.pdf_path) {
      var dl = await sb.storage.from('documentos').download(c.pdf_path);
      if (dl.error) throw dl.error;
      blob = dl.data;
    } else {
      blob = await generarCertificadoAnual(c);
      var path = 'donaciones/' + c.consecutivo.slice(4, 8) + '/' + c.consecutivo + '.pdf';
      var up = await sb.storage.from('documentos').upload(path, blob, { contentType: 'application/pdf', upsert: false });
      if (up.error && !/exists|duplicate/i.test(up.error.message || '')) throw up.error;
      var reg = await sb.rpc('registrar_pdf_anual', { p_id: c.id, p_path: path, p_hash: await window.CedineDocPDF.sha256(blob) });
      if (reg.error) throw reg.error;
    }
    if (!enviar) { A.descargarBlob(blob, c.consecutivo + '.pdf'); return c; }
    var b64 = await new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result).split(',')[1]); }; fr.readAsDataURL(blob); });
    var token = (await sb.auth.getSession()).data.session.access_token;
    var rr = await fetch('/api/admin/certificado-donacion', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ tipo: 'anual', id: c.id, pdf: b64 }) });
    var j = await rr.json().catch(function () { return {}; });
    if (!rr.ok) { var e = new Error(j.error || 'No se pudo enviar el correo.'); e.sinCorreo = j.sinCorreo; e.blob = blob; e.cert = c; throw e; }
    return c;
  }

  var anioAnual = null;
  async function anuales(cont, c) {
    var hoy = new Date();
    if (!anioAnual) anioAnual = hoy.getMonth() <= 2 ? hoy.getFullYear() - 1 : hoy.getFullYear();
    var anios = [];
    for (var a = hoy.getFullYear(); a >= Math.max(2024, hoy.getFullYear() - 5); a--) anios.push(a);
    var r = await sb.rpc('donantes_del_anio', { p_anio: anioAnual });
    if (r.error) { cont.innerHTML = '<p class="tarjeta p-6 text-red-700">' + esc(A.errorTexto(r.error)) + (/donantes_del_anio/.test(A.errorTexto(r.error)) ? ' · Ejecuta 09-donantes-certificado-anual.sql en Supabase.' : '') + '</p>'; return; }
    var filas = r.data || [];
    // Pendientes: sin emitir, o emitidos y aún no enviados (con el total al día)
    var pendientes = filas.filter(function (f) { return !f.cert_id || (!f.cert_enviado_en && Number(f.cert_total) === Number(f.total)); });
    var total = filas.reduce(function (t, f) { return t + Number(f.total); }, 0);
    cont.innerHTML = '<div class="tarjeta p-5 mb-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">' +
      '<div class="flex items-center gap-3"><label class="etiqueta mb-0" for="an-anio">Año gravable</label><select id="an-anio" class="input w-auto">' +
      anios.map(function (a) { return '<option' + (a === anioAnual ? ' selected' : '') + '>' + a + '</option>'; }).join('') + '</select>' +
      '<span class="text-sm text-slate-600">' + filas.length + ' donante(s) · ' + pesos(total) + '</span></div>' +
      (esAdmin() && pendientes.length ? '<button class="btn btn-primario" id="an-todos">✉️ Emitir y enviar a ' + pendientes.length + ' pendiente(s)</button>' : '') + '</div>' +
      '<p class="text-xs text-slate-500 mb-3">Un certificado por donante con todas sus donaciones certificadas del año (CDA-001). No reemplaza los certificados individuales: los consolida. Si después se aprueba otra donación del mismo año, anula el anual y emítelo de nuevo.</p>' +
      (filas.length ? '<div class="tarjeta overflow-x-auto"><table class="tabla"><thead><tr><th>Donante</th><th>Documento</th><th class="text-right">Donaciones</th><th class="text-right">Total</th><th>Certificado anual</th><th></th></tr></thead><tbody>' +
      filas.map(function (f, i) {
        var desact = f.cert_id && Number(f.cert_total) !== Number(f.total);
        var estado = !f.cert_id ? '<span class="chip chip-naranja">Sin emitir</span>'
          : desact ? '<span class="chip chip-rojo">Desactualizado</span> <span class="font-mono text-xs">' + esc(f.cert_consecutivo) + '</span>'
          : '<span class="font-mono text-xs">' + esc(f.cert_consecutivo) + '</span> ' + (f.cert_enviado_en ? '<span class="chip chip-verde">Enviado</span>' : '<span class="chip chip-gris">No enviado</span>');
        var acc = esAdmin() ? (desact ? '<button class="btn btn-chico btn-peligro" data-an="anular" data-i="' + i + '">Anular</button>'
          : '<button class="btn btn-chico btn-primario" data-an="enviar" data-i="' + i + '">' + (f.cert_enviado_en ? 'Reenviar' : 'Emitir y enviar') + '</button> <button class="btn btn-chico btn-secundario" data-an="pdf" data-i="' + i + '">PDF</button>' +
            (f.cert_id ? ' <button class="btn btn-chico btn-secundario" data-an="anular" data-i="' + i + '" title="Anular certificado anual">✕</button>' : '')) : '';
        return '<tr><td>' + esc(f.nombre) + '<br><span class="text-xs text-slate-500">' + esc(f.email) + '</span></td><td class="font-mono text-xs">' + esc((DOCS[f.tipo_documento] || f.tipo_documento) + ' ' + f.documento) + '</td>' +
          '<td class="text-right">' + f.cantidad + '</td><td class="text-right font-semibold whitespace-nowrap">' + pesos(f.total) + '</td><td>' + estado + '</td><td class="whitespace-nowrap">' + acc + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="tarjeta p-8 text-center text-slate-500">No hay donaciones certificadas en ' + anioAnual + '.</div>');

    $('#an-anio', cont).addEventListener('change', function () { anioAnual = Number(this.value); anuales(cont, c); });
    $$('[data-an]', cont).forEach(function (b) {
      b.addEventListener('click', async function () {
        var f = filas[Number(b.dataset.i)], acc = b.dataset.an;
        if (acc === 'anular') {
          var motivo = await A.confirmar('Anular certificado anual ' + f.cert_consecutivo, '<p>El código de verificación dejará de ser válido. Luego podrás emitir uno nuevo con el total actualizado.</p>', 'Anular', true);
          if (!motivo) return;
          var ra = await sb.rpc('anular_certificado_anual', { p_id: f.cert_id, p_motivo: motivo });
          if (ra.error) return A.toast(A.errorTexto(ra.error), 'error');
          A.toast('Certificado anulado. Ya puedes emitir el actualizado.', 'info'); return anuales(cont, c);
        }
        A.ocupado(b, true, acc === 'pdf' ? 'Generando...' : 'Enviando...');
        try {
          var cert = await procesarAnual(anioAnual, f, acc === 'enviar');
          if (acc === 'enviar') A.toast('Certificado ' + cert.consecutivo + ' enviado a ' + f.email + '.', 'ok');
        } catch (e) {
          if (e.sinCorreo && e.blob) { A.descargarBlob(e.blob, e.cert.consecutivo + '.pdf'); A.toast('El correo no está configurado (Panel → Correo). Se descargó el PDF para enviarlo manualmente.', 'info'); }
          else A.toast(A.errorTexto(e), 'error');
        }
        anuales(cont, c);
      });
    });
    var todos = $('#an-todos', cont);
    if (todos) todos.addEventListener('click', async function () {
      if (!(await A.confirmar('Emitir y enviar certificados anuales ' + anioAnual, '<p>Se emitirán y enviarán por correo <strong>' + pendientes.length + '</strong> certificado(s) anual(es). Puede tardar unos segundos por donante.</p>', 'Emitir y enviar'))) return;
      var ok = 0, fallas = [];
      for (var k = 0; k < pendientes.length; k++) {
        todos.disabled = true; todos.textContent = 'Enviando ' + (k + 1) + ' de ' + pendientes.length + '…';
        try { await procesarAnual(anioAnual, pendientes[k], true); ok++; }
        catch (e) { fallas.push(pendientes[k].nombre + ': ' + A.errorTexto(e)); if (e.sinCorreo) break; }
      }
      A.toast(ok + ' certificado(s) enviado(s).' + (fallas.length ? ' Fallaron ' + fallas.length + ': ' + fallas[0] : ''), fallas.length ? 'error' : 'ok');
      anuales(cont, c);
    });
  }

  // --- Vista principal -------------------------------------------------------
  var pestana = 'pendiente';
  A.VISTAS.donaciones = async function (c) {
    var tabs = [['pendiente', '📥 Por verificar'], ['aprobada', '✅ Certificadas'], ['anual', '📅 Certificado anual'], ['otras', '🗃️ Rechazadas y anuladas'], ['campanas', '🌡️ Campañas']];
    if (esAdmin()) tabs.push(['transparencia', '📢 Transparencia'], ['ajustes', '⚙️ Ajustes del certificado']);
    c.innerHTML = A.encabezado('Donaciones', 'Verifica cada reporte contra el extracto de Bancolombia antes de aprobarlo. Al aprobar se emite el certificado CDO con consecutivo único (art. 1.2.1.4.3 DUR 1625 de 2016).',
      (esAdmin() ? '<button class="btn btn-secundario" id="dn-nueva">➕ Registrar donación recibida</button>' : '') + '<button class="btn btn-secundario" id="dn-export">⬇️ Exportar año (DON-001)</button>') +
      '<div class="flex flex-wrap gap-2 mb-5" role="tablist">' + tabs.map(function (t) {
        return '<button class="btn btn-chico ' + (t[0] === pestana ? 'btn-primario' : 'btn-secundario') + '" data-dtab="' + t[0] + '" role="tab" aria-selected="' + (t[0] === pestana) + '">' + t[1] + '</button>';
      }).join('') + '</div><div id="dn-cont"><p class="text-slate-500"><span class="cargando"></span> Cargando...</p></div>';
    $$('[data-dtab]', c).forEach(function (b) { b.addEventListener('click', function () { pestana = b.dataset.dtab; A.VISTAS.donaciones(c); }); });
    if ($('#dn-nueva', c)) $('#dn-nueva', c).addEventListener('click', function () { nuevaManual(c); });
    $('#dn-export', c).addEventListener('click', exportar);
    var cont = $('#dn-cont', c);
    if (pestana === 'anual') return anuales(cont, c);
    if (pestana === 'campanas') return campanas(cont, c);
    if (pestana === 'ajustes') return ajustes(cont);
    if (pestana === 'transparencia') return transparencia(cont);
    return lista(cont, c);
  };

  async function lista(cont, c) {
    var q = sb.from('donaciones').select('*').order('creado_en', { ascending: false }).limit(500);
    q = pestana === 'otras' ? q.in('estado', ['rechazada', 'anulada']) : q.eq('estado', pestana);
    var r = await q;
    if (r.error) { cont.innerHTML = '<p class="tarjeta p-6 text-red-700">' + esc(A.errorTexto(r.error)) + '</p>'; return; }
    var filas = r.data || [];
    var total = filas.reduce(function (t, x) { return t + Number(x.valor_recibido || x.valor_reportado || 0); }, 0);
    cont.innerHTML = (filas.length ? '<p class="text-sm text-slate-600 mb-3">' + filas.length + ' registro(s) · ' + pesos(total) + '</p>' +
      '<div class="tarjeta overflow-x-auto"><table class="tabla"><thead><tr><th>Radicado</th><th>Reportada</th><th>Donante</th><th>Documento</th><th class="text-right">Valor</th><th>Medio</th><th>Estado</th><th></th></tr></thead><tbody>' +
      filas.map(function (x, i) {
        var e = ESTADOS[x.estado];
        return '<tr><td class="font-mono text-xs">' + esc(x.radicado) + (x.cert_consecutivo ? '<br><span class="text-cedine-green-dark">' + esc(x.cert_consecutivo) + '</span>' : '') + '</td>' +
          '<td class="text-xs whitespace-nowrap">' + esc(A.fechaHora(x.creado_en)) + '</td><td>' + esc(x.nombre) + '<br><span class="text-xs text-slate-500">' + esc(x.email) + '</span></td>' +
          '<td class="text-xs whitespace-nowrap">' + esc((DOCS[x.tipo_documento] || '') + ' ' + x.documento) + '</td>' +
          '<td class="text-right font-semibold whitespace-nowrap">' + pesos(x.valor_recibido || x.valor_reportado) + '</td><td class="text-xs">' + esc(MEDIOS[x.medio] || x.medio) + '</td>' +
          '<td><span class="chip ' + e[1] + '">' + e[0] + '</span>' + (x.cert_enviado_en ? '<br><span class="text-[11px] text-slate-500">📧 enviado</span>' : '') + '</td>' +
          '<td><button class="btn btn-secundario btn-chico" data-ver="' + i + '">Abrir</button></td></tr>';
      }).join('') + '</tbody></table></div>' :
      '<div class="tarjeta p-8 text-center text-slate-500">' + (pestana === 'pendiente' ? '🎉 No hay donaciones por verificar.' : 'No hay registros.') + '</div>');
    $$('[data-ver]', cont).forEach(function (b) { b.addEventListener('click', function () { detalle(filas[b.dataset.ver], c); }); });
  }

  async function detalle(d, c) {
    var e = ESTADOS[d.estado];
    var urlComp = null, esPdf = /\.pdf$/i.test(d.comprobante_path || '');
    if (d.comprobante_path) {
      var s = await sb.storage.from('comprobantes').createSignedUrl(d.comprobante_path, 600);
      urlComp = s.data && s.data.signedUrl;
    }
    var campana = null;
    if (d.campana_id) { var rc = await sb.from('campanas').select('nombre').eq('id', d.campana_id).maybeSingle(); campana = rc.data && rc.data.nombre; }
    var cfg = await config().catch(function () { return {}; });
    var dato = function (k, v) { return '<div><dt class="text-xs text-slate-500">' + k + '</dt><dd class="font-semibold text-slate-800 break-words">' + (v || '—') + '</dd></div>'; };
    var html = '<div class="grid md:grid-cols-2 gap-6"><div>' +
      '<p class="mb-3"><span class="chip ' + e[1] + '">' + e[0] + '</span> <span class="font-mono text-xs ml-1">' + esc(d.radicado) + '</span>' + (d.cert_consecutivo ? ' · <span class="font-mono text-xs text-cedine-green-dark">' + esc(d.cert_consecutivo) + '</span>' : '') + '</p>' +
      '<dl class="grid grid-cols-2 gap-3 text-sm">' +
      dato('Donante', esc(d.nombre)) + dato('Persona', d.tipo_persona === 'juridica' ? 'Jurídica' : 'Natural') +
      dato('Documento', esc((DOCS[d.tipo_documento] || '') + ' ' + d.documento)) + dato('Correo', esc(d.email)) +
      dato('Celular', esc(d.telefono)) + dato('Ciudad / dirección', esc([d.ciudad, d.direccion].filter(Boolean).join(' · '))) +
      dato('Valor reportado', pesos(d.valor_reportado)) + dato('Fecha reportada', fecha(d.fecha_donacion)) +
      dato('Medio', esc(MEDIOS[d.medio] || d.medio)) + dato('Referencia', esc(d.referencia)) +
      dato('Clase', d.clase_bien === 'especie' ? 'Especie: ' + esc(d.descripcion_especie) : 'Dinero') + dato('Campaña', esc(campana)) +
      (d.mensaje ? '<div class="col-span-2">' + dato('Mensaje', esc(d.mensaje)) + '</div>' : '') +
      (d.estado === 'aprobada' || d.estado === 'anulada' ? dato('Valor certificado', pesos(d.valor_recibido)) + dato('Fecha recibido', fecha(d.fecha_recibido)) + '<div class="col-span-2">' + dato('Destinación', esc(d.destinacion)) + '</div>' : '') +
      (d.motivo_rechazo ? '<div class="col-span-2">' + dato('Motivo del rechazo', esc(d.motivo_rechazo)) + '</div>' : '') +
      (d.motivo_anulacion ? '<div class="col-span-2">' + dato('Motivo de anulación', esc(d.motivo_anulacion)) + '</div>' : '') +
      (d.cert_hash ? '<div class="col-span-2">' + dato('Huella SHA-256 del PDF', '<span class="font-mono text-[10px]">' + esc(d.cert_hash) + '</span>') + '</div>' : '') +
      '</dl></div><div>' +
      (urlComp ? (esPdf ? '<a class="btn btn-secundario w-full" href="' + esc(urlComp) + '" target="_blank" rel="noopener">📄 Abrir comprobante (PDF)</a>'
        : '<a href="' + esc(urlComp) + '" target="_blank" rel="noopener" title="Abrir en grande"><img src="' + esc(urlComp) + '" alt="Comprobante de ' + esc(d.nombre) + '" class="w-full max-h-[420px] object-contain rounded-xl border bg-slate-50"></a>')
        : '<p class="tarjeta p-6 text-center text-slate-500">Sin comprobante adjunto.</p>') +
      '</div></div>';

    if (d.estado === 'pendiente' && esAdmin()) {
      var dest = campana ? 'Campaña «' + campana + '» — ' + (cfg.destinacion_defecto || '') : (cfg.destinacion_defecto || '');
      html += '<form id="dn-aprobar" class="mt-6 pt-5 border-t grid sm:grid-cols-2 gap-4">' +
        '<p class="sm:col-span-2 text-sm bg-amber-50 border border-amber-200 rounded-xl p-3">🔎 Antes de aprobar, confirma en el extracto de Bancolombia que el dinero <strong>sí ingresó</strong>. El certificado debe indicar el valor <strong>efectivamente recibido</strong>.</p>' +
        '<div><label class="etiqueta req" for="ap-valor">Valor efectivamente recibido</label><input id="ap-valor" class="input font-mono" inputmode="numeric" value="' + Number(d.valor_reportado) + '"></div>' +
        '<div><label class="etiqueta req" for="ap-fecha">Fecha en que se recibió</label><input id="ap-fecha" type="date" class="input" max="' + hoy() + '" value="' + esc(d.fecha_donacion) + '"></div>' +
        '<div class="sm:col-span-2"><label class="etiqueta req" for="ap-dest">Destinación</label><textarea id="ap-dest" class="input" rows="2" maxlength="400">' + esc(dest.slice(0, 400)) + '</textarea></div>' +
        '<div class="sm:col-span-2"><label class="etiqueta" for="ap-obs">Observaciones internas</label><input id="ap-obs" class="input" maxlength="300"></div>' +
        '<div class="sm:col-span-2 flex flex-wrap justify-end gap-2"><button type="button" class="btn btn-peligro" id="dn-rechazar">Rechazar</button><button class="btn btn-primario">✅ Aprobar y emitir certificado</button></div></form>';
    } else if (d.estado === 'aprobada') {
      html += '<div class="mt-6 pt-5 border-t flex flex-wrap justify-end gap-2">' +
        (esAdmin() ? '<button class="btn btn-peligro" id="dn-anular">Anular certificado</button>' : '') +
        '<button class="btn btn-secundario" id="dn-pdf">⬇️ Descargar certificado</button>' +
        (esAdmin() ? '<button class="btn btn-primario" id="dn-enviar">📧 ' + (d.cert_enviado_en ? 'Reenviar' : 'Enviar') + ' al donante</button>' : '') + '</div>';
    }
    var m = A.modal('Donación ' + d.radicado, html, { ancho: true });

    var fAp = $('#dn-aprobar', m.el);
    if (fAp) {
      fAp.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        var valor = Number($('#ap-valor', m.el).value.replace(/[^\d]/g, ''));
        var btn = fAp.querySelector('.btn-primario');
        if (!(valor > 0)) return A.toast('Escribe el valor recibido.', 'error');
        if (valor !== Number(d.valor_reportado) && !(await A.confirmar('El valor es distinto al reportado', '<p>El donante reportó <strong>' + pesos(d.valor_reportado) + '</strong> y vas a certificar <strong>' + pesos(valor) + '</strong>. ¿Continuar?</p>', 'Sí, certificar ' + pesos(valor)))) return;
        A.ocupado(btn, true, 'Aprobando...');
        var r = await sb.rpc('aprobar_donacion', { p_id: d.id, p_valor: valor, p_fecha: $('#ap-fecha', m.el).value, p_destinacion: $('#ap-dest', m.el).value, p_observaciones: $('#ap-obs', m.el).value });
        if (r.error) { A.ocupado(btn, false); return A.toast(A.errorTexto(r.error), 'error'); }
        var apr = Array.isArray(r.data) ? r.data[0] : r.data;
        m.cerrar();
        A.toast('Donación aprobada: certificado ' + apr.cert_consecutivo + '.', 'ok');
        detalle(apr, c);
        A.VISTAS.donaciones(c);
      });
      $('#dn-rechazar', m.el).addEventListener('click', async function () {
        var motivo = await A.confirmar('Rechazar ' + d.radicado, '<p>El reporte quedará rechazado y no se emitirá certificado. Avísale al donante el motivo.</p>', 'Rechazar', true);
        if (!motivo) return;
        var r = await sb.rpc('rechazar_donacion', { p_id: d.id, p_motivo: motivo });
        if (r.error) return A.toast(A.errorTexto(r.error), 'error');
        m.cerrar(); A.toast('Reporte rechazado.', 'ok'); A.VISTAS.donaciones(c);
      });
    }
    if ($('#dn-pdf', m.el)) $('#dn-pdf', m.el).addEventListener('click', function () { archivarYDescargar(d, this, false); });
    if ($('#dn-enviar', m.el)) $('#dn-enviar', m.el).addEventListener('click', function () { archivarYDescargar(d, this, true); });
    if ($('#dn-anular', m.el)) $('#dn-anular', m.el).addEventListener('click', async function () {
      var motivo = await A.confirmar('Anular ' + d.cert_consecutivo, '<p>El certificado quedará <strong>anulado</strong> (no se borra: ISO 15489). Si el donante ya lo recibió, avísale que no es válido. Para corregir datos, emite uno nuevo registrando la donación otra vez.</p>', 'Anular', true);
      if (!motivo) return;
      var r = await sb.rpc('anular_donacion', { p_id: d.id, p_motivo: motivo });
      if (r.error) return A.toast(A.errorTexto(r.error), 'error');
      m.cerrar(); A.toast('Certificado anulado.', 'ok'); A.VISTAS.donaciones(c);
    });
  }

  // Donación recibida por otro medio (efectivo en sede, especie, transferencia sin reporte)
  function nuevaManual(c) {
    var m = A.modal('Registrar donación recibida', '<form id="dn-man" class="grid sm:grid-cols-2 gap-4">' +
      '<div><label class="etiqueta req" for="mn-tp">Persona</label><select id="mn-tp" class="input"><option value="natural">Natural</option><option value="juridica">Jurídica (empresa)</option></select></div>' +
      '<div><label class="etiqueta req" for="mn-td">Tipo de documento</label><select id="mn-td" class="input">' + Object.keys(DOCS).map(function (k) { return '<option value="' + k + '">' + DOCS[k] + '</option>'; }).join('') + '</select></div>' +
      '<div><label class="etiqueta req" for="mn-doc">Número</label><input id="mn-doc" class="input" maxlength="20"></div>' +
      '<div><label class="etiqueta req" for="mn-nom">Nombre o razón social</label><input id="mn-nom" class="input" maxlength="150"></div>' +
      '<div><label class="etiqueta req" for="mn-email">Correo</label><input id="mn-email" type="email" class="input" maxlength="254"></div>' +
      '<div><label class="etiqueta" for="mn-tel">Celular</label><input id="mn-tel" class="input" maxlength="30"></div>' +
      '<div><label class="etiqueta req" for="mn-clase">Clase</label><select id="mn-clase" class="input"><option value="dinero">Dinero</option><option value="especie">Especie</option></select></div>' +
      '<div><label class="etiqueta req" for="mn-medio">Medio</label><select id="mn-medio" class="input">' + Object.keys(MEDIOS).filter(function (k) { return k !== 'nequi' && k !== 'daviplata'; }).map(function (k) { return '<option value="' + k + '">' + MEDIOS[k] + '</option>'; }).join('') + '</select></div>' +
      '<div><label class="etiqueta req" for="mn-valor">Valor (COP)</label><input id="mn-valor" class="input font-mono" inputmode="numeric"></div>' +
      '<div><label class="etiqueta req" for="mn-fecha">Fecha</label><input id="mn-fecha" type="date" class="input" max="' + hoy() + '" value="' + hoy() + '"></div>' +
      '<p class="sm:col-span-2 text-xs text-amber-800 bg-amber-50 rounded-lg p-2">Solo se certifican donaciones a la cuenta Bancolombia 589-000053-75 o en especie. Nequi y Daviplata no reciben certificado.</p>' +
      '<div class="sm:col-span-2"><label class="etiqueta" for="mn-esp">Descripción de los bienes (si es en especie)</label><textarea id="mn-esp" class="input" rows="2" maxlength="500"></textarea></div>' +
      '<label class="sm:col-span-2 flex items-start gap-2 text-sm"><input type="checkbox" id="mn-aut" class="mt-1"> El donante autorizó el tratamiento de sus datos (Ley 1581): firmó el formato o lo aceptó por escrito.</label>' +
      '<div class="sm:col-span-2 flex justify-end gap-2"><button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button><button class="btn btn-primario">Guardar y verificar</button></div></form>', { ancho: true });
    $('#dn-man', m.el).addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var v = function (id) { return $('#' + id, m.el).value.trim(); };
      if (!$('#mn-aut', m.el).checked) return A.toast('Se necesita la autorización de datos del donante.', 'error');
      var fila = { origen: 'panel', estado: 'pendiente', tipo_persona: v('mn-tp'), tipo_documento: v('mn-td'), documento: v('mn-doc'), nombre: v('mn-nom'),
        email: v('mn-email'), telefono: v('mn-tel') || null, clase_bien: v('mn-clase'), medio: v('mn-medio'), valor_reportado: Number(v('mn-valor').replace(/[^\d]/g, '')),
        fecha_donacion: v('mn-fecha'), descripcion_especie: v('mn-esp') || null, autoriza_datos: true };
      var btn = this.querySelector('.btn-primario'); A.ocupado(btn, true, 'Guardando...');
      var r = await sb.from('donaciones').insert(fila).select('*').single();
      A.ocupado(btn, false);
      if (r.error) return A.toast(A.errorTexto(r.error).replace(/check constraint.*/, 'revisa los datos (documento, correo y valor).'), 'error');
      m.cerrar(); pestana = 'pendiente'; A.VISTAS.donaciones(c); detalle(r.data, c);
    });
  }

  async function exportar() {
    var anio = prompt('¿De qué año exportas el registro de donaciones (DON-001)?', String(new Date().getFullYear()));
    if (!anio || !/^\d{4}$/.test(anio)) return;
    var r = await sb.from('donaciones').select('*').gte('creado_en', anio + '-01-01').lt('creado_en', (+anio + 1) + '-01-01').order('creado_en');
    if (r.error) return A.toast(A.errorTexto(r.error), 'error');
    csv([['Radicado', 'Estado', 'Certificado', 'Fecha reporte', 'Fecha recibido', 'Tipo persona', 'Tipo doc', 'Documento', 'Nombre / razón social', 'Correo', 'Ciudad',
      'Clase', 'Descripción especie', 'Medio', 'Referencia', 'Valor reportado', 'Valor certificado', 'Destinación', 'Motivo rechazo/anulación', 'Hash PDF']]
      .concat((r.data || []).map(function (x) {
        return [x.radicado, x.estado, x.cert_consecutivo, x.creado_en.slice(0, 10), x.fecha_recibido, x.tipo_persona, x.tipo_documento, x.documento, x.nombre, x.email, x.ciudad,
          x.clase_bien, x.descripcion_especie, MEDIOS[x.medio] || x.medio, x.referencia, x.valor_reportado, x.valor_recibido, x.destinacion, x.motivo_rechazo || x.motivo_anulacion, x.cert_hash];
      })), 'DON-001_registro-donaciones_' + anio + '.csv');
  }

  // --- Campañas --------------------------------------------------------------
  async function campanas(cont, c) {
    var r = await sb.from('campanas').select('*').order('orden').order('inicio', { ascending: false });
    var pub = await sb.rpc('campanas_publicas');
    var rec = {}; (pub.data || []).forEach(function (p) { rec[p.id] = p; });
    var filas = r.data || [];
    cont.innerHTML = '<div class="flex justify-between items-center mb-3"><p class="text-sm text-slate-600">Las campañas publicadas se muestran con su termómetro en Inicio y en Donar. Solo suman las donaciones <strong>certificadas</strong> y el recaudo externo.</p>' +
      (esAdmin() ? '<button class="btn btn-primario btn-chico" id="cp-nueva">➕ Nueva campaña</button>' : '') + '</div>' +
      (filas.length ? '<div class="grid md:grid-cols-2 gap-4">' + filas.map(function (x, i) {
        var p = rec[x.id], pct = p ? Math.min(100, Math.round(p.recaudado * 100 / x.meta)) : 0;
        return '<article class="tarjeta p-5"><div class="flex justify-between gap-2"><h3 class="font-display font-bold text-cedine-blue">' + esc(x.nombre) + '</h3>' +
          '<span class="chip ' + (x.publicada ? 'chip-verde">Publicada' : 'chip-gris">Oculta') + '</span></div>' +
          '<p class="text-xs text-slate-500 mb-3">' + fecha(x.inicio) + (x.fin ? ' → ' + fecha(x.fin) : '') + '</p>' +
          '<div class="termo-barra-admin"><div style="width:' + pct + '%"></div></div>' +
          '<p class="text-sm mt-2"><strong>' + (p ? pesos(p.recaudado) : '—') + '</strong> de ' + pesos(x.meta) + ' · ' + pct + '%' + (p ? ' · ' + p.donantes + ' donante(s)' : '') + '</p>' +
          (esAdmin() ? '<div class="flex gap-2 mt-3"><button class="btn btn-secundario btn-chico" data-cped="' + i + '">✏️ Editar</button><button class="btn btn-secundario btn-chico" data-cpdel="' + i + '">🗑️</button></div>' : '') + '</article>';
      }).join('') + '</div>' : '<div class="tarjeta p-8 text-center text-slate-500">Aún no hay campañas. Crea una (por ejemplo «Navidad 2026») para mostrar el termómetro en la página.</div>');
    if ($('#cp-nueva', cont)) $('#cp-nueva', cont).addEventListener('click', function () { formCampana(null, c); });
    $$('[data-cped]', cont).forEach(function (b) { b.addEventListener('click', function () { formCampana(filas[b.dataset.cped], c); }); });
    $$('[data-cpdel]', cont).forEach(function (b) {
      b.addEventListener('click', async function () {
        var x = filas[b.dataset.cpdel];
        if (!(await A.confirmar('Eliminar «' + x.nombre + '»', '<p>Las donaciones asociadas se conservan, pero quedan sin campaña.</p>', 'Eliminar'))) return;
        var r2 = await sb.from('campanas').delete().eq('id', x.id);
        if (r2.error) return A.toast(A.errorTexto(r2.error), 'error');
        A.VISTAS.donaciones(c);
      });
    });
  }
  function formCampana(x, c) {
    x = x || {};
    var m = A.modal(x.id ? 'Editar campaña' : 'Nueva campaña', '<form id="f-cp" class="grid sm:grid-cols-2 gap-4">' +
      '<div class="sm:col-span-2"><label class="etiqueta req" for="cp-nom">Nombre</label><input id="cp-nom" class="input" maxlength="80" value="' + esc(x.nombre || '') + '" placeholder="Ej.: Navidad 2026: regalos y kits escolares"></div>' +
      '<div class="sm:col-span-2"><label class="etiqueta" for="cp-desc">Descripción corta</label><textarea id="cp-desc" class="input" rows="2" maxlength="400">' + esc(x.descripcion || '') + '</textarea></div>' +
      '<div><label class="etiqueta req" for="cp-meta">Meta (COP)</label><input id="cp-meta" class="input font-mono" inputmode="numeric" value="' + (x.meta || '') + '"></div>' +
      '<div><label class="etiqueta" for="cp-ext">Recaudo externo (eventos, alcancías)</label><input id="cp-ext" class="input font-mono" inputmode="numeric" value="' + (x.recaudo_externo || 0) + '"></div>' +
      '<div><label class="etiqueta req" for="cp-ini">Inicio</label><input id="cp-ini" type="date" class="input" value="' + esc(x.inicio || hoy()) + '"></div>' +
      '<div><label class="etiqueta" for="cp-fin">Fin</label><input id="cp-fin" type="date" class="input" value="' + esc(x.fin || '') + '"></div>' +
      '<div><label class="etiqueta" for="cp-ord">Orden</label><input id="cp-ord" type="number" class="input" value="' + (x.orden || 0) + '"></div>' +
      '<label class="flex items-center gap-2 text-sm self-end pb-3"><input type="checkbox" id="cp-pub" ' + (x.publicada ? 'checked' : '') + '> Publicar el termómetro en la página</label>' +
      '<div class="sm:col-span-2 flex justify-end gap-2"><button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button><button class="btn btn-primario">Guardar</button></div></form>');
    $('#f-cp', m.el).addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var v = function (id) { return $('#' + id, m.el).value.trim(); };
      var fila = { nombre: v('cp-nom'), descripcion: v('cp-desc') || null, meta: Number(v('cp-meta').replace(/[^\d]/g, '')), recaudo_externo: Number(v('cp-ext').replace(/[^\d]/g, '')) || 0,
        inicio: v('cp-ini'), fin: v('cp-fin') || null, orden: parseInt(v('cp-ord'), 10) || 0, publicada: $('#cp-pub', m.el).checked };
      if (fila.nombre.length < 3 || !(fila.meta > 0)) return A.toast('Escribe el nombre y la meta.', 'error');
      if (fila.fin && fila.fin < fila.inicio) return A.toast('La fecha de fin no puede ser anterior al inicio.', 'error');
      var r = x.id ? await sb.from('campanas').update(fila).eq('id', x.id).select('id') : await sb.from('campanas').insert(fila).select('id');
      if (r.error) return A.toast(A.errorTexto(r.error), 'error');
      m.cerrar(); A.toast('Campaña guardada.', 'ok'); A.VISTAS.donaciones(c);
    });
  }

  // --- Ajustes del certificado ----------------------------------------------
  async function ajustes(cont) {
    var cfg = await config(true).catch(function (e) { cont.innerHTML = '<p class="text-red-700">' + esc(A.errorTexto(e)) + '</p>'; });
    if (!cfg) return;
    var campo = function (id, et, val, o) { o = o || {}; return '<div class="' + (o.ancho ? 'sm:col-span-2' : '') + '"><label class="etiqueta ' + (o.req ? 'req' : '') + '" for="aj-' + id + '">' + et + '</label>' +
      (o.area ? '<textarea id="aj-' + id + '" class="input" rows="3" maxlength="600">' + esc(val || '') + '</textarea>' : '<input id="aj-' + id + '" class="input" maxlength="150" value="' + esc(val || '') + '">') + '</div>'; };
    cont.innerHTML = '<form id="f-aj" class="tarjeta p-6 grid sm:grid-cols-2 gap-4">' +
      '<h2 class="sm:col-span-2 font-display font-bold text-lg text-cedine-blue">Firmantes del certificado</h2>' +
      campo('rep', 'Representante legal', cfg.rep_legal_nombre, { req: true }) + campo('repdoc', 'Cédula del representante legal', cfg.rep_legal_documento, { req: true }) +
      campo('cont', 'Contador público', cfg.contador_nombre, { req: true }) + campo('contdoc', 'Cédula del contador', cfg.contador_documento, { req: true }) +
      campo('tp', 'Tarjeta profesional del contador', cfg.contador_tp, { req: true }) + campo('ciudad', 'Ciudad de expedición', cfg.ciudad, { req: true }) +
      '<div><span class="etiqueta">Firma escaneada del representante legal (PNG fondo transparente)</span><input type="file" id="aj-frep" accept="image/png,image/jpeg" class="input">' + (cfg.firma_rep_path ? '<p class="text-xs text-cedine-green-dark mt-1">✅ Firma cargada</p>' : '') + '</div>' +
      '<div><span class="etiqueta">Firma escaneada del contador</span><input type="file" id="aj-fcont" accept="image/png,image/jpeg" class="input">' + (cfg.firma_contador_path ? '<p class="text-xs text-cedine-green-dark mt-1">✅ Firma cargada</p>' : '') + '</div>' +
      '<h2 class="sm:col-span-2 font-display font-bold text-lg text-cedine-blue mt-4">Régimen tributario y cuenta</h2>' +
      '<label class="sm:col-span-2 flex items-start gap-2 text-sm"><input type="checkbox" id="aj-rte" class="mt-1" ' + (cfg.rte_activo ? 'checked' : '') + '> La fundación está calificada en el <strong>Régimen Tributario Especial</strong> (RUT con responsabilidad 04). Si se desmarca, los certificados dirán que no otorgan el descuento del art. 257.</label>' +
      campo('rteres', 'Soporte RTE que aparece en el certificado (opcional)', cfg.rte_resolucion, { ancho: true }) +
      campo('banco', 'Banco', cfg.banco) + campo('cuenta', 'Número de cuenta', cfg.numero_cuenta) +
      campo('dest', 'Destinación por defecto', cfg.destinacion_defecto, { ancho: true, area: true }) +
      '<div class="sm:col-span-2 flex justify-between items-center gap-2 flex-wrap"><button type="button" class="btn btn-secundario" id="aj-prueba">👁️ Ver certificado de muestra</button><button class="btn btn-primario">Guardar ajustes</button></div></form>';
    async function subirFirma(input, nombre) {
      var f = input.files[0]; if (!f) return null;
      if (f.size > 1048576) throw new Error('La firma debe pesar menos de 1 MB.');
      var path = nombre + '.' + (f.type === 'image/png' ? 'png' : 'jpg');
      var r = await sb.storage.from('firmas').upload(path, f, { contentType: f.type, upsert: true });
      if (r.error) throw r.error;
      return path;
    }
    $('#f-aj', cont).addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var v = function (id) { return $('#aj-' + id, cont).value.trim(); };
      var btn = this.querySelector('.btn-primario'); A.ocupado(btn, true, 'Guardando...');
      try {
        var fila = { rep_legal_nombre: v('rep'), rep_legal_documento: v('repdoc') || null, contador_nombre: v('cont') || null, contador_documento: v('contdoc') || null,
          contador_tp: v('tp') || null, ciudad: v('ciudad') || 'Bogotá D.C.', rte_activo: $('#aj-rte', cont).checked, rte_resolucion: v('rteres') || null,
          banco: v('banco') || 'Bancolombia', numero_cuenta: v('cuenta'), destinacion_defecto: v('dest'), actualizado_en: new Date().toISOString() };
        var fr = await subirFirma($('#aj-frep', cont), 'representante-legal'); if (fr) fila.firma_rep_path = fr;
        var fc = await subirFirma($('#aj-fcont', cont), 'contador'); if (fc) fila.firma_contador_path = fc;
        var r = await sb.from('donacion_config').update(fila).eq('id', 1).select('id');
        if (r.error) throw r.error;
        cfgCache = null; A.toast('Ajustes guardados.', 'ok'); ajustes(cont);
      } catch (e) { A.toast(A.errorTexto(e), 'error'); }
      A.ocupado(btn, false);
    });
    $('#aj-prueba', cont).addEventListener('click', async function () {
      var b = this; A.ocupado(b, true, 'Generando...');
      try {
        var blob = await generarCertificado({ id: '0', radicado: 'DON-0000-0000', cert_consecutivo: 'CDO-MUESTRA', cert_codigo: 'MUESTRA0', nombre: 'Donante de Ejemplo S.A.S.',
          tipo_documento: 'NIT', documento: '900123456-7', fecha_recibido: hoy(), clase_bien: 'dinero', valor_recibido: 1250000, medio: 'transferencia', referencia: '0012345',
          destinacion: (await config()).destinacion_defecto, cert_emitido_en: new Date().toISOString() });
        A.descargarBlob(blob, 'CDO-MUESTRA.pdf');
      } catch (e) { A.toast(A.errorTexto(e), 'error'); }
      A.ocupado(b, false);
    });
  }

  // --- Transparencia (art. 364-5 E.T.) --------------------------------------
  var NUMERALES = ['Denominación, identificación y domicilio', 'Descripción de la actividad meritoria', 'Monto y destino de la reinversión del beneficio o excedente neto',
    'Monto y destino de las asignaciones permanentes', 'Nombres e identificación de cargos gerenciales, directivos o de control', 'Monto total de pagos salariales a los miembros de los cuerpos directivos',
    'Nombres e identificación de los fundadores', 'Monto del patrimonio a 31 de diciembre del año anterior', 'Donaciones recibidas (valor global)',
    'Donaciones de eventos colectivos', 'Informe anual de resultados', 'Estados financieros', 'Certificado del representante legal o revisor fiscal y declaración de renta', 'Recursos de cooperación internacional no reembolsable'];
  async function transparencia(cont) {
    var r = await sb.from('transparencia').select('*').order('numeral').order('anio', { ascending: false });
    var filas = r.data || [];
    var hay = {}; filas.forEach(function (x) { hay[x.numeral] = true; });
    cont.innerHTML = '<div class="tarjeta p-5 mb-4 text-sm text-slate-700">Contenido de <a class="underline" href="/transparencia" target="_blank" rel="noopener">fundacioncedine.org/transparencia</a>. El art. 364-5 E.T. exige publicar en la página web de la entidad la información del registro web de la DIAN; actualízala cada año (plazo vigente: 30 de junio). Los numerales en rojo aún no tienen información.</div>' +
      '<div class="flex flex-wrap gap-2 mb-4">' + NUMERALES.map(function (n, i) { return '<span class="chip ' + (hay[i + 1] ? 'chip-verde' : 'chip-rojo') + '" title="' + esc(n) + '">' + (i + 1) + '</span>'; }).join('') + '</div>' +
      '<div class="flex justify-end mb-3"><button class="btn btn-primario btn-chico" id="tr-nuevo">➕ Agregar información</button></div>' +
      (filas.length ? '<div class="tarjeta overflow-x-auto"><table class="tabla"><thead><tr><th>N.º</th><th>Título</th><th>Año</th><th>Soporte</th><th>Estado</th><th></th></tr></thead><tbody>' + filas.map(function (x, i) {
        return '<tr><td>' + x.numeral + '</td><td>' + esc(x.titulo) + '</td><td>' + (x.anio || '') + '</td><td>' + (x.archivo_path ? '📄 PDF' : x.enlace ? '🔗 Enlace' : '—') + '</td>' +
          '<td><span class="chip ' + (x.publicado ? 'chip-verde">Publicado' : 'chip-gris">Oculto') + '</span></td><td class="whitespace-nowrap"><button class="btn-icono" data-tred="' + i + '" aria-label="Editar">✏️</button><button class="btn-icono" data-trdel="' + i + '" aria-label="Eliminar">🗑️</button></td></tr>';
      }).join('') + '</tbody></table></div>' : '');
    $('#tr-nuevo', cont).addEventListener('click', function () { formTr(null, cont); });
    $$('[data-tred]', cont).forEach(function (b) { b.addEventListener('click', function () { formTr(filas[b.dataset.tred], cont); }); });
    $$('[data-trdel]', cont).forEach(function (b) {
      b.addEventListener('click', async function () {
        var x = filas[b.dataset.trdel];
        if (!(await A.confirmar('Eliminar «' + x.titulo + '»', '<p>Dejará de verse en /transparencia.</p>', 'Eliminar'))) return;
        if (x.archivo_path) await sb.storage.from('transparencia').remove([x.archivo_path]);
        var r2 = await sb.from('transparencia').delete().eq('id', x.id);
        if (r2.error) return A.toast(A.errorTexto(r2.error), 'error');
        transparencia(cont);
      });
    });
  }
  function formTr(x, cont) {
    x = x || {};
    var m = A.modal(x.id ? 'Editar información' : 'Agregar información de transparencia', '<form id="f-tr" class="grid sm:grid-cols-2 gap-4">' +
      '<div class="sm:col-span-2"><label class="etiqueta req" for="tr-num">Numeral del art. 364-5</label><select id="tr-num" class="input">' + NUMERALES.map(function (n, i) {
        return '<option value="' + (i + 1) + '" ' + (x.numeral === i + 1 ? 'selected' : '') + '>' + (i + 1) + '. ' + esc(n) + '</option>'; }).join('') + '</select></div>' +
      '<div class="sm:col-span-2"><label class="etiqueta req" for="tr-tit">Título</label><input id="tr-tit" class="input" maxlength="160" value="' + esc(x.titulo || '') + '"></div>' +
      '<div><label class="etiqueta" for="tr-anio">Año</label><input id="tr-anio" type="number" class="input" min="2014" max="2100" value="' + (x.anio || new Date().getFullYear() - 1) + '"></div>' +
      '<label class="flex items-center gap-2 text-sm self-end pb-3"><input type="checkbox" id="tr-pub" ' + (x.id ? (x.publicado ? 'checked' : '') : 'checked') + '> Publicado</label>' +
      '<div class="sm:col-span-2"><label class="etiqueta" for="tr-cont">Texto</label><textarea id="tr-cont" class="input" rows="5" maxlength="6000">' + esc(x.contenido || '') + '</textarea></div>' +
      '<div><label class="etiqueta" for="tr-pdf">Documento PDF (máx. 15 MB)</label><input id="tr-pdf" type="file" accept="application/pdf" class="input">' + (x.archivo_path ? '<p class="text-xs text-cedine-green-dark mt-1">✅ Ya tiene PDF (subir otro lo reemplaza)</p>' : '') + '</div>' +
      '<div><label class="etiqueta" for="tr-url">o enlace externo (https://)</label><input id="tr-url" class="input" maxlength="300" value="' + esc(x.enlace || '') + '"></div>' +
      '<div class="sm:col-span-2 flex justify-end gap-2"><button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button><button class="btn btn-primario">Guardar</button></div></form>', { ancho: true });
    $('#tr-num', m.el).addEventListener('change', function () { if (!$('#tr-tit', m.el).value) $('#tr-tit', m.el).value = NUMERALES[this.value - 1]; });
    if (!x.id) $('#tr-tit', m.el).value = NUMERALES[0];
    $('#f-tr', m.el).addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var btn = this.querySelector('.btn-primario'); A.ocupado(btn, true, 'Guardando...');
      try {
        var url = $('#tr-url', m.el).value.trim();
        if (url && !/^https:\/\//i.test(url)) throw new Error('El enlace debe empezar por https://');
        var fila = { numeral: +$('#tr-num', m.el).value, titulo: $('#tr-tit', m.el).value.trim(), anio: +$('#tr-anio', m.el).value || null, contenido: $('#tr-cont', m.el).value.trim() || null,
          enlace: url || null, publicado: $('#tr-pub', m.el).checked, actualizado_en: new Date().toISOString() };
        var f = $('#tr-pdf', m.el).files[0];
        if (f) {
          if (f.type !== 'application/pdf' || f.size > 15 * 1048576) throw new Error('Sube un PDF de máximo 15 MB.');
          var path = (fila.anio || 'sin-anio') + '/' + fila.numeral + '-' + Date.now() + '.pdf';
          var up = await sb.storage.from('transparencia').upload(path, f, { contentType: 'application/pdf', upsert: false });
          if (up.error) throw up.error;
          if (x.archivo_path) await sb.storage.from('transparencia').remove([x.archivo_path]);
          fila.archivo_path = path;
        }
        var r = x.id ? await sb.from('transparencia').update(fila).eq('id', x.id).select('id') : await sb.from('transparencia').insert(fila).select('id');
        if (r.error) throw r.error;
        m.cerrar(); A.toast('Información guardada.', 'ok'); transparencia(cont);
      } catch (e) { A.toast(A.errorTexto(e), 'error'); }
      A.ocupado(btn, false);
    });
  }
});
