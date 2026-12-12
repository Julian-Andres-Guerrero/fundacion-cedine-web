/*!
 * Fundación CEDINE · Generador de códigos QR (ISO/IEC 18004), sin dependencias.
 * Modo byte (UTF-8), corrección de errores M (15 %), versiones 1 a 10 (hasta 213 bytes).
 * Uso: CedineQR.matriz('https://…') → array de filas con true (oscuro) / false (claro).
 * Basado en el algoritmo de referencia de Nayuki (MIT).
 */
(function (raiz) {
  'use strict';
  // Corrección M: palabras de corrección por bloque y número de bloques, por versión (índice = versión)
  var ECC_POR_BLOQUE = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  var BLOQUES = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  var MAX_VERSION = 10;

  function modulosDatos(v) {
    var r = (16 * v + 128) * v + 64;
    if (v >= 2) {
      var na = Math.floor(v / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (v >= 7) r -= 36;
    }
    return r;
  }
  function palabrasDatos(v) { return Math.floor(modulosDatos(v) / 8) - ECC_POR_BLOQUE[v] * BLOQUES[v]; }

  // --- Reed-Solomon sobre GF(256) con polinomio 0x11D ---
  function mult(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xFF;
  }
  function divisor(grado) {
    var r = [];
    for (var i = 0; i < grado - 1; i++) r.push(0);
    r.push(1);
    var raizG = 1;
    for (i = 0; i < grado; i++) {
      for (var j = 0; j < r.length; j++) {
        r[j] = mult(r[j], raizG);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raizG = mult(raizG, 0x02);
    }
    return r;
  }
  function residuo(datos, div) {
    var r = div.map(function () { return 0; });
    datos.forEach(function (b) {
      var f = b ^ r.shift();
      r.push(0);
      div.forEach(function (c, i) { r[i] ^= mult(c, f); });
    });
    return r;
  }

  function utf8(texto) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(texto));
    return unescape(encodeURIComponent(texto)).split('').map(function (c) { return c.charCodeAt(0); });
  }

  function matriz(texto) {
    var bytes = utf8(String(texto));
    // 1) Versión mínima que alcanza
    var v;
    for (v = 1; v <= MAX_VERSION; v++) {
      var bitsCuenta = v <= 9 ? 8 : 16;
      if (4 + bitsCuenta + bytes.length * 8 <= palabrasDatos(v) * 8) break;
    }
    if (v > MAX_VERSION) throw new Error('Texto demasiado largo para el código QR.');

    // 2) Flujo de bits: modo byte (0100), cuenta, datos, terminador y relleno
    var bits = [];
    function poner(valor, n) { for (var i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); }
    poner(4, 4);
    poner(bytes.length, v <= 9 ? 8 : 16);
    bytes.forEach(function (b) { poner(b, 8); });
    var capacidad = palabrasDatos(v) * 8;
    poner(0, Math.min(4, capacidad - bits.length));
    poner(0, (8 - bits.length % 8) % 8);
    for (var relleno = 0xEC; bits.length < capacidad; relleno ^= 0xEC ^ 0x11) poner(relleno, 8);
    var datos = [];
    for (var i = 0; i < bits.length; i += 8) {
      var b = 0;
      for (var k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
      datos.push(b);
    }

    // 3) Bloques, corrección de errores e intercalado
    var nb = BLOQUES[v], eccLen = ECC_POR_BLOQUE[v], totales = Math.floor(modulosDatos(v) / 8);
    var cortos = nb - totales % nb, largoCorto = Math.floor(totales / nb);
    var div = divisor(eccLen), bloques = [];
    for (i = 0, k = 0; i < nb; i++) {
      var dat = datos.slice(k, k + largoCorto - eccLen + (i < cortos ? 0 : 1));
      k += dat.length;
      var ecc = residuo(dat, div);
      if (i < cortos) dat.push(0);   // marcador que se omite al intercalar
      bloques.push(dat.concat(ecc));
    }
    var final = [];
    for (i = 0; i < bloques[0].length; i++) {
      bloques.forEach(function (bl, j) {
        if (i !== largoCorto - eccLen || j >= cortos) final.push(bl[i]);
      });
    }

    // 4) Matriz con patrones de función
    var n = v * 4 + 17;
    var m = [], fn = [];
    for (i = 0; i < n; i++) { m.push(new Array(n).fill(false)); fn.push(new Array(n).fill(false)); }
    function fijar(x, y, oscuro) { m[y][x] = oscuro; fn[y][x] = true; }

    for (i = 0; i < n; i++) { fijar(6, i, i % 2 === 0); fijar(i, 6, i % 2 === 0); }   // temporización
    function buscador(x, y) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var d = Math.max(Math.abs(dx), Math.abs(dy)), xx = x + dx, yy = y + dy;
        if (xx >= 0 && xx < n && yy >= 0 && yy < n) fijar(xx, yy, d !== 2 && d !== 4);
      }
    }
    buscador(3, 3); buscador(n - 4, 3); buscador(3, n - 4);
    if (v >= 2) {   // alineación
      var na = Math.floor(v / 7) + 2;
      var paso = Math.floor((v * 8 + na * 3 + 5) / (na * 4 - 4)) * 2;
      var pos = [6];
      for (var p = n - 7; pos.length < na; p -= paso) pos.splice(1, 0, p);
      pos.forEach(function (a, ia) {
        pos.forEach(function (bb, ib) {
          if ((ia === 0 && ib === 0) || (ia === 0 && ib === na - 1) || (ia === na - 1 && ib === 0)) return;
          for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) fijar(a + dx, bb + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        });
      });
    }
    function bitsFormato(mascara) {
      var d = (0 << 3) | mascara;   // nivel M = 00
      var r = d;
      for (var j = 0; j < 10; j++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var f = ((d << 10) | r) ^ 0x5412;
      var bit = function (j) { return ((f >>> j) & 1) !== 0; };
      for (j = 0; j <= 5; j++) fijar(8, j, bit(j));
      fijar(8, 7, bit(6)); fijar(8, 8, bit(7)); fijar(7, 8, bit(8));
      for (j = 9; j < 15; j++) fijar(14 - j, 8, bit(j));
      for (j = 0; j < 8; j++) fijar(n - 1 - j, 8, bit(j));
      for (j = 8; j < 15; j++) fijar(8, n - 15 + j, bit(j));
      fijar(8, n - 8, true);
    }
    bitsFormato(0);   // reserva las zonas de formato
    if (v >= 7) {
      var r = v;
      for (i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      var vb = (v << 12) | r;
      for (i = 0; i < 18; i++) {
        var o = ((vb >>> i) & 1) !== 0, a = n - 11 + i % 3, c = Math.floor(i / 3);
        fijar(a, c, o); fijar(c, a, o);
      }
    }

    // 5) Datos en zigzag
    var idx = 0;
    for (var der = n - 1; der >= 1; der -= 2) {
      if (der === 6) der = 5;
      for (var vert = 0; vert < n; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = der - j, subiendo = ((der + 1) & 2) === 0, y = subiendo ? n - 1 - vert : vert;
          if (!fn[y][x] && idx < final.length * 8) {
            m[y][x] = ((final[idx >>> 3] >>> (7 - (idx & 7))) & 1) !== 0;
            idx++;
          }
        }
      }
    }

    // 6) Máscara: se prueba cada una y se elige la de menor penalización
    var MASCARAS = [
      function (x, y) { return (x + y) % 2 === 0; },
      function (x, y) { return y % 2 === 0; },
      function (x) { return x % 3 === 0; },
      function (x, y) { return (x + y) % 3 === 0; },
      function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
      function (x, y) { return x * y % 2 + x * y % 3 === 0; },
      function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; },
      function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }
    ];
    function aplicar(k) {
      for (var yy = 0; yy < n; yy++) for (var xx = 0; xx < n; xx++) if (!fn[yy][xx] && MASCARAS[k](xx, yy)) m[yy][xx] = !m[yy][xx];
    }
    function penalizacion() {
      var p = 0, x, y, oscuros = 0;
      for (var dir = 0; dir < 2; dir++) {
        for (var a = 0; a < n; a++) {
          var run = 0, prev = null, linea = [];
          for (var bb = 0; bb < n; bb++) {
            var val = dir === 0 ? m[a][bb] : m[bb][a];
            linea.push(val);
            if (val === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
            else { run = 1; prev = val; }
          }
          var s = linea.map(function (q) { return q ? 1 : 0; }).join('');
          var mt = s.match(/00001011101|10111010000/g);   // patrón parecido al buscador
          if (mt) p += 40 * mt.length;
        }
      }
      for (y = 0; y < n - 1; y++) for (x = 0; x < n - 1; x++) {
        var c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
      }
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) if (m[y][x]) oscuros++;
      var k = Math.ceil(Math.abs(oscuros * 20 - n * n * 10) / (n * n)) - 1;
      return p + Math.max(0, k) * 10;
    }
    var mejor = 0, menor = Infinity;
    for (var k2 = 0; k2 < 8; k2++) {
      aplicar(k2); bitsFormato(k2);
      var pen = penalizacion();
      if (pen < menor) { menor = pen; mejor = k2; }
      aplicar(k2);   // deshace (XOR)
    }
    aplicar(mejor); bitsFormato(mejor);
    return m;
  }

  raiz.CedineQR = { matriz: matriz };
  if (typeof module !== 'undefined' && module.exports) module.exports = raiz.CedineQR;
})(typeof window !== 'undefined' ? window : globalThis);
