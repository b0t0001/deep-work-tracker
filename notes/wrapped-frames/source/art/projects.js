// Risograph, two drums: pink and cobalt overprinting to violet, halftone, off-register.
function paint(ctx, W, H, S) {
  const r = rng(31), rows = S.rows
  const X1 = 1540, maxL = 560, top = 175, bh = 96, gap = 24
  const tone = (path, col, dens, ang) => {
    ctx.save(); path(); ctx.clip(); ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = col; const step = 6.4, ca = Math.cos(ang), sa = Math.sin(ang)
    for (let u = -1300; u < 1300; u += step) for (let v = -1300; v < 1300; v += step) {
      const x = 1150 + u * ca - v * sa, y = 450 + u * sa + v * ca
      if (x < 800 || x > W || y < 40 || y > 880) continue
      const rad = step * 0.52 * Math.sqrt(dens) * (0.9 + r() * 0.2); ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.283); ctx.fill()
    }
    ctx.restore()
  }
  const rr = (x, y, w, h, q) => () => { ctx.beginPath(); ctx.roundRect(x, y, w, h, q) }
  // the yellow drum: a sun the first bar crosses
  tone(() => { ctx.beginPath(); ctx.arc(1200, 205, 132, 0, 6.283) }, PAL.yellow, 1, 0.7)
  rows.forEach((row, i) => {
    const L = Math.max(150, row.share * maxL), y = top + i * (bh + gap)
    tone(rr(X1 - L + 16, y + 12, L, bh, bh / 2), PAL.cobalt, 0.42, 1.31)       // misregistered cobalt pass
    tone(rr(X1 - L, y, L, bh, bh / 2), PAL.pink, i === 0 ? 1.1 : 0.72, 0.26)  // pink pass
  })
  ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = PAL.ink; ctx.textBaseline = 'middle'
  rows.forEach((row, i) => {
    const L = Math.max(150, row.share * maxL), y = top + i * (bh + gap) + bh / 2
    ctx.textAlign = 'right'; ctx.font = '800 24px Archivo'; ctx.fillText(row.value, X1 - L - 24, y + 14)
    ctx.font = '600 20px Archivo'; ctx.fillText(row.label, X1 - L - 24, y - 14)
  })
  ctx.globalCompositeOperation = 'source-over'
  grain(ctx, W, H, 14)
}
