/* Fundación CEDINE · Página de transparencia (art. 364-5 E.T.): lee la tabla "transparencia" */
(function () {
  'use strict';
  var URL = 'https://sjfoivxzmaxaevsvjqcv.supabase.co';
  var KEY = 'sb_publishable_ateiww11CKWirRw0Vamh8g_wOf1vvAB';
  var H = { apikey: KEY, Authorization: 'Bearer ' + KEY };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function parrafos(t) { return esc(t).split(/\n{2,}/).map(function (p) { return '<p class="mb-2">' + p.replace(/\n/g, '<br>') + '</p>'; }).join(''); }
  var NUM = ['Denominación, identificación y domicilio', 'Actividad meritoria', 'Reinversión del beneficio o excedente neto', 'Asignaciones permanentes',
    'Cargos gerenciales, directivos y de control', 'Pagos salariales a directivos', 'Fundadores', 'Patrimonio', 'Donaciones recibidas', 'Donaciones de eventos colectivos',
    'Informe anual de resultados', 'Estados financieros', 'Certificado del representante legal y declaración de renta', 'Cooperación internacional'];

  async function cargar() {
    var lista = document.getElementById('tr-lista');
    try {
      var r = await fetch(URL + '/rest/v1/transparencia?select=numeral,titulo,contenido,enlace,archivo_path,anio&publicado=eq.true&order=numeral.asc,anio.desc', { headers: H });
      var filas = r.ok ? await r.json() : [];
      var grupos = {};
      filas.forEach(function (f) { (grupos[f.numeral] = grupos[f.numeral] || []).push(f); });
      lista.innerHTML = NUM.map(function (n, i) {
        var g = grupos[i + 1] || [];
        return '<details class="bg-white rounded-2xl border border-slate-100 shadow-sm group"' + (i < 2 ? ' open' : '') + '>' +
          '<summary class="cursor-pointer list-none flex items-center gap-3 p-5 font-display font-semibold text-cedine-blue">' +
          '<span class="paso-num shrink-0">' + (i + 1) + '</span><span class="flex-1">' + esc(n) + '</span>' +
          '<span class="text-xs font-sans font-normal ' + (g.length ? 'text-cedine-green-dark' : 'text-slate-500') + '">' + (g.length ? 'Publicado' : 'En actualización') + '</span></summary>' +
          '<div class="px-5 pb-5 text-sm text-slate-700 leading-relaxed">' + (g.length ? g.map(function (f) {
            var url = f.archivo_path ? URL + '/storage/v1/object/public/transparencia/' + f.archivo_path.split('/').map(encodeURIComponent).join('/') : (/^https:\/\//i.test(f.enlace || '') ? f.enlace : '');   // solo enlaces https (evita javascript:)
            return '<div class="border-t border-slate-100 pt-3 mt-3 first:border-0 first:mt-0 first:pt-0">' +
              '<p class="font-semibold text-slate-800">' + esc(f.titulo) + (f.anio ? ' <span class="text-slate-500 font-normal">· ' + f.anio + '</span>' : '') + '</p>' +
              (f.contenido ? parrafos(f.contenido) : '') +
              (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener" class="inline-flex items-center gap-1 mt-1 text-cedine-orange-dark font-semibold underline">📄 Ver documento</a>' : '') + '</div>';
          }).join('') : '<p class="text-slate-500">Información en proceso de publicación. Puedes solicitarla a contacto@fundacioncedine.org o fundacedine@gmail.com.</p>') + '</div></details>';
      }).join('');
    } catch (e) {
      lista.innerHTML = '<p class="text-slate-600">No pudimos cargar la información. Intenta de nuevo más tarde.</p>';
    }
    try {
      var anio = new Date().getFullYear();
      var rr = await fetch(URL + '/rest/v1/rpc/resumen_donaciones', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, H), body: JSON.stringify({ p_anio: anio }) });
      var d = rr.ok ? (await rr.json())[0] : null;
      if (d) {
        document.getElementById('tr-anio').textContent = anio;
        document.getElementById('tr-total').textContent = '$' + Math.round(d.total).toLocaleString('es-CO');
        document.getElementById('tr-cant').textContent = String(d.cantidad);
      }
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cargar); else cargar();
})();
