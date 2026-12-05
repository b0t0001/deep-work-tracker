// Digital rain, as in The Matrix, but the streams are words: what was written, falling.
function paint(ctx, W, H) {
  const r = rng(71)
  const words = 'essay draft ending chapter paragraph sentence revise outline thesis argument scene dialogue letter statement verse rewrite margin footnote prose word'.split(' ')
  const cw = 30, ch = 30
  ctx.font = '700 25px Archivo'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  for (let x = 1588; x > 760; x -= cw) {
    const density = Math.min(1, (x - 760) / 520)
    if (r() > 0.4 + density * 0.6) continue
    const streams = 2 + (r() < 0.6 ? 1 : 0)
    for (let s = 0; s < streams; s++) {
      const len = 10 + Math.floor(r() * 26), head = Math.floor(r() * (H / ch + len)), hue = r() < 0.72 ? PAL.cyan : (r() < 0.55 ? PAL.pink : PAL.yellow)
      let text = ''; while (text.length < len) text += words[Math.floor(r() * words.length)] + ' '
      for (let k = 0; k < len; k++) {
        const row = head - k, y = row * ch + 20; if (y < 30 || y > H - 80 || (x > 1500 && y < 80)) continue
        const c = text[len - 1 - k]; if (c === ' ') continue
        const fade = (k < len * 0.55 ? 1 : Math.max(0, 1 - (k - len * 0.55) / (len * 0.45))) * (0.55 + density * 0.45)
        if (k === 0) { ctx.shadowColor = hue; ctx.shadowBlur = 22; ctx.fillStyle = PAL.light; ctx.globalAlpha = Math.min(1, fade * 1.2) }
        else { ctx.shadowBlur = k < 5 ? 10 : 3; ctx.shadowColor = hue; ctx.fillStyle = k < 4 ? mix(hue, PAL.light, 0.45) : (k > len * 0.6 && hue === PAL.cyan ? PAL.cobalt : hue); ctx.globalAlpha = fade }
        ctx.fillText(c, x, y)
      }
    }
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0
  grain(ctx, W, H, 6)
}
