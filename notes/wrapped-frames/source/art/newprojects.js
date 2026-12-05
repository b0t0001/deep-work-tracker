// Sky lanterns rising (Pingxi): ten paper lanterns, one per new project, sized by its hours.
function paint(ctx, W, H, S) {
  const r = rng(41), rows = S.chart.rows
  const hr = rows.map(x => parseFloat(x.value))
  // warm haze rising from below, as a lantern release lights its own smoke
  let g = ctx.createLinearGradient(0, H, 0, 0); g.addColorStop(0, rgba(PAL.orange, 0.22)); g.addColorStop(0.45, rgba(PAL.pink, 0.06)); g.addColorStop(1, rgba(PAL.cobalt, 0.10))
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  // ten slots, placed by hand: the biggest high and near, the rest drifting up and away
  const slots = [[1240, 330, 1], [1480, 210, 0.62], [1010, 150, 0.55], [1430, 560, 0.5], [1150, 640, 0.46], [1340, 90, 0.4], [960, 520, 0.36], [1560, 420, 0.33], [1090, 400, 0.3], [1250, 740, 0.28]]
  const all = rows.slice(0, 8).map((x, i) => ({ label: x.label, h: hr[i] }))
  while (all.length < 10) all.push({ label: '', h: 4 })   // 10 new projects; the grid shows 8 by name
  const tints = [PAL.orange, PAL.yellow, PAL.pink, PAL.orange, PAL.yellow, PAL.pink, PAL.orange, PAL.yellow, PAL.orange, PAL.pink]
  all.forEach((p, i) => {
    const [x, y, k] = slots[i], s = 34 + 120 * Math.sqrt(p.h / hr[0]) * k / Math.max(k, 0.5), t = tints[i]
    const w = s, h = s * 1.25, tilt = (r() - 0.5) * 0.12
    ctx.save(); ctx.translate(x, y); ctx.rotate(tilt)
    // halo
    ctx.globalCompositeOperation = 'lighter'
    let hg = ctx.createRadialGradient(0, h * 0.3, 0, 0, h * 0.3, s * 1.6); hg.addColorStop(0, rgba(t, 0.45)); hg.addColorStop(0.4, rgba(t, 0.14)); hg.addColorStop(1, rgba(t, 0)); ctx.fillStyle = hg; ctx.fillRect(-s * 2, -s * 2, s * 4, s * 4)
    ctx.globalCompositeOperation = 'source-over'
    // the paper body: wider at the top, glowing hottest at the open bottom
    ctx.beginPath(); ctx.moveTo(-w * 0.5, -h * 0.5); ctx.quadraticCurveTo(0, -h * 0.62, w * 0.5, -h * 0.5); ctx.lineTo(w * 0.36, h * 0.5); ctx.quadraticCurveTo(0, h * 0.56, -w * 0.36, h * 0.5); ctx.closePath()
    let bg = ctx.createLinearGradient(0, -h * 0.5, 0, h * 0.5); bg.addColorStop(0, mix(t, PAL.night, 0.35)); bg.addColorStop(0.55, t); bg.addColorStop(1, mix(t, PAL.light, 0.75))
    ctx.fillStyle = bg; ctx.fill()
    // paper seams
    ctx.strokeStyle = rgba(mix(t, PAL.night, 0.5), 0.35); ctx.lineWidth = Math.max(1, s / 60)
    for (const f of [-0.18, 0.18]) { ctx.beginPath(); ctx.moveTo(w * f * 1.3, -h * 0.53); ctx.lineTo(w * f, h * 0.52); ctx.stroke() }
    // flame
    let fg = ctx.createRadialGradient(0, h * 0.45, 0, 0, h * 0.45, s * 0.22); fg.addColorStop(0, rgba(PAL.light, 1)); fg.addColorStop(0.4, rgba(PAL.yellow, 0.9)); fg.addColorStop(1, rgba(PAL.yellow, 0))
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = fg; ctx.fillRect(-s, 0, s * 2, h)
    ctx.restore(); ctx.globalCompositeOperation = 'source-over'
    if (p.label && s > 60) { ctx.font = '600 15px Archivo'; ctx.fillStyle = rgba(PAL.light, 0.85); ctx.textAlign = 'center'; ctx.fillText(p.label, x, y + h * 0.5 + 34) }
  })
  // far lanterns: specks of the same light
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 70; i++) { const x = 900 + r() * 700, y = r() * 520, c = [PAL.orange, PAL.yellow, PAL.pink][i % 3], s = 1 + r() * 3
    let hg = ctx.createRadialGradient(x, y, 0, x, y, s * 4); hg.addColorStop(0, rgba(c, 0.9)); hg.addColorStop(1, rgba(c, 0)); ctx.fillStyle = hg; ctx.fillRect(x - s * 4, y - s * 4, s * 8, s * 8) }
  ctx.globalCompositeOperation = 'source-over'; grain(ctx, W, H, 7)
}
