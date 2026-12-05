// Moonrise over water: a low, warm moon, its glade broken into ripples, late in the night.
function paint(ctx, W, H) {
  const r = rng(61), N = makeNoise(8), horizon = 700, mx = 1250, my = 712, mr = 118
  // sky: night overhead into cobalt at the horizon
  let g = ctx.createLinearGradient(0, 0, 0, horizon); g.addColorStop(0, PAL.night); g.addColorStop(0.55, mix(PAL.night, PAL.cobalt, 0.28)); g.addColorStop(1, mix(PAL.night, PAL.cobalt, 0.62))
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, horizon)
  // moon halo
  ctx.globalCompositeOperation = 'lighter'
  g = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 5); g.addColorStop(0, rgba(PAL.orange, 0.35)); g.addColorStop(0.3, rgba(PAL.pink, 0.10)); g.addColorStop(1, rgba(PAL.pink, 0))
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, horizon)
  ctx.globalCompositeOperation = 'source-over'
  // thin cloud bands lit from below
  for (let i = 0; i < 5; i++) { const y = 500 + i * 30 + r() * 14; for (let x = 900; x < W; x += 3) { const v = N.fbm(x / 140, i * 3.1); if (v > 0.55) { ctx.fillStyle = rgba(mix(PAL.pink, PAL.orange, i / 5), (v - 0.55) * 1.3 * Math.min(1, (x - 900) / 200)); ctx.fillRect(x, y + Math.sin(x / 90) * 4, 3, 2 + (v - 0.55) * 18) } } }
  // the moon: warm near the horizon, maria as soft noise
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, horizon); ctx.clip(); ctx.beginPath(); ctx.arc(mx, my, mr, 0, 6.283); ctx.clip()
  g = ctx.createLinearGradient(0, my - mr, 0, my + mr); g.addColorStop(0, mix(PAL.yellow, PAL.light, 0.7)); g.addColorStop(0.6, PAL.yellow); g.addColorStop(1, mix(PAL.orange, PAL.pink, 0.25))
  ctx.fillStyle = g; ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2)
  for (let y = my - mr; y < my + mr; y += 2) for (let x = mx - mr; x < mx + mr; x += 2) { const v = N.fbm(x / 34, y / 34); if (v > 0.5) { ctx.fillStyle = rgba(PAL.orange, (v - 0.5) * 1.6); ctx.fillRect(x, y, 2, 2) } }
  ctx.restore()
  // a cloud bar across its lower edge, as a rising moon so often has
  // water
  g = ctx.createLinearGradient(0, horizon, 0, H); g.addColorStop(0, mix(PAL.night, PAL.cobalt, 0.35)); g.addColorStop(1, PAL.night)
  ctx.fillStyle = g; ctx.fillRect(0, horizon, W, H - horizon)
  // the glade: broken horizontal flecks, narrow at the horizon, widening toward us
  ctx.globalCompositeOperation = 'lighter'
  for (let y = horizon + 2; y < H; y += 2) {
    const t = (y - horizon) / (H - horizon), half = 30 + t * 260
    for (let k = 0; k < 6 + t * 26; k++) {
      const x = mx + (r() - 0.5) * 2 * half * Math.pow(r(), 0.6), w = 4 + r() * (10 + t * 60), on = N.n(x / 20, y / 3)
      if (on < 0.45) continue
      const c = r() < 0.7 ? PAL.yellow : (r() < 0.5 ? PAL.orange : PAL.pink)
      ctx.fillStyle = rgba(c, (0.25 + on * 0.6) * (1 - t * 0.45)); ctx.fillRect(x - w / 2, y, w, 1.5 + t * 2)
    }
  }
  // stars, sparse, above
  for (let i = 0; i < 160; i++) { const x = r() * W, y = r() * 330, b = Math.pow(r(), 4); if (x < 1420 && y > 290 && y < 570) continue; ctx.fillStyle = rgba([PAL.light, PAL.cyan, PAL.yellow][i % 3], 0.2 + b * 0.8); ctx.fillRect(x, y, 1 + b * 1.5, 1 + b * 1.5) }
  ctx.globalCompositeOperation = 'source-over'
  // horizon: a far headland, left, low
  ctx.fillStyle = PAL.night; ctx.beginPath(); ctx.moveTo(0, horizon); for (let x = 0; x <= 760; x += 8) ctx.lineTo(x, horizon - 30 * N.fbm(x / 160, 2) * Math.max(0, 1 - x / 760) - 4); ctx.lineTo(760, horizon); ctx.fill()
  grain(ctx, W, H, 6)
}
