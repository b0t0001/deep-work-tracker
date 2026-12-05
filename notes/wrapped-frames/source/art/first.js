// Fireworks over water, as photographed: peony and chrysanthemum shells with drooping
// streaks, a willow in gold, lit smoke, and the whole of it broken up in the water.
function paint(ctx, W, H) {
  const r = rng(21), N = makeNoise(4), horizon = 700
  // lit smoke: soft coloured haze under the bursts
  const smoke = (x, y, rad, c, a) => { const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, rgba(c, a)); g.addColorStop(1, rgba(c, 0)); ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2) }
  const shells = [
    { x: 1340, y: 250, R: 225, c: PAL.pink, c2: PAL.light, n: 150, kind: 'peony' },
    { x: 1470, y: 500, R: 150, c: PAL.cyan, c2: PAL.cyan, n: 110, kind: 'chrys' },
    { x: 1135, y: 120, R: 120, c: PAL.yellow, c2: PAL.orange, n: 90, kind: 'willow' },
    { x: 1490, y: 130, R: 120, c: PAL.orange, c2: PAL.yellow, n: 80, kind: 'peony' },
    { x: 1180, y: 590, R: 100, c: PAL.cobalt, c2: PAL.cyan, n: 70, kind: 'chrys' },
  ]
  ctx.globalCompositeOperation = 'lighter'
  for (const s of shells) { smoke(s.x, s.y + s.R * 0.5, s.R * 1.6, s.c, 0.10); smoke(s.x, s.y, s.R * 0.9, s.c, 0.12) }
  // smoke texture: noise wisps tinted by the nearest shell
  const img = ctx.getImageData(0, 0, W, horizon), d = img.data
  for (let y = 0; y < horizon; y += 1) for (let x = 1000; x < W; x += 1) {
    const v = N.fbm(x / 260, y / 180); if (v < 0.52) continue
    let best = null, bd = 1e9; for (const s of shells) { const dd = Math.hypot(x - s.x, y - s.y - s.R * 0.3) / s.R; if (dd < bd) { bd = dd; best = s } }
    const k = (v - 0.52) * 2.2 * Math.max(0, 1 - bd / 2.2) * Math.min(1, (x - 1000) / 160)
    const [cr, cg, cb] = rgb(best.c); const i = (y * W + x) * 4
    d[i] += cr * k * 0.35; d[i + 1] += cg * k * 0.35; d[i + 2] += cb * k * 0.35
  }
  ctx.putImageData(img, 0, 0)
  // stars of each shell: ballistic streaks with gravity droop, brighter at the head
  for (const s of shells) {
    for (let i = 0; i < s.n; i++) {
      const a = r() * Math.PI * 2, sp = s.R * (0.75 + r() * 0.3) * (s.kind === 'peony' ? 1 : 0.95)
      const steps = 26, droop = s.kind === 'willow' ? 2.4 : 0.55, pts = []
      for (let t = 0; t <= steps; t++) { const u = t / steps; const ease = 1 - Math.pow(1 - u, 2.2); pts.push([s.x + Math.cos(a) * sp * ease, s.y + Math.sin(a) * sp * ease + droop * s.R * 0.25 * u * u]) }
      const start = s.kind === 'chrys' ? 0.15 : 0.45
      for (let t = Math.floor(steps * start); t < steps; t++) {
        const u = t / steps, col = u > 0.8 ? s.c2 : s.c
        ctx.strokeStyle = rgba(col, 0.08 + u * 0.55); ctx.lineWidth = 0.8 + u * 1.6
        ctx.beginPath(); ctx.moveTo(pts[t][0], pts[t][1]); ctx.lineTo(pts[t + 1][0], pts[t + 1][1]); ctx.stroke()
      }
      const [hx, hy] = pts[steps]; smoke(hx, hy, 9, s.c2, 0.55); ctx.fillStyle = rgba(PAL.light, 0.9); ctx.fillRect(hx - 1, hy - 1, 2, 2)
      if (s.kind === 'willow') for (let k = 0; k < 4; k++) { ctx.fillStyle = rgba(PAL.yellow, 0.5); ctx.fillRect(hx + (r() - 0.5) * 10, hy + r() * 40, 1.5, 1.5) }
    }
    smoke(s.x, s.y, s.R * 0.22, PAL.light, 0.25)
  }
  // a rising trail for the next shell
  ctx.strokeStyle = rgba(PAL.yellow, 0.6); ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(1330, horizon); ctx.bezierCurveTo(1328, 640, 1335, 600, 1338, 560); ctx.stroke()
  ctx.globalCompositeOperation = 'source-over'
  // water: the sky above, flipped, squashed and broken into ripples
  const sky = ctx.getImageData(0, 0, W, horizon)
  const wat = ctx.getImageData(0, horizon, W, H - horizon), wd = wat.data, sd = sky.data
  for (let y = 0; y < H - horizon; y++) {
    const depth = y / (H - horizon), src0 = horizon - 1 - Math.floor(y * 3.2)
    for (let x = 0; x < W; x++) {
      const wob = Math.sin(y * 0.9 + N.n(x / 40, y / 3) * 8) * (3 + depth * 26)
      const sy = Math.max(0, Math.min(horizon - 1, src0)), sx = Math.max(0, Math.min(W - 1, Math.round(x + wob)))
      const on = N.n(x / 9, y / 1.6) > 0.45 ? 1 : 0.25
      const i = (y * W + x) * 4, j = (sy * W + sx) * 4, k = 0.62 * on * (1 - depth * 0.5)
      wd[i] = Math.min(255, wd[i] + (sd[j] - wd[i]) * k); wd[i + 1] = Math.min(255, wd[i + 1] + (sd[j + 1] - wd[i + 1]) * k); wd[i + 2] = Math.min(255, wd[i + 2] + (sd[j + 2] - wd[i + 2]) * k)
    }
  }
  ctx.putImageData(wat, 0, horizon)
  // the far shore, a thin dark line with a few lights
  ctx.fillStyle = PAL.night; ctx.fillRect(0, horizon - 3, W, 5)
  for (let i = 0; i < 60; i++) { ctx.fillStyle = rgba([PAL.yellow, PAL.orange, PAL.light][i % 3], 0.8); ctx.fillRect(r() * W, horizon - 2 - r() * 3, 2, 2) }
  grain(ctx, W, H, 7)
}
