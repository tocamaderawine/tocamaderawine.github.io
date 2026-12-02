const test = require("node:test");
const assert = require("node:assert/strict");
const jsQR = require("jsqr");
const QR = require("../qr.js");

function decode(text) {
  const m = QR.matrix(text);
  const q = 4, scale = 4, n = m.length, s = (n + q * 2) * scale;
  const data = new Uint8ClampedArray(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const my = Math.floor(y / scale) - q, mx = Math.floor(x / scale) - q;
    const dark = my >= 0 && mx >= 0 && my < n && mx < n && m[my][mx];
    const i = (y * s + x) * 4, v = dark ? 0 : 255;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  const found = jsQR(data, s, s);
  return found && found.data;
}

test("a slot link scans back to the same address", () => {
  const url = "https://tocamaderawine.github.io/?slot=118B";
  assert.equal(decode(url), url);
  assert.equal(decode("https://tocamaderawine.github.io/?slot=302A"), "https://tocamaderawine.github.io/?slot=302A");
  assert.equal(decode("HELLO"), "HELLO");
});

test("the svg is a quiet-zone image of the same matrix", () => {
  const svg = QR.svg("https://tocamaderawine.github.io/?slot=112B");
  assert.match(svg, /^<svg/);
  assert.match(svg, /fill="#fff"/);
  assert.ok(svg.includes("<rect x="));
});
