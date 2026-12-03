// The year as a sound: 52 weeks drawn as an audio waveform, glowing like a scope trace.
function paint(ctx, W, H, S) {
  const bars = S.chart.bars, max = Math.max(...bars.map(b => b.value))
  const x0 = 96, x1 = 1504, axis = 700, amp = 92, n = bars.length, step = (x1 - x0) / n
  const grad = ctx.createLinearGradient(x0, 0, x1, 0)
  grad.addColorStop(0, PAL.cyan); grad.addColorStop(0.5, PAL.cobalt); grad.addColorStop(1, PAL.pink)
  ctx.globalCompositeOperation = 'lighter'
  // glow pass then core pass
  for (const [wMul, al, blur] of [[1, 0.35, 14], [1, 1, 0]]) {
    ctx.filter = blur ? `blur(${blur}px)` : 'none'
    bars.forEach((b, i) => {
      const h = Math.max(3, amp * b.value / max), x = x0 + i * step + step / 2, w = step * 0.46 * wMul
      ctx.fillStyle = b.peak ? PAL.yellow : grad; ctx.globalAlpha = al
      ctx.beginPath(); ctx.roundRect(x - w / 2, axis - h, w, h * 2, w / 2); ctx.fill()
    })
  }
  ctx.filter = 'none'; ctx.globalAlpha = 1
  // the playhead, parked on the loudest week
  const pi = bars.findIndex(b => b.peak), px = x0 + pi * step + step / 2
  ctx.strokeStyle = rgba(PAL.yellow, 0.9); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, axis - amp - 40); ctx.lineTo(px, axis + amp + 14); ctx.stroke()
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = PAL.yellow; ctx.beginPath(); ctx.arc(px, axis - amp - 40, 5, 0, 6.283); ctx.fill()
  ctx.font = '700 15px Archivo'; ctx.textAlign = 'left'; ctx.fillText(bars[pi].label, px + 12, axis - amp - 35)
  // month ticks under the trace
  ctx.fillStyle = rgba(PAL.light, 0.75); ctx.font = '600 13px Archivo'; ctx.textAlign = 'center'
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  months.forEach((m, i) => ctx.fillText(m, x0 + (i + 0.5) * (x1 - x0) / 12, axis + amp + 28))
  // faint scope grid in the top right, the instrument's face
  ctx.strokeStyle = rgba(PAL.cyan, 0.10); ctx.lineWidth = 1
  for (let x = x0; x <= x1; x += step * 4) { ctx.beginPath(); ctx.moveTo(x, axis - amp - 10); ctx.lineTo(x, axis + amp + 10); ctx.stroke() }
  ctx.beginPath(); ctx.moveTo(x0, axis); ctx.lineTo(x1, axis); ctx.strokeStyle = rgba(PAL.cyan, 0.25); ctx.stroke()
  grain(ctx, W, H, 6)
}
