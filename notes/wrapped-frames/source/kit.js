// Shared kit for the style-frame mockups. Palette C only.
const PAL = { night: '#0b0c10', paper: '#f3efe6', ink: '#16181c', light: '#f2f4f7',
  pink: '#ff3d8b', orange: '#ff8a1f', yellow: '#ffd23f', cyan: '#2ec5ff', cobalt: '#1f4fd1' }
const HUES = ['pink', 'orange', 'yellow', 'cyan', 'cobalt'].map(k => PAL[k])
function rgb(h) { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) }
function rgba(h, a) { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${a})` }
function mix(a, b, t) { const A = rgb(a), B = rgb(b); const c = A.map((v, i) => Math.round(v + (B[i] - v) * t)); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('') }
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 } }
// value noise + fbm
function makeNoise(seed) {
  const r = rng(seed); const p = new Float32Array(512 * 512); for (let i = 0; i < p.length; i++) p[i] = r()
  const at = (x, y) => p[((y & 511) << 9) | (x & 511)]
  const sm = t => t * t * (3 - 2 * t)
  const n = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi)
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1)
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf }
  const fbm = (x, y, o = 5) => { let v = 0, amp = 0.5, f = 1, tot = 0; for (let i = 0; i < o; i++) { v += amp * n(x * f, y * f); tot += amp; amp *= 0.5; f *= 2.03 } return v / tot }
  return { n, fbm }
}
function lum(r, g, b) { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
function contrast(l1, l2) { const a = Math.max(l1, l2), b = Math.min(l1, l2); return (a + 0.05) / (b + 0.05) }
// paper fibre / grain on whatever is drawn, per-pixel, no darkening layer: a +/- jitter
function grain(ctx, W, H, amt, seed = 7) {
  const r = rng(seed); const img = ctx.getImageData(0, 0, W, H); const d = img.data
  for (let i = 0; i < d.length; i += 4) { const j = (r() - 0.5) * amt; d[i] += j; d[i + 1] += j; d[i + 2] += j }
  ctx.putImageData(img, 0, 0)
}
