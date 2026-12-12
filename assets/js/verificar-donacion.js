/* Fundación CEDINE · Verificación pública de certificados de donación (/verificar-donacion) */
(function () {
  'use strict';
  var URL_SB = 'https://sjfoivxzmaxaevsvjqcv.supabase.co';
  var KEY = 'sb_publishable_ateiww11CKWirRw0Vamh8g_wOf1vvAB';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pesos = function (n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-CO'); };
  var fecha = function (f) { if (!f) return '—'; return new Date(String(f).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }); };
  var normal = function (c) { return String(c || '').toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 8); };

  function fila(k, v) { return '<div class="flex justify-between gap-4 py-2 border-b border-slate-100 last:border-0"><dt class="text-slate-500">' + k + '</dt><dd class="font-semibold text-right">' + v + '</dd></div>'; }

  async function verificar(codigo) {
    var out = $('vd-resultado');
    if (!/^[0-9A-F]{8}$/.test(codigo)) { out.innerHTML = '<p class="text-red-700 text-sm">El código tiene 8 caracteres (números del 0 al 9 y letras de la A a la F).</p>'; return; }
    out.innerHTML = '<p class="text-slate-500 text-sm">Verificando…</p>';
    history.replaceState(null, '', location.pathname + '?c=' + codigo);
    try {
      var r = await fetch(URL_SB + '/rest/v1/rpc/verificar_certificado_donacion', {
        method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_codigo: codigo })
      });
      if (!r.ok) throw new Error();
      var d = await r.json();
      if (!d) {
        out.innerHTML = '<div class="rounded-2xl border-2 border-red-300 bg-red-50 p-5"><p class="font-display font-bold text-lg text-red-800">❌ No encontramos un certificado con el código ' + esc(codigo) + '</p>' +
          '<p class="text-sm text-red-900 mt-1">Revisa que esté bien escrito. Si el problema sigue, escríbenos: un certificado que no aparece aquí no fue emitido por la fundación.</p></div>';
        return;
      }
      var vigente = d.estado === 'vigente';
      out.innerHTML = '<div class="rounded-2xl border-2 ' + (vigente ? 'border-emerald-300 bg-emerald-50' : 'border-amber-300 bg-amber-50') + ' p-5">' +
        '<p class="font-display font-bold text-lg ' + (vigente ? 'text-emerald-800' : 'text-amber-900') + '">' + (vigente ? '✅ Certificado auténtico y vigente' : '⚠️ Este certificado fue ANULADO y no es válido') + '</p>' +
        '<p class="text-sm text-slate-600 mb-3">Emitido por la Fundación CEDINE · NIT 900.773.102-4</p><dl class="text-sm">' +
        fila('Certificado', '<span class="font-mono">' + esc(d.consecutivo) + '</span>') +
        fila('Tipo', d.tipo === 'anual' ? 'Anual consolidado · año gravable ' + esc(d.anio) + ' (' + esc(d.cantidad) + ' donaciones)' : 'Donación individual' + (d.clase_bien === 'especie' ? ' en especie' : '')) +
        fila('Donante', esc(d.donante) + ' · ' + esc(d.documento)) +
        (d.fecha ? fila('Fecha de la donación', esc(fecha(d.fecha))) : '') +
        fila(d.tipo === 'anual' ? 'Valor total' : 'Valor', pesos(d.valor)) +
        fila('Fecha de emisión', esc(fecha(d.emitido))) + '</dl></div>';
      if (window.gtag) gtag('event', 'verificar_certificado', { resultado: d.estado });
    } catch (e) {
      out.innerHTML = '<p class="text-red-700 text-sm">No pudimos consultar en este momento. Intenta de nuevo en unos minutos.</p>';
    }
  }

  $('vd-form').addEventListener('submit', function (e) { e.preventDefault(); verificar(normal($('vd-codigo').value)); });
  var c = normal(new URLSearchParams(location.search).get('c'));
  if (c) { $('vd-codigo').value = c; verificar(c); }
})();
