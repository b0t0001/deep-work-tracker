// Aurora over a ridge, photographed: rayed curtains, cyan at the hem and pink at the top,
// stars through it, and a still lake taking the colour back.
function paint(ctx, W, H) {
  const N = makeNoise(23), r = rng(24), horizon = 760
  for (let i = 0; i < 380; i++) { const b = Math.pow(r(), 5); const sx = r() * W, sy = r() * horizon; if (sx < 760 && sy > 290 && sy < 570) continue; ctx.fillStyle = rgba(PAL.light, 0.25 + b * 0.75); ctx.fillRect(sx, sy, 1 + b * 1.6, 1 + b * 1.6) }
  ctx.globalCompositeOperation = 'lighter'
  const curtain = (base, amp, phase, hgt, gain, c1, c2) => {
    for (let x = 0; x < W; x += 2) {
      const hem = base(x) + Math.sin(x / 210 + phase) * amp + N.fbm(x / 120, phase) * 40
      const ray = Math.pow(N.n(x / 7 + phase * 10, phase), 2.2) * 0.8 + N.fbm(x / 90, phase + 3) * 0.6
      const h = hgt * (0.55 + N.fbm(x / 160, phase + 7) * 0.9), a = gain * ray
      if (a < 0.02) continue
      const g = ctx.createLinearGradient(0, hem, 0, hem - h)
      g.addColorStop(0, rgba(c1, 0)); g.addColorStop(0.04, rgba(mix(c1, PAL.light, 0.4), a)); g.addColorStop(0.3, rgba(c1, a * 0.75)); g.addColorStop(0.65, rgba(c2, a * 0.45)); g.addColorStop(1, rgba(c2, 0))
      ctx.fillStyle = g; ctx.fillRect(x, hem - h, 2, h + 4)
    }
  }
  curtain(x => 190 + Math.max(0, x - 760) * 0.42, 26, 1, 240, 0.55, PAL.cyan, PAL.pink)
  curtain(x => 130 + Math.max(0, x - 820) * 0.33, 22, 4, 180, 0.35, PAL.cyan, PAL.cobalt)
  curtain(x => 215 + Math.max(0, x - 860) * 0.45, 30, 8, 260, 0.30, mix(PAL.cyan, PAL.cobalt, 0.3), PAL.pink)
  ctx.globalCompositeOperation = 'source-over'
  // the lake mirrors the sky, slightly darker and broken by a breath of wind
  const sky = ctx.getImageData(0, 0, W, horizon).data, wat = ctx.getImageData(0, horizon, W, H - horizon), wd = wat.data
  for (let y = 0; y < H - horizon; y++) for (let x = 0; x < W; x++) {
    const sy = horizon - 1 - Math.floor(y * 2.4), sx = Math.max(0, Math.min(W - 1, Math.round(x + Math.sin(y * 0.8 + x * 0.01) * 3)))
    if (sy < 0) continue; const i = (y * W + x) * 4, j = (sy * W + sx) * 4
    for (let k = 0; k < 3; k++) wd[i + k] = wd[i + k] + (sky[j + k] - wd[i + k]) * 0.55
  }
  ctx.putImageData(wat, 0, horizon)
  // ridge, black against the light
  ctx.fillStyle = PAL.night; ctx.beginPath(); ctx.moveTo(0, horizon + 2)
  for (let x = 0; x <= W; x += 6) ctx.lineTo(x, horizon - 20 - N.fbm(x / 240, 2) * 120 * (0.3 + Math.max(0, (x - 700) / 900)))
  ctx.lineTo(W, horizon + 2); ctx.fill()
  grain(ctx, W, H, 6)
}
