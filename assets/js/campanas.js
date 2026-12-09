/*!
 * Fundación CEDINE · Termómetro de campañas
 * Muestra las campañas publicadas desde el panel (Donaciones → Campañas) con el
 * recaudo verificado. Solo datos agregados: nunca se publican nombres de donantes.
 * Uso: <section id="termometros" hidden></section>  (y opcional data-compacto)
 */
(function () {
  'use strict';
  var URL = 'https://sjfoivxzmaxaevsvjqcv.supabase.co';
  var KEY = 'sb_publishable_ateiww11CKWirRw0Vamh8g_wOf1vvAB';
  var reducir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function pesos(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-CO'); }
  function diasRestantes(fin) {
    if (!fin) return '';
    var d = Math.ceil((new Date(fin + 'T23:59:59-05:00') - new Date()) / 86400000);
    return d > 1 ? 'Quedan ' + d + ' días' : d === 1 ? '¡Último día!' : 'Campaña finalizada';
  }

  async function campanas() {
    try {
      var r = await fetch(URL + '/rest/v1/rpc/campanas_publicas', {
        method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: '{}'
      });
      return r.ok ? await r.json() : [];
    } catch (e) { return []; }
  }

  function tarjeta(c) {
    var pct = Math.min(100, Math.round(Number(c.recaudado) * 100 / Number(c.meta)));
    return '<article class="termo" data-pct="' + pct + '">' +
      '<div class="flex flex-wrap items-end justify-between gap-2 mb-3">' +
        '<div><p class="text-xs font-display font-bold uppercase tracking-wider text-cedine-orange-dark">Campaña activa</p>' +
        '<h2 class="font-display font-bold text-xl sm:text-2xl text-cedine-blue leading-tight">' + esc(c.nombre) + '</h2></div>' +
        '<p class="font-display font-bold text-3xl text-cedine-green-dark" aria-hidden="true"><span data-contar="' + pct + '">' + (reducir ? pct : 0) + '</span>%</p>' +
      '</div>' +
      (c.descripcion ? '<p class="text-sm text-slate-600 mb-4">' + esc(c.descripcion) + '</p>' : '') +
      '<div class="termo-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Avance de la campaña ' + esc(c.nombre) + ': ' + pct + ' %"><div class="termo-relleno"' + (reducir ? ' style="width:' + pct + '%"' : '') + '></div></div>' +
      '<div class="flex flex-wrap justify-between gap-2 mt-3 text-sm">' +
        '<span><strong class="text-cedine-blue">' + pesos(c.recaudado) + '</strong> <span class="text-slate-500">de ' + pesos(c.meta) + '</span></span>' +
        '<span class="text-slate-500">' + (Number(c.donantes) ? Number(c.donantes) + ' donante' + (Number(c.donantes) === 1 ? '' : 's') + ' · ' : '') + esc(diasRestantes(c.fin)) + '</span>' +
      '</div>' +
      '<a href="/donar#reportar" class="mt-4 inline-flex items-center gap-2 text-sm font-display font-bold text-cedine-orange-dark hover:underline" data-solo-inicio>Quiero aportar →</a>' +
    '</article>';
  }

  function animar(el) {
    var pct = +el.dataset.pct;
    var relleno = el.querySelector('.termo-relleno');
    var num = el.querySelector('[data-contar]');
    if (reducir) return;
    requestAnimationFrame(function () { relleno.style.width = pct + '%'; });
    var t0 = performance.now(), dur = 1600;
    (function paso(t) {
      var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      num.textContent = Math.round(pct * e);
      if (k < 1) requestAnimationFrame(paso);
    })(t0);
  }

  async function iniciar() {
    var cont = document.getElementById('termometros');
    if (!cont) return;
    var lista = (await campanas()).filter(function (c) { return Number(c.meta) > 0; });
    window.CedineCampanas = lista; // lo usa el formulario de donar
    document.dispatchEvent(new CustomEvent('cedine:campanas', { detail: lista }));
    if (!lista.length) return;
    var enDonar = /\/donar/.test(location.pathname);
    cont.innerHTML = '<div class="max-w-5xl mx-auto grid gap-5 ' + (lista.length > 1 ? 'md:grid-cols-2' : '') + '">' + lista.slice(0, 2).map(tarjeta).join('') + '</div>';
    if (enDonar) cont.querySelectorAll('[data-solo-inicio]').forEach(function (a) { a.href = '#reportar'; a.textContent = 'Ya doné: reportar mi aporte →'; });
    cont.hidden = false;
    var obs = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { animar(e.target); obs.unobserve(e.target); } });
    }, { threshold: 0.4 }) : null;
    cont.querySelectorAll('.termo').forEach(function (el) { obs ? obs.observe(el) : animar(el); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
