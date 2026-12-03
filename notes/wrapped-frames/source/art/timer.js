// Sand art in a bottle (Andrew Clemens): every timer length a poured layer, as thick as its runs.
function paint(ctx, W, H, S) {
  const N = makeNoise(13), bars = S.chart.bars, total = bars.reduce((a, b) => a + b.value, 0)
  const cx = 1300, bw = 300, top = 245, bot = 810, neckW = 104
  const cols = [PAL.cyan, PAL.cobalt, PAL.yellow, mix(PAL.cyan, PAL.paper, 0.4), PAL.pink, PAL.orange, mix(PAL.cobalt, PAL.cyan, 0.5), mix(PAL.yellow, PAL.orange, 0.5)]
  const body = () => { ctx.beginPath(); ctx.moveTo(cx - neckW / 2, 120); ctx.lineTo(cx - neckW / 2, 175); ctx.bezierCurveTo(cx - neckW / 2, 215, cx - bw / 2, 205, cx - bw / 2, top); ctx.lineTo(cx - bw / 2, bot - 24); ctx.quadraticCurveTo(cx - bw / 2, bot, cx - bw / 2 + 24, bot); ctx.lineTo(cx + bw / 2 - 24, bot); ctx.quadraticCurveTo(cx + bw / 2, bot, cx + bw / 2, bot - 24); ctx.lineTo(cx + bw / 2, top); ctx.bezierCurveTo(cx + bw / 2, 205, cx + neckW / 2, 215, cx + neckW / 2, 175); ctx.lineTo(cx + neckW / 2, 120); ctx.closePath() }
  // layers, poured from the bottom, shortest timer first
  const fillTop = 190, span = bot - fillTop, img = ctx.getImageData(0, 0, W, H), d = img.data
  const bounds = []; let acc = 0
  for (const b of bars) { acc += b.value; bounds.push(bot - span * acc / total) }
  for (let y = fillTop; y < bot; y++) for (let x = cx - bw / 2; x < cx + bw / 2; x++) {
    let k = 0; for (; k < bars.length; k++) { const wav = Math.sin(x / 26 + k * 1.7) * 7 + N.fbm(x / 22, k * 5) * 14 - 7; if (y > bounds[k] + wav) break }
    k = Math.min(k, bars.length - 1); const c = rgb(cols[k]), g = 0.86 + N.n(x * 0.9, y * 0.9) * 0.22
    const i = (y * W + x) * 4; d[i] = Math.min(255, c[0] * g); d[i + 1] = Math.min(255, c[1] * g); d[i + 2] = Math.min(255, c[2] * g)
  }
  // keep only what is inside the glass
  const sand = document.createElement('canvas'); sand.width = W; sand.height = H; sand.getContext('2d').putImageData(img, 0, 0)
  ctx.fillStyle = PAL.paper; ctx.fillRect(0, 0, W, H)
  ctx.save(); body(); ctx.clip(); ctx.drawImage(sand, 0, 0); ctx.restore()
  // glass: outline, a highlight down the left, a softer one right
  body(); ctx.strokeStyle = PAL.ink; ctx.lineWidth = 2.5; ctx.stroke()
  ctx.fillStyle = rgba(PAL.light, 0.55); ctx.fillRect(cx - bw / 2 + 16, top + 20, 9, bot - top - 60)
  ctx.fillStyle = rgba(PAL.light, 0.3); ctx.fillRect(cx + bw / 2 - 30, top + 40, 5, bot - top - 120)
  // stopper, cork-coloured from the palette
  ctx.fillStyle = mix(PAL.orange, PAL.ink, 0.35); ctx.beginPath(); ctx.roundRect(cx - neckW / 2 - 6, 88, neckW + 12, 40, 6); ctx.fill()
  // labels, left of the glass, each at its layer's middle
  ctx.font = '700 17px Archivo'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
  let prev = bot
  bars.forEach((b, k) => { const mid = (prev + bounds[k]) / 2; prev = bounds[k]
    ctx.fillStyle = PAL.ink; ctx.font = (b.peak ? '800 19px' : '600 15px') + ' Archivo'; ctx.fillText(`${b.label} min`, cx - bw / 2 - 22, mid)
    ctx.strokeStyle = rgba(PAL.ink, 0.35); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx - bw / 2 - 16, mid); ctx.lineTo(cx - bw / 2 - 4, mid); ctx.stroke() })
  grain(ctx, W, H, 10)
}
