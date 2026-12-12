/* Fundación CEDINE · Portal del donante (/mis-donaciones)
 * Acceso con enlace enviado al correo (sin contraseñas). El enlace se guarda solo
 * en esta pestaña (sessionStorage) y se borra de la barra de direcciones. */
(function () {
  'use strict';
  var CLAVE = 'cedine-portal';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pesos = function (n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-CO'); };
  var fecha = function (f) { if (!f) return '—'; var d = new Date(String(f).slice(0, 10) + 'T12:00:00'); return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }); };
  var MEDIOS = { breb: 'Bre-B (@cedine)', transferencia: 'Transferencia', consignacion: 'Consignación', nequi: 'Nequi', daviplata: 'Daviplata', pse: 'PSE', efectivo: 'Efectivo', especie: 'En especie', cheque: 'Cheque', otro: 'Otro' };
  var ESTADOS = { pendiente: ['En verificación', 'bg-amber-100 text-amber-900'], aprobada: ['Certificada', 'bg-emerald-100 text-emerald-900'], rechazada: ['No aprobada', 'bg-slate-200 text-slate-700'], anulada: ['Anulada', 'bg-slate-200 text-slate-700'] };

  function leerToken() {
    var m = /[#&]acceso=([A-Za-z0-9_-]{40,60})/.exec(location.hash || '');
    if (m) {
      try { sessionStorage.setItem(CLAVE, m[1]); } catch (e) {}
      history.replaceState(null, '', location.pathname + location.search);
      return m[1];
    }
    try { return sessionStorage.getItem(CLAVE); } catch (e) { return null; }
  }
  function salir(msg) {
    try { sessionStorage.removeItem(CLAVE); } catch (e) {}
    $('md-panel').hidden = true; $('md-panel').innerHTML = '';
    $('md-acceso').hidden = false;
    if (msg) { $('md-msg').textContent = msg; $('md-msg').className = 'mt-4 text-sm text-amber-800'; }
  }

  function boton(url, texto) {
    return url ? '<a href="' + esc(url) + '" class="inline-flex items-center gap-1 bg-cedine-blue text-white text-sm font-display font-semibold px-4 py-2 rounded-full hover:brightness-110" rel="noopener">⬇️ ' + esc(texto) + '</a>' : '';
  }

  function pintar(d) {
    var anuales = d.anuales || [], dons = d.donaciones || [];
    var total = dons.filter(function (x) { return x.estado === 'aprobada'; }).reduce(function (t, x) { return t + Number(x.valor || 0); }, 0);
    var h = '<div class="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">' +
      '<div><p class="text-xs font-display font-bold uppercase tracking-wider text-slate-500">Sesión de</p><p class="font-semibold text-cedine-blue break-all">' + esc(d.email) + '</p>' +
      '<p class="text-sm text-slate-600 mt-1">Total certificado: <strong>' + pesos(total) + '</strong> · ¡Gracias por tu apoyo! 💚</p></div>' +
      '<button id="md-salir" class="text-sm underline text-slate-600 hover:text-cedine-blue self-start sm:self-center">Salir</button></div>';
    if (anuales.length) {
      h += '<h2 class="font-display font-bold text-2xl text-cedine-blue mb-3">Certificados anuales</h2><div class="grid sm:grid-cols-2 gap-4 mb-8">' +
        anuales.map(function (a) {
          return '<div class="bg-white rounded-3xl p-6 shadow-sm border-2 border-cedine-green"><p class="text-xs font-display font-bold uppercase tracking-wider text-emerald-800">Año gravable ' + esc(a.anio) + '</p>' +
            '<p class="text-2xl font-bold text-cedine-blue mt-1">' + pesos(a.total) + '</p><p class="text-sm text-slate-600 mb-4">' + esc(a.cantidad) + ' donación(es) · ' + esc(a.consecutivo) + '</p>' +
            (a.descarga ? boton(a.descarga, 'Descargar certificado anual') : '<p class="text-sm text-slate-500">En preparación.</p>') + '</div>';
        }).join('') + '</div>';
    }
    h += '<h2 class="font-display font-bold text-2xl text-cedine-blue mb-3">Tus donaciones</h2>';
    if (!dons.length) h += '<p class="text-slate-600">No encontramos donaciones con este correo.</p>';
    h += '<div class="space-y-3">' + dons.map(function (x) {
      var e = ESTADOS[x.estado] || [x.estado, 'bg-slate-200'];
      var accion = x.estado === 'aprobada'
        ? (x.descarga ? boton(x.descarga, 'Certificado ' + (x.consecutivo || '')) : '<p class="text-xs text-slate-500">Certificado ' + esc(x.consecutivo || '') + ' en preparación. Si lo necesitas ya, escríbenos a contacto@fundacioncedine.org.</p>')
        : x.estado === 'pendiente' ? '<p class="text-xs text-slate-500">La estamos verificando con el extracto bancario. Te avisaremos por correo.</p>' : '';
      return '<div class="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">' +
        '<div><div class="flex flex-wrap items-center gap-2"><strong class="text-lg text-cedine-blue">' + pesos(x.valor) + '</strong><span class="text-xs font-semibold px-2 py-0.5 rounded-full ' + e[1] + '">' + esc(e[0]) + '</span></div>' +
        '<p class="text-sm text-slate-600">' + esc(fecha(x.fecha)) + ' · ' + esc(x.clase_bien === 'especie' ? 'En especie' : (MEDIOS[x.medio] || x.medio)) + (x.campana ? ' · ' + esc(x.campana) : '') + '</p>' +
        '<p class="text-xs text-slate-400 font-mono">' + esc(x.radicado) + '</p></div><div class="sm:text-right">' + accion + '</div></div>';
    }).join('') + '</div>' +
      '<p class="text-xs text-slate-500 mt-6">Los enlaces de descarga duran 10 minutos; si vencen, recarga la página. Tu sesión se cierra al cerrar esta pestaña.</p>';
    $('md-panel').innerHTML = h;
    $('md-panel').hidden = false;
    $('md-acceso').hidden = true;
    $('md-salir').addEventListener('click', function () { salir('Cerraste la sesión.'); });
  }

  async function cargar(token) {
    $('md-panel').hidden = false;
    $('md-panel').innerHTML = '<p class="text-slate-500 text-center py-10">Cargando tus donaciones…</p>';
    $('md-acceso').hidden = true;
    try {
      var r = await fetch('/api/donante/datos', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) return salir(j.error || 'No pudimos abrir tu sesión. Pide un enlace nuevo.');
      pintar(j);
    } catch (e) { salir('No hay conexión. Intenta de nuevo.'); }
  }

  $('md-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var email = $('md-email').value.trim(), msg = $('md-msg'), b = $('md-boton');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Escribe un correo válido.'; msg.className = 'mt-4 text-sm text-red-700'; $('md-email').setAttribute('aria-invalid', 'true'); return; }
    $('md-email').removeAttribute('aria-invalid');
    b.disabled = true; b.textContent = 'Enviando…';
    try {
      var r = await fetch('/api/donante/enlace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, sitio: $('md-sitio').value }) });
      var j = await r.json().catch(function () { return {}; });
      msg.textContent = r.ok ? j.mensaje : (j.error || 'No pudimos enviar el enlace.');
      msg.className = 'mt-4 text-sm ' + (r.ok ? 'text-emerald-800' : 'text-red-700');
      if (r.ok && window.gtag) gtag('event', 'portal_donante_enlace');
    } catch (err) { msg.textContent = 'No hay conexión. Intenta de nuevo.'; msg.className = 'mt-4 text-sm text-red-700'; }
    b.disabled = false; b.textContent = 'Enviarme el enlace';
  });

  var t = leerToken();
  if (t) cargar(t);
  // Enlace abierto con la página ya cargada (solo cambia el #)
  window.addEventListener('hashchange', function () {
    if (/[#&]acceso=/.test(location.hash)) { var n = leerToken(); if (n) cargar(n); }
  });
})();
