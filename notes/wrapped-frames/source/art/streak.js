// Seal stamps: the autumn as a calendar of ink dots, the 34-day run pressed in vermilion seals.
function paint(ctx, W, H, S) {
  const r = rng(51), N = makeNoise(5), days = new Map(S.chart.days), [ra, rb] = S.chart.run
  const start = new Date('2026-08-31T00:00:00'), end = new Date('2026-12-31T00:00:00')
  const cell = 48, x0 = 1540 - 18 * cell, y0 = 290
  ctx.font = '700 13px Archivo'; ctx.textAlign = 'right'
  for (let d = new Date(start), i = 0; d <= end; d.setDate(d.getDate() + 1), i++) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, row = (d.getDay() + 6) % 7, col = Math.floor(i / 7)
    const x = x0 + col * cell + cell / 2, y = y0 + row * cell + cell / 2
    if (d.getDate() <= 7 && row === 0) { ctx.fillStyle = PAL.ink; ctx.textAlign = 'left'; ctx.fillText(d.toLocaleString('en', { month: 'short' }), x - cell / 2 + 4, y0 - 14) }
    const inRun = key >= ra && key <= rb, h = days.get(key) || 0
    if (inRun) {
      // a seal: square, slightly rotated, ink pooled unevenly, the carving left white
      ctx.save(); ctx.translate(x + (r() - 0.5) * 3, y + (r() - 0.5) * 3); ctx.rotate((r() - 0.5) * 0.12)
      const c = r() < 0.5 ? PAL.pink : mix(PAL.pink, PAL.orange, 0.45), s = cell * 0.4
      ctx.fillStyle = c; ctx.fillRect(-s, -s, s * 2, s * 2)
      ctx.fillStyle = PAL.paper
      for (let k = 0; k < 140; k++) { const u = (r() - 0.5) * 2 * s, v = (r() - 0.5) * 2 * s; if (N.n(u / 3 + x, v / 3 + y) > 0.72) ctx.fillRect(u, v, 1.6, 1.6) }
      ctx.lineWidth = 2.2; ctx.strokeStyle = PAL.paper; ctx.strokeRect(-s + 4, -s + 4, s * 2 - 8, s * 2 - 8)
      ctx.beginPath(); ctx.moveTo(-s + 9, -2); ctx.lineTo(s - 9, -2); ctx.moveTo(0, -s + 9); ctx.lineTo(0, s - 9); ctx.stroke()
      ctx.restore()
    } else {
      const rad = h > 0 ? 3 + Math.min(1, h / 6) * 9 : 2.2
      ctx.fillStyle = h > 0 ? rgba(PAL.ink, 0.85) : rgba(PAL.ink, 0.22)
      ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.283); ctx.fill()
    }
  }
  grain(ctx, W, H, 12)
}
