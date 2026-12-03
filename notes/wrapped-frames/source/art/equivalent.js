// Neon: 127 workdays counted the way they count in tallies, one 正 per five, bent in glass.
function paint(ctx, W, H) {
  const r = rng(17), cell = 104, x0 = 905, y0 = 120, s = 34
  const rows = [PAL.pink, PAL.cyan, PAL.orange, PAL.yellow, PAL.pink]
  const strokes = [[[-1, -1], [1, -1]], [[0, -1], [0, 1]], [[0, 0], [0.75, 0]], [[-0.6, 0.05], [-0.6, 1]], [[-1, 1], [1, 1]]]
  const tube = (pts, c, n) => {
    for (const [lw, al, blur, col] of [[14, 0.25, 22, c], [7, 0.8, 10, c], [2.4, 1, 0, mix(c, PAL.light, 0.75)]]) {
      ctx.lineWidth = lw; ctx.strokeStyle = rgba(col, al); ctx.shadowColor = c; ctx.shadowBlur = blur; ctx.lineCap = 'round'
      for (let k = 0; k < n; k++) { const [[a, b], [c2, d2]] = strokes[k]; ctx.beginPath(); ctx.moveTo(pts[0] + a * s, pts[1] + b * s); ctx.lineTo(pts[0] + c2 * s, pts[1] + d2 * s); ctx.stroke() }
    }
  }
  ctx.globalCompositeOperation = 'lighter'
  let slot = 0
  for (let row = 0; row < 5; row++) for (let col = 0; col < 6; col++, slot++) {
    const n = slot < 25 ? 5 : slot === 25 ? 2 : 0
    const cx = x0 + col * cell + cell / 2, cy = y0 + row * (cell + 28) + cell / 2
    if (n) tube([cx + (r() - 0.5) * 3, cy], rows[row], n)
    else { ctx.shadowBlur = 0; ctx.strokeStyle = rgba(PAL.light, 0.10); ctx.lineWidth = 2; ctx.setLineDash([3, 6]); for (let k = 0; k < 5; k++) { const [[a, b], [c2, d2]] = strokes[k]; ctx.beginPath(); ctx.moveTo(cx + a * s, cy + b * s); ctx.lineTo(cx + c2 * s, cy + d2 * s); ctx.stroke() } ctx.setLineDash([]) }
  }
  // the light the tubes throw on the wall behind them
  ctx.shadowBlur = 0
  const g = ctx.createRadialGradient(1220, 420, 80, 1220, 420, 640); g.addColorStop(0, rgba(PAL.pink, 0.10)); g.addColorStop(1, rgba(PAL.pink, 0)); ctx.fillStyle = g; ctx.fillRect(700, 0, 900, 900)
  ctx.globalCompositeOperation = 'source-over'
  grain(ctx, W, H, 6)
}
