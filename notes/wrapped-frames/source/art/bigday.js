// Colour field (Rothko): one day as two soft-edged fields, 15 hours of light over 9 of night.
function paint(ctx, W, H) {
  const N = makeNoise(77), x0 = 980, x1 = 1530, y0 = 70, y1 = 830
  const split = y0 + (y1 - y0) * (15 / 24)
  const field = (ya, yb, cA, cB, seed) => {
    const img = ctx.getImageData(0, 0, W, H), d = img.data
    for (let y = Math.max(0, ya - 40); y < Math.min(H, yb + 40); y++) for (let x = x0 - 40; x < x1 + 40; x++) {
      const e = N.fbm(x / 30 + seed, y / 30) * 26 - 13, f = N.fbm(x / 6, y / 90 + seed) // ragged edge, dragged brush
      const inside = Math.min(x - x0 + e, x1 - x + e, y - ya + e, yb - y + e)
      if (inside < -18) continue
      const a = Math.max(0, Math.min(1, (inside + 18) / 36)) * (0.78 + f * 0.3)
      const t = (y - ya) / (yb - ya), c = rgb(mix(cA, cB, Math.max(0, Math.min(1, t))))
      const i = (y * W + x) * 4
      for (let k = 0; k < 3; k++) d[i + k] = d[i + k] + (c[k] - d[i + k]) * Math.min(1, a)
    }
    ctx.putImageData(img, 0, 0)
  }
  field(y0, split - 14, PAL.yellow, mix(PAL.orange, PAL.pink, 0.35), 3)
  field(split + 14, y1, mix(PAL.cobalt, PAL.night, 0.25), mix(PAL.cobalt, PAL.night, 0.55), 9)
  // the light bleeding off the warm field into the ground, as the canvases do in a dim room
  ctx.globalCompositeOperation = 'lighter'
  const g = ctx.createRadialGradient(1255, 280, 60, 1255, 280, 620); g.addColorStop(0, rgba(PAL.orange, 0.16)); g.addColorStop(1, rgba(PAL.orange, 0))
  ctx.fillStyle = g; ctx.fillRect(700, 0, 900, 900); ctx.globalCompositeOperation = 'source-over'
  grain(ctx, W, H, 9)
}
