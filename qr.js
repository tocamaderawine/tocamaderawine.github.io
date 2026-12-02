// QR encoder, byte mode, error correction M, versions 1–6. Enough for a slot link.
// No dependencies. index.html uses qrSvg(); the Node tests decode the matrix.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.QR = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  // version: size, alignment centers, [block count, data codewords per block, ecc per block], remainder bits
  var V = {
    1: { size: 21, align: [], blocks: [1, 16, 10], rem: 0 },
    2: { size: 25, align: [6, 18], blocks: [1, 28, 16], rem: 7 },
    3: { size: 29, align: [6, 22], blocks: [1, 44, 26], rem: 7 },
    4: { size: 33, align: [6, 26], blocks: [2, 32, 18], rem: 7 },
    5: { size: 37, align: [6, 30], blocks: [2, 43, 22], rem: 7 },
    6: { size: 41, align: [6, 34], blocks: [4, 27, 16], rem: 7 }
  };

  function gfMul(a, b) {
    var p = 0;
    for (var i = 0; i < 8; i++) { if (b & 1) p ^= a; var hi = a & 0x80; a = (a << 1) & 255; if (hi) a ^= 0x1d; b >>= 1; }
    return p;
  }
  var EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = gfMul(x, 2); }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();
  function gfPow(a, n) { return n === 0 ? 1 : EXP[(LOG[a] * n) % 255]; }

  function rsGen(n) {
    var g = [1];
    for (var i = 0; i < n; i++) {
      var ng = new Array(g.length + 1).fill(0);
      for (var j = 0; j < g.length; j++) {
        ng[j] ^= g[j];
        ng[j + 1] ^= gfMul(g[j], gfPow(2, i));
      }
      g = ng;
    }
    return g;
  }
  function rs(data, n) {
    var g = rsGen(n), res = data.concat(new Array(n).fill(0));
    for (var i = 0; i < data.length; i++) {
      var c = res[i];
      if (!c) continue;
      for (var j = 0; j < g.length; j++) res[i + j] ^= gfMul(g[j], c);
    }
    return res.slice(data.length);
  }

  function bytesOf(text) {
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function pickVersion(len) {
    for (var v = 1; v <= 6; v++) {
      var spec = V[v], data = spec.blocks[0] * spec.blocks[1];
      if (len + 3 <= data) return v; // mode + count + terminator/pad room, checked again exactly below
    }
    return 0;
  }

  function dataCodewords(text) {
    var raw = bytesOf(text);
    var v = 0, spec, cap, i;
    for (v = 1; v <= 6; v++) {
      spec = V[v]; cap = spec.blocks[0] * spec.blocks[1];
      if (raw.length + 2 <= cap) break;
    }
    if (v > 6) throw new Error("Link is too long for a QR label");
    var bits = [];
    function put(val, n) { for (var b = n - 1; b >= 0; b--) bits.push((val >>> b) & 1); }
    put(0b0100, 4); put(raw.length, 8);
    for (i = 0; i < raw.length; i++) put(raw[i], 8);
    var term = Math.min(4, cap * 8 - bits.length);
    put(0, term);
    while (bits.length % 8) bits.push(0);
    var bytes = [];
    for (i = 0; i < bits.length; i += 8) {
      var n = 0;
      for (var k = 0; k < 8; k++) n = (n << 1) | bits[i + k];
      bytes.push(n);
    }
    var pad = 0xec;
    while (bytes.length < cap) { bytes.push(pad); pad ^= 0xec ^ 0x11; }
    return { v: v, bytes: bytes };
  }

  function interleave(v, bytes) {
    var spec = V[v], nb = spec.blocks[0], db = spec.blocks[1], eb = spec.blocks[2];
    var blocks = [], ecc = [], o = 0, i, j;
    for (i = 0; i < nb; i++) { var d = bytes.slice(o, o + db); o += db; blocks.push(d); ecc.push(rs(d, eb)); }
    var out = [];
    for (j = 0; j < db; j++) for (i = 0; i < nb; i++) out.push(blocks[i][j]);
    for (j = 0; j < eb; j++) for (i = 0; i < nb; i++) out.push(ecc[i][j]);
    return out;
  }

  function blank(size) {
    var m = [], f = [];
    for (var y = 0; y < size; y++) { m.push(new Array(size).fill(0)); f.push(new Array(size).fill(false)); }
    return { m: m, f: f };
  }
  function setF(g, x, y, bit) { if (x < 0 || y < 0 || x >= g.m.length || y >= g.m.length) return; g.m[y][x] = bit ? 1 : 0; g.f[y][x] = true; }
  function finder(g, x0, y0) {
    for (var y = -1; y <= 7; y++) for (var x = -1; x <= 7; x++) {
      var xx = x0 + x, yy = y0 + y;
      if (xx < 0 || yy < 0 || xx >= g.m.length || yy >= g.m.length) continue;
      var on = x >= 0 && x <= 6 && y >= 0 && y <= 6 && (x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4));
      setF(g, xx, yy, on);
    }
  }
  function alignment(g, cx, cy) {
    for (var y = -2; y <= 2; y++) for (var x = -2; x <= 2; x++) {
      var on = Math.max(Math.abs(x), Math.abs(y)) !== 1;
      setF(g, cx + x, cy + y, on);
    }
  }
  function reserve(v) {
    var spec = V[v], n = spec.size, g = blank(n), i;
    finder(g, 0, 0); finder(g, n - 7, 0); finder(g, 0, n - 7);
    for (i = 0; i < n; i++) { if (!g.f[6][i]) setF(g, i, 6, i % 2 === 0); if (!g.f[i][6]) setF(g, 6, i, i % 2 === 0); }
    var a = spec.align;
    for (var yi = 0; yi < a.length; yi++) for (var xi = 0; xi < a.length; xi++) {
      var x = a[xi], y = a[yi];
      if (g.f[y][x]) continue;
      alignment(g, x, y);
    }
    setF(g, 8, n - 8, 1); // dark module
    // format info areas (filled per mask later, but reserved now)
    for (i = 0; i < 8; i++) { if (!g.f[8][i]) g.f[8][i] = true; if (!g.f[i][8]) g.f[i][8] = true; }
    if (!g.f[8][8]) g.f[8][8] = true;
    for (i = 0; i < 8; i++) { g.f[8][n - 1 - i] = true; g.f[n - 1 - i][8] = true; }
    return g;
  }

  function formatBits(mask) {
    var ecc = 0; // M
    var d = (ecc << 3) | mask, v = d << 10, gen = 0b10100110111;
    for (var i = 14; i >= 10; i--) if ((v >>> i) & 1) v ^= gen << (i - 10);
    return ((d << 10) | (v & 0x3ff)) ^ 0b101010000010010;
  }
  function applyFormat(g, mask) {
    var bits = formatBits(mask), n = g.m.length, i;
    var pos1 = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]];
    for (i = 0; i < 15; i++) { var b = (bits >>> (14 - i)) & 1; g.m[pos1[i][1]][pos1[i][0]] = b; }
    var horiz = [n - 1, n - 2, n - 3, n - 4, n - 5, n - 6, n - 7, n - 8];
    for (i = 0; i < 8; i++) g.m[8][horiz[i]] = (bits >>> (14 - i)) & 1;
    for (i = 0; i < 7; i++) g.m[n - 7 + i][8] = (bits >>> (6 - i)) & 1;
  }

  function maskBit(mask, x, y) {
    if (mask === 0) return (x + y) % 2 === 0;
    if (mask === 1) return y % 2 === 0;
    if (mask === 2) return x % 3 === 0;
    if (mask === 3) return (x + y) % 3 === 0;
    if (mask === 4) return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    if (mask === 5) return ((x * y) % 2 + (x * y) % 3) === 0;
    if (mask === 6) return (((x * y) % 2 + (x * y) % 3) % 2) === 0;
    return (((x + y) % 2 + (x * y) % 3) % 2) === 0;
  }

  function place(v, codewords, mask) {
    var g = reserve(v), n = g.m.length, bits = [];
    for (var i = 0; i < codewords.length; i++) for (var b = 7; b >= 0; b--) bits.push((codewords[i] >>> b) & 1);
    for (var r = 0; r < V[v].rem; r++) bits.push(0);
    var bi = 0, upward = true;
    for (var col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (var k = 0; k < n; k++) {
        var y = upward ? n - 1 - k : k;
        for (var dx = 0; dx < 2; dx++) {
          var x = col - dx;
          if (g.f[y][x]) continue;
          var bit = bi < bits.length ? bits[bi++] : 0;
          if (maskBit(mask, x, y)) bit ^= 1;
          g.m[y][x] = bit;
        }
      }
      upward = !upward;
    }
    applyFormat(g, mask);
    return g.m;
  }

  function penalty(m) {
    var n = m.length, p = 0, y, x, run, k;
    for (y = 0; y < n; y++) {
      run = 1;
      for (x = 1; x < n; x++) { if (m[y][x] === m[y][x - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; }
    }
    for (x = 0; x < n; x++) {
      run = 1;
      for (y = 1; y < n; y++) { if (m[y][x] === m[y - 1][x]) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; }
    }
    for (y = 0; y < n - 1; y++) for (x = 0; x < n - 1; x++) {
      var c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
    }
    var dark = 0;
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) dark += m[y][x];
    var pct = Math.abs(dark * 100 / (n * n) - 50);
    p += Math.floor(pct / 5) * 10;
    // finder-like 1:1:3:1:1 in rows and columns
    function bad(bits) {
      var s = bits.join(""), extra = 0;
      var a = "10111010000", b = "00001011101";
      for (k = 0; k + 11 <= s.length; k++) { var w = s.slice(k, k + 11); if (w === a || w === b) extra += 40; }
      return extra;
    }
    for (y = 0; y < n; y++) p += bad(m[y]);
    for (x = 0; x < n; x++) { var col = []; for (y = 0; y < n; y++) col.push(m[y][x]); p += bad(col); }
    return p;
  }

  function matrix(text) {
    var built = dataCodewords(String(text));
    var codewords = interleave(built.v, built.bytes);
    var best = null, bestP = 1e9, mask;
    for (mask = 0; mask < 8; mask++) {
      var m = place(built.v, codewords, mask), p = penalty(m);
      if (p < bestP) { bestP = p; best = m; }
    }
    return best;
  }

  function svg(text) {
    var m = matrix(text), n = m.length, q = 4, s = n + q * 2, y, x, rect = "";
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) if (m[y][x]) rect += '<rect x="' + (x + q) + '" y="' + (y + q) + '" width="1" height="1"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + s + " " + s + '" shape-rendering="crispEdges"><rect width="' + s + '" height="' + s + '" fill="#fff"/>' + rect + "</svg>";
  }

  return { matrix: matrix, svg: svg };
});
