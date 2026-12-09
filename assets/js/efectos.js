/*!
 * Fundación CEDINE · Efectos de la portada
 * Paisaje andino por capas: cada capa se desplaza a distinta velocidad con el
 * scroll y, en computador, sigue suavemente al mouse. Se desactiva si la persona
 * pidió "reducir movimiento" en su sistema (WCAG 2.3.3).
 */
(function () {
  'use strict';
  var hero = document.querySelector('.heroandes');
  if (!hero) return;
  var reducir = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducir) return;

  var capas = Array.prototype.slice.call(hero.querySelectorAll('.capa'));
  var contenido = hero.querySelector('.relative.z-10');
  var mx = 0, my = 0, tx = 0, ty = 0, sy = 0, pendiente = false;
  var conMouse = window.matchMedia('(pointer: fine)').matches;

  hero.classList.add('heroandes-entrada');

  function pintar() {
    pendiente = false;
    tx += (mx - tx) * 0.08; ty += (my - ty) * 0.08;     // inercia suave
    var alto = hero.offsetHeight;
    if (sy > alto) return;                               // fuera de pantalla: no calcular
    capas.forEach(function (c) {
      var p = parseFloat(c.dataset.prof) || 0.2;
      var m = parseFloat(c.dataset.mouse || 40);
      c.style.transform = 'translate3d(' + (tx * p * m).toFixed(1) + 'px,' + (sy * p + ty * p * m * 0.5).toFixed(1) + 'px,0)';
    });
    if (contenido) {
      var k = Math.min(1, sy / (alto * 0.8));
      contenido.style.transform = 'translate3d(0,' + (sy * 0.18).toFixed(1) + 'px,0)';
      contenido.style.opacity = String(1 - k * 0.85);
    }
    if (Math.abs(mx - tx) > 0.002 || Math.abs(my - ty) > 0.002) pedir();
  }
  function pedir() { if (!pendiente) { pendiente = true; requestAnimationFrame(pintar); } }

  window.addEventListener('scroll', function () { sy = window.pageYOffset; pedir(); }, { passive: true });
  if (conMouse) {
    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect();
      mx = (e.clientX - r.left) / r.width - 0.5;
      my = (e.clientY - r.top) / r.height - 0.5;
      pedir();
    }, { passive: true });
    hero.addEventListener('pointerleave', function () { mx = 0; my = 0; pedir(); });
  }
  sy = window.pageYOffset; pedir();
})();
