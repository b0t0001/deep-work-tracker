// Shan shui (after the reference): mountains dissolving into mist, a lake, two shores,
// birds, a pink sun and a seal; the far ranges washed in blue-green (qinglu) cobalt and cyan.
function paint(ctx, W, H) {
  const N = makeNoise(91), r = rng(92)
  const layer = (fn, blur) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); fn(x); ctx.filter = blur ? `blur(${blur}px)` : 'none'; ctx.drawImage(c, 0, 0); ctx.filter = 'none' }
  // a range: ridge(x) gives the top; ink is darkest at the ridge and fades down into mist
  const range = (x, ridge, xa, xb, col, dark, fall, tex) => {
    const img = x.getImageData(0, 0, W, H), d = img.data, c = rgb(col)
    for (let px = Math.max(0, xa); px < Math.min(W, xb); px++) {
      const top = ridge(px); if (top >= H) continue; const foot = Math.min(1, Math.max(0, (ridge.base - top) / 70))
      for (let py = Math.max(0, Math.floor(top)); py < H; py++) {
        const depth = py - top, t = N.fbm(px / tex, py / (tex * 1.6))
        let a = dark * Math.exp(-depth / fall) * (0.3 + 1.2 * Math.pow(t, 1.4)) * (0.8 + 0.4 * N.n(px / 3, py / 14))
        if (depth < 2) a = Math.max(a, dark * 0.9); a *= foot
        if (a < 0.01) break
        const i = (py * W + px) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = Math.min(255, d[i + 3] + a * 255)
      }
    }
    x.putImageData(img, 0, 0)
  }
  // concave flanks and a sharp-ish crest, like the brushed peaks in the reference
  const peaks = (list, base) => Object.assign(px => { let y = H; for (const [cx, cy, w] of list) { const u = Math.abs(px - cx) / w; if (u >= 1) continue; const k = Math.pow(1 - u, 1.7) * (0.9 + 0.2 * N.n(px / 26, cy)); y = Math.min(y, base - (base - cy) * k) } return y >= H ? H : y + (N.fbm(px / 18, base) - 0.5) * 16 }, { base })
  // the sun
  ctx.fillStyle = rgba(PAL.pink, 0.88); ctx.beginPath(); ctx.arc(1080, 165, 40, 0, 6.283); ctx.fill()
  // farthest range, cyan wash, very soft
  layer(x => range(x, peaks([[860, 560, 220], [1120, 545, 240], [1360, 520, 200]], 640), 0, W, mix(PAL.cyan, PAL.cobalt, 0.25), 0.5, 40, 60), 3)
  // far left peaks, small, high, fading out before the type
  layer(x => range(x, peaks([[190, 120, 190], [430, 200, 150], [40, 210, 120]], 300), 0, 700, mix(PAL.cobalt, PAL.ink, 0.45), 0.55, 40, 40), 2)
  // middle range, cobalt and ink, right
  layer(x => range(x, peaks([[1470, 110, 230], [1610, 250, 160]], 680), 0, W, mix(PAL.cobalt, PAL.ink, 0.55), 0.75, 70, 30), 1)
  // nearest right headland, ink, crisp, standing in the water
  layer(x => range(x, peaks([[1530, 560, 190]], 770), 0, W, PAL.ink, 0.85, 60, 14), 0)
  // the lake: faint horizontal strokes
  for (let i = 0; i < 70; i++) { const y = 650 + Math.pow(r(), 0.7) * 200, x = r() * W, w = 40 + r() * 260; ctx.fillStyle = rgba(mix(PAL.cobalt, PAL.ink, 0.5), 0.05 + r() * 0.12); ctx.fillRect(x, y, w, 1.2) }
  // near left shore with two trees, ink
  layer(x => {
    x.fillStyle = PAL.ink; x.beginPath(); x.moveTo(0, 800); for (let px = 0; px <= 560; px += 6) x.lineTo(px, 782 + Math.pow(px / 560, 3) * 48 + N.fbm(px / 30, 4) * 12); x.lineTo(560, 832); x.lineTo(0, 832); x.fill()
    const tree = (tx, ty, s) => { x.strokeStyle = PAL.ink; x.lineCap = 'round'
      const br = (bx, by, a, len, w, d) => { if (d > 6 || len < 4) { x.fillStyle = rgba(PAL.ink, 0.3); for (let k = 0; k < 3; k++) { x.beginPath(); x.ellipse(bx + (r() - 0.5) * 16, by + (r() - 0.5) * 10, 7 + r() * 9, 3 + r() * 4, r(), 0, 6.283); x.fill() } return }
        const ex = bx + Math.cos(a) * len, ey = by + Math.sin(a) * len; x.lineWidth = w; x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(bx + Math.cos(a + 0.3) * len * 0.5, by + Math.sin(a + 0.3) * len * 0.5, ex, ey); x.stroke()
        br(ex, ey, a - 0.4 - r() * 0.3, len * 0.72, w * 0.66, d + 1); br(ex, ey, a + 0.35 + r() * 0.3, len * 0.68, w * 0.62, d + 1) }
      br(tx, ty, -Math.PI / 2 + 0.12, 70 * s, 7 * s, 0) }
    tree(130, 790, 0.85); tree(380, 800, 0.6)
  }, 0)
  // birds
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.6; ctx.lineCap = 'round'
  for (let i = 0; i < 16; i++) { const bx = 720 + r() * 250, by = 110 + r() * 120 - (bx - 720) * 0.12, s = 4 + r() * 4; ctx.beginPath(); ctx.moveTo(bx - s, by - s * 0.5); ctx.quadraticCurveTo(bx - s * 0.3, by - s * 0.2, bx, by); ctx.quadraticCurveTo(bx + s * 0.3, by - s * 0.3, bx + s, by - s * 0.6); ctx.stroke() }
  // the seal, lower right
  ctx.fillStyle = PAL.pink; ctx.fillRect(1490, 770, 40, 40); ctx.strokeStyle = PAL.paper; ctx.lineWidth = 2.5; ctx.strokeRect(1495, 775, 30, 30)
  ctx.beginPath(); ctx.moveTo(1500, 790); ctx.lineTo(1520, 790); ctx.moveTo(1510, 780); ctx.lineTo(1510, 800); ctx.stroke()
  grain(ctx, W, H, 10)
}
