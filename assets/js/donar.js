/* Fundación CEDINE · Reporte de donación → /api/donacion (certificado tributario) */
(function () {
  'use strict';
  var form = document.getElementById('form-donacion');
  if (!form) return;
  var inicio = Date.now();
  var $ = function (id) { return document.getElementById(id); };

  // Cloudflare Turnstile: misma "Site Key" del formulario de contacto (assets/js/contacto.js)
  var TURNSTILE_SITEKEY = '';
  var turnstileToken = '';
  if (TURNSTILE_SITEKEY) {
    var caja = document.createElement('div'); caja.className = 'mt-6'; caja.id = 'turnstile-don';
    $('d-error').before(caja);
    window.onTurnstileDon = function () {
      window.turnstile.render('#turnstile-don', { sitekey: TURNSTILE_SITEKEY, language: 'es',
        callback: function (t) { turnstileToken = t; }, 'expired-callback': function () { turnstileToken = ''; } });
    };
    var s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileDon&render=explicit'; s.async = true;
    document.head.appendChild(s);
  }

  // Fecha: hoy por defecto y sin fechas futuras (hora de Bogotá)
  var hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
  $('d-fecha').max = hoy; $('d-fecha').value = hoy;

  // Persona natural / empresa
  function tipoPersona() {
    var emp = form.tipo_persona.value === 'juridica';
    $('d-nombre-etq').textContent = emp ? 'Razón social' : 'Nombre completo';
    $('d-nombre').autocomplete = emp ? 'organization' : 'name';
    var sel = $('d-tdoc');
    Array.prototype.forEach.call(sel.options, function (o) { o.disabled = emp ? o.value !== 'NIT' : false; });
    if (emp) sel.value = 'NIT'; else if (sel.value === 'NIT') sel.value = 'CC';
    $('d-doc').placeholder = emp ? 'Ej.: 900123456-7' : 'Sin puntos';
  }
  form.querySelectorAll('input[name="tipo_persona"]').forEach(function (r) { r.addEventListener('change', tipoPersona); });

  // Dinero / especie
  function claseBien() {
    var esp = form.clase_bien.value === 'especie';
    $('d-especie-caja').hidden = !esp;
    $('d-valor-etq').textContent = esp ? 'Valor comercial estimado (COP)' : 'Valor donado (COP)';
    $('d-comp-etq').textContent = esp ? 'Factura o soporte de los bienes (opcional)' : 'Comprobante de Bancolombia (foto o PDF, máx. 5 MB)';
    $('d-comp-req').hidden = esp;
    if (esp) $('d-medio').value = 'especie'; else if ($('d-medio').value === 'especie') $('d-medio').value = 'transferencia';
  }
  form.querySelectorAll('input[name="clase_bien"]').forEach(function (r) { r.addEventListener('change', claseBien); });

  // Valor con separador de miles
  var valor = $('d-valor');
  valor.addEventListener('input', function () {
    var n = valor.value.replace(/[^\d]/g, '').replace(/^0+/, '').slice(0, 11);
    valor.value = n ? '$ ' + Number(n).toLocaleString('es-CO') : '';
  });

  // Campañas publicadas (las carga assets/js/campanas.js)
  function llenarCampanas(lista) {
    var sel = $('d-campana');
    (lista || []).forEach(function (c) {
      var o = document.createElement('option'); o.value = c.id; o.textContent = c.nombre; sel.appendChild(o);
    });
    var pedida = new URLSearchParams(location.search).get('campana');
    if (pedida) sel.value = pedida;
  }
  if (window.CedineCampanas) llenarCampanas(window.CedineCampanas);
  else document.addEventListener('cedine:campanas', function (e) { llenarCampanas(e.detail); }, { once: true });

  // Comprobante: clic o arrastrar
  var zona = $('d-zona'), archivo = $('d-comp');
  function mostrarArchivo() {
    var f = archivo.files[0];
    $('d-comp-nombre').textContent = f ? '✅ ' + f.name + ' (' + (f.size / 1048576).toFixed(1) + ' MB)' : 'Toca para elegir el archivo o arrástralo aquí';
    zona.classList.toggle('con-archivo', !!f);
  }
  archivo.addEventListener('change', mostrarArchivo);
  ['dragenter', 'dragover'].forEach(function (ev) { zona.addEventListener(ev, function (e) { e.preventDefault(); zona.classList.add('arrastrando'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { zona.addEventListener(ev, function (e) { e.preventDefault(); zona.classList.remove('arrastrando'); }); });
  zona.addEventListener('drop', function (e) {
    if (e.dataTransfer && e.dataTransfer.files.length) { archivo.files = e.dataTransfer.files; mostrarArchivo(); }
  });

  function error(t, campo) {
    var p = $('d-error'); p.textContent = t; p.hidden = false;
    form.querySelectorAll('[aria-invalid]').forEach(function (x) { x.removeAttribute('aria-invalid'); });
    if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.focus(); }
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    $('d-error').hidden = true;
    var dinero = form.clase_bien.value === 'dinero';
    var f = archivo.files[0];
    if ($('d-doc').value.replace(/[^0-9A-Za-z]/g, '').length < 4) return error('Escribe tu número de documento o NIT.', $('d-doc'));
    if ($('d-nombre').value.trim().length < 3) return error('Escribe tu nombre completo o la razón social.', $('d-nombre'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test($('d-email').value.trim())) return error('Escribe un correo válido: allí te llegará el certificado.', $('d-email'));
    if (Number(valor.value.replace(/[^\d]/g, '')) < 1000) return error('Escribe el valor donado en pesos.', valor);
    if (!$('d-fecha').value || $('d-fecha').value > hoy) return error('La fecha de la donación no es válida.', $('d-fecha'));
    if (!dinero && $('d-especie').value.trim().length < 5) return error('Describe los bienes donados.', $('d-especie'));
    if (dinero && !f) return error('Adjunta el comprobante de la donación.', zona);
    if (f && f.size > 5 * 1048576) return error('El comprobante pesa más de 5 MB. Envía una captura o un PDF más liviano.', zona);
    if (!$('d-acepta').checked) return error('Debes autorizar el tratamiento de tus datos para emitir el certificado.', $('d-acepta'));
    if (TURNSTILE_SITEKEY && !turnstileToken) return error('Completa la verificación anti-robots.');

    var datos = new FormData(form);
    datos.set('valor', valor.value.replace(/[^\d]/g, ''));
    datos.set('acepta', 'true');
    datos.set('t', String(Date.now() - inicio));
    if (turnstileToken) datos.set('turnstile', turnstileToken);
    if (!f) datos.delete('comprobante');

    var btn = $('d-enviar'); btn.disabled = true; btn.textContent = 'Enviando...';
    try {
      var r = await fetch('/api/donacion', { method: 'POST', body: datos });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || 'No pudimos enviar el reporte.');
      $('d-radicado').textContent = j.radicado || '';
      $('d-ok-email').textContent = $('d-email').value.trim();
      form.hidden = true; $('d-ok').hidden = false; $('d-ok').focus();
      if (typeof window.gtag === 'function') window.gtag('event', 'donacion_reportada', { value: Number(datos.get('valor')), currency: 'COP' });
    } catch (ex) {
      error(ex.message + ' Si el problema sigue, escríbenos por WhatsApp al +57 317 263 7946.');
      if (window.turnstile && TURNSTILE_SITEKEY) { window.turnstile.reset('#turnstile-don'); turnstileToken = ''; }
    } finally { btn.disabled = false; btn.textContent = 'Enviar reporte de donación'; }
  });
})();
