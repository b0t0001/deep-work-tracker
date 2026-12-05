// Swiss poster (Muller-Brockmann): a strict grid, twelve columns, one that towers.
function paint(ctx, W, H, S) {
  const bars = S.chart.bars, max = Math.max(...bars.map(b => b.value))
  const x0 = 930, x1 = 1540, base = 800, top = 80, cw = (x1 - x0) / 12
  // a yellow sun behind January, cut by the grid
  ctx.fillStyle = PAL.yellow; ctx.beginPath(); ctx.arc(x0 + cw * 0.5, 230, 150, 0, 6.283); ctx.fill()
  // thin ink rules: the grid
  ctx.strokeStyle = rgba(PAL.ink, 0.25); ctx.lineWidth = 1
  for (let i = 0; i <= 12; i++) { ctx.beginPath(); ctx.moveTo(x0 + i * cw, top); ctx.lineTo(x0 + i * cw, base); ctx.stroke() }
  ctx.beginPath(); ctx.moveTo(x0 - 20, base + 0.5); ctx.lineTo(x1, base + 0.5); ctx.strokeStyle = PAL.ink; ctx.lineWidth = 2; ctx.stroke()
  bars.forEach((b, i) => {
    const h = (base - top) * b.value / max, x = x0 + i * cw + 4
    ctx.fillStyle = b.peak ? PAL.pink : PAL.cobalt
    ctx.fillRect(x, base - h, cw - 8, h)
    ctx.fillStyle = PAL.ink; ctx.font = '700 15px Archivo'; ctx.textAlign = 'center'; ctx.fillText(b.label[0], x0 + i * cw + cw / 2, base + 26)
  })
  ctx.save(); ctx.translate(x0 + cw / 2, base - (base - top) - 18); ctx.fillStyle = PAL.ink; ctx.font = '800 18px Archivo'; ctx.textAlign = 'center'; ctx.fillText('162 h', 0, 0); ctx.restore()
  grain(ctx, W, H, 10)
}
