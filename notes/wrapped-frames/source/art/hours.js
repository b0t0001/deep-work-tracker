// Star trails: a long exposure round the pole, one arc per star, in the five hues.
function paint(ctx, W, H) {
  const r = rng(11), cx = 1390, cy = 450
  // faint sky glow round the pole, cobalt into night
  let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 760)
  g.addColorStop(0, rgba(PAL.cobalt, 0.42)); g.addColorStop(0.5, rgba(PAL.cobalt, 0.16)); g.addColorStop(1, rgba(PAL.cobalt, 0))
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'
  const cols = [PAL.cyan, PAL.light, PAL.yellow, PAL.orange, PAL.pink, PAL.cyan, PAL.light, PAL.cobalt]
  for (let i = 0; i < 2600; i++) {
    const rad = 6 + Math.pow(r(), 0.85) * 640
    if (rad > 520 && r() < 0.55) continue
    const a0 = r() * Math.PI * 2, span = 0.55 + r() * 0.35
    // keep the Close and Next controls clear: no trail passes within reach of either
    let hit = false; for (let t = 0; t <= 24 && !hit; t++) { const a = a0 + span * t / 24, x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad; if ((x > 1490 && y < 80) || (x > 1440 && y > 815)) hit = true }
    if (hit) continue
    const c = cols[Math.floor(r() * cols.length)], bright = Math.pow(r(), 3)
    const w = 0.5 + bright * 1.9, al = 0.12 + bright * 0.8
    // fade out at the rim so the arcs never reach the type
    const edge = Math.max(0, Math.min(1, (600 - rad) / 130))
    ctx.strokeStyle = rgba(c, al * edge); ctx.lineWidth = w
    ctx.beginPath(); ctx.arc(cx, cy, rad, a0, a0 + span); ctx.stroke()
    if (bright > 0.5) { ctx.strokeStyle = rgba(c, 0.12 * edge); ctx.lineWidth = w * 5; ctx.beginPath(); ctx.arc(cx, cy, rad, a0, a0 + span); ctx.stroke() }
  }
  // Polaris: almost still, a short bright arc
  ctx.strokeStyle = rgba(PAL.light, 0.95); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 4.5); ctx.stroke()
  ctx.globalCompositeOperation = 'source-over'
  grain(ctx, W, H, 6)
}
