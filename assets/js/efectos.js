/*!
 * Fundación CEDINE · Efectos de la portada
 *  1. Palabra gigante: al bajar, la cámara entra entre la D y la I de "CEDINE"
 *     y aparece el mensaje principal.
 *  2. Tarjetas en abanico: las tres líneas de trabajo se abren al bajar y la
 *     pila se inclina en 3D con el mouse.
 * Se desactiva con "reducir movimiento" (WCAG 2.3.3).
 */
(function () {
  'use strict';
  var reducir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cine = document.querySelector('.cine-escena');
  var aban = document.querySelector('.abanico-escena');
  if (!cine && !aban) return;
  var revela = document.querySelector('.cine-revela');
  if (reducir) { if (revela) { revela.style.opacity = 1; revela.classList.add('activa'); } return; }

  var lim = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  var suave = function (v, a, b) { var t = lim((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  var progreso = function (el) { var r = el.getBoundingClientRect(); return lim(-r.top / (r.height - innerHeight), 0, 1); };

  // Chispas de fondo
  var ch = document.querySelector('.cine-chispas');
  if (ch) {
    var h = '';
    for (var i = 0; i < 26; i++) h += '<i style="left:' + ((i * 37) % 100) + '%;top:' + ((i * 53) % 100) + '%;animation-delay:' + -(i % 6) + 's"></i>';
    ch.innerHTML = h;
  }

  var raton = { mx: 0, my: 0, tx: 0, ty: 0 };
  if (window.matchMedia('(pointer: fine)').matches) {
    document.addEventListener('pointermove', function (e) {
      raton.mx = e.clientX / innerWidth - 0.5; raton.my = e.clientY / innerHeight - 0.5; pedir();
    }, { passive: true });
  }

  var pal = cine && cine.querySelector('.cine-palabra');
  var bajo = cine && cine.querySelector('.cine-bajo');
  function pintarCine() {
    var p = progreso(cine);
    if (p >= 1 && cine.getBoundingClientRect().bottom < 0) return;
    var z = 1 + Math.pow(suave(p, 0.02, 0.62), 2.4) * 26;
    if (z < 1.01) {   // el zoom entra por el espacio entre la D y la I
      var d = pal.querySelector('.k3').getBoundingClientRect(), ii = pal.querySelector('.k4').getBoundingClientRect(), pr = pal.getBoundingClientRect();
      pal.style.transformOrigin = ((d.right + ii.left) / 2 - pr.left).toFixed(1) + 'px ' + (d.top + d.height * 0.55 - pr.top).toFixed(1) + 'px';
    }
    pal.style.transform = 'translate3d(' + (raton.tx * -14).toFixed(1) + 'px,' + (raton.ty * -10).toFixed(1) + 'px,0) scale(' + z.toFixed(3) + ')';
    pal.style.opacity = (1 - suave(p, 0.42, 0.62)).toFixed(3);
    bajo.style.opacity = (1 - suave(p, 0, 0.12)).toFixed(3);
    var o = suave(p, 0.5, 0.78);
    revela.style.opacity = o.toFixed(3);
    revela.style.transform = 'translateY(' + ((1 - o) * 30).toFixed(1) + 'px)';
    revela.classList.toggle('activa', o > 0.6);
  }

  var cartas = aban ? Array.prototype.slice.call(aban.querySelectorAll('.abanico-carta')) : [];
  var pila = aban && aban.querySelector('.abanico-pila');
  var mesa = aban && aban.querySelector('.abanico-mesa');
  function pintarAbanico() {
    var r = aban.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    var p = progreso(aban), ab = suave(p, 0.02, 0.55), w = innerWidth;
    var paso = w < 1024 ? Math.min(90, w * 0.2) : Math.min(170, mesa.clientWidth * 0.28);
    cartas.forEach(function (c) {
      var k = +c.dataset.i - 1;
      var ang = k * (3 + 11 * ab), x = k * paso * ab, y = Math.abs(k) * 26 * ab - (1 - ab) * k * 10;
      c.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,' + (k === 0 ? 40 * ab : 0).toFixed(1) + 'px) rotate(' + ang.toFixed(2) + 'deg)';
      c.style.zIndex = k === 0 ? 3 : 2;
    });
    pila.style.transform = 'rotateY(' + (raton.tx * 22).toFixed(2) + 'deg) rotateX(' + (-raton.ty * 16).toFixed(2) + 'deg)';
  }

  var pendiente = false;
  function pintar() {
    pendiente = false;
    raton.tx += (raton.mx - raton.tx) * 0.1; raton.ty += (raton.my - raton.ty) * 0.1;
    if (cine) pintarCine();
    if (aban) pintarAbanico();
    if (Math.abs(raton.mx - raton.tx) > 0.001 || Math.abs(raton.my - raton.ty) > 0.001) pedir();
  }
  function pedir() { if (!pendiente) { pendiente = true; requestAnimationFrame(pintar); } }
  window.addEventListener('scroll', pedir, { passive: true });
  window.addEventListener('resize', pedir);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(pedir);
  pintar();
})();
