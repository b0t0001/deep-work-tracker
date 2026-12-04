// Four black holes, one per year. Mass = hours worked; the Schwarzschild radius is
// linear in mass, so the horizons are honestly sized (2023 is 0.214 of 2025, and so on).
//
// The lensing is a real Schwarzschild null-geodesic solve, not a painted swirl:
//   u'' = -u + 3u^2  (M = 1, u = 1/r)   integrated once per impact parameter b,
// giving r(psi; b) for the swept angle psi measured from the camera. A disk particle at
// (r, phi) fixes psi = acos(u.o) and we invert the table for b. psi gives the direct
// image, 2*pi - psi the secondary one lensed round the far side - which is what puts the
// back of the disk over the top of the shadow and under the bottom.
//
// Doppler + gravitational shift are both ON, the pair Nolan's team removed:
//   g = sqrt(1 - 3M/r) / (1 + Omega * alpha * sin i),  Omega = r^-3/2, alpha = screen x in M
// with I_obs = g^4 I_emit. The approaching (left) limb runs away to white; the receding
// one is extinguished, with pink left where it still reads at all.
//
// Spin: the shadow and photon ring are Bardeen's exact Kerr critical curve for a/M = 0.98,
// so the shadow is flattened and offset on the prograde side. The interior deflection is
// still Schwarzschild, warped onto that curve - see the report.

function paint(ctx, W, H) {
  const bc = 3 * Math.sqrt(3) // Schwarzschild critical impact parameter, in M
  const DCAM = 74 // camera distance in M, as in Thorne et al. fig 15

  // No plate and no scrim: the scene simply withholds its own small light from the boxes
  // the type and the chrome occupy. The disks are placed clear of them instead.
  const BOX = [
    [78, 310, 502, 456], [78, 458, 656, 514], [78, 516, 566, 558], // headline, caption, detail
    [0, 0, 1600, 16], [1500, 16, 1592, 64], // progress bars, Close
    [30, 828, 148, 882], [764, 836, 842, 878], [1458, 828, 1570, 882], // Back, count, Next
  ]
  const clear = (x, y) => { for (const b of BOX) if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return false; return true }

  // ---- r(psi; b) table -------------------------------------------------------------
  const NLO = 70, NHI = 380, NB = NLO + NHI
  const bs = new Float64Array(NB)
  for (let i = 0; i < NLO; i++) bs[i] = 0.25 + (bc - 0.26) * (i / NLO)
  const k = Math.log(80 / 2e-5) / (NHI - 1)
  for (let i = 0; i < NHI; i++) bs[NLO + i] = bc + 2e-5 * Math.exp(k * i)
  const DPSI = 0.004, NP = Math.ceil(3.3 * Math.PI / DPSI)
  const RT = new Float32Array(NB * NP), PSIMAX = new Float64Array(NB)
  for (let i = 0; i < NB; i++) {
    let u = 0, du = 1 / bs[i], off = i * NP
    const acc = x => 3 * x * x - x
    for (let j = 0; j < NP; j++) {
      RT[off + j] = u > 1e-9 ? 1 / u : 1e9
      if (u > 0.5) { PSIMAX[i] = j * DPSI; for (; j < NP; j++) RT[off + j] = NaN; break }
      if (j && u < 1e-4 && du < 0) { PSIMAX[i] = j * DPSI; for (; j < NP; j++) RT[off + j] = NaN; break }
      const k1 = du, l1 = acc(u)
      const k2 = du + 0.5 * DPSI * l1, l2 = acc(u + 0.5 * DPSI * k1)
      const k3 = du + 0.5 * DPSI * l2, l3 = acc(u + 0.5 * DPSI * k2)
      const k4 = du + DPSI * l3, l4 = acc(u + DPSI * k3)
      u += DPSI * (k1 + 2 * k2 + 2 * k3 + k4) / 6
      du += DPSI * (l1 + 2 * l2 + 2 * l3 + l4) / 6
      if (!PSIMAX[i]) PSIMAX[i] = (j + 1) * DPSI
    }
  }
  // r at (b index, psi), linear in psi
  const rAt = (i, psi) => {
    const t = psi / DPSI, j = t | 0
    if (j < 0 || j + 1 >= NP) return NaN
    const a = RT[i * NP + j], b = RT[i * NP + j + 1]
    return a !== a || b !== b ? NaN : a + (b - a) * (t - j)
  }
  // smallest b whose ray is at radius rT when it has swept psi; outermost bracket wins
  const solveB = (psi, rT) => {
    let lo = -1, hi = -1, pr = NaN
    for (let i = 0; i < NB; i += 5) {
      const r = rAt(i, psi)
      if (r === r && pr === pr && ((pr - rT) * (r - rT) <= 0)) { lo = i - 5; hi = i }
      pr = r
    }
    if (hi < 0) return NaN
    if (lo < 0) lo = 0
    for (let n = 0; n < 11; n++) {
      const m = (lo + hi) >> 1, r = rAt(m, psi)
      if (!(r === r) || r < rT) lo = m; else hi = m
    }
    const a = rAt(lo, psi), b2 = rAt(hi, psi)
    if (!(a === a) || !(b2 === b2) || a === b2) return bs[hi]
    return bs[lo] + (bs[hi] - bs[lo]) * (rT - a) / (b2 - a)
  }
  // total light bending for a ray that escapes, used for the star field
  const defl = b => { // b -> deflection angle
    let i = NLO; while (i < NB - 1 && bs[i] < b) i++
    return Math.max(0, PSIMAX[i] - Math.PI)
  }

  // ---- Bardeen's Kerr critical curve (exact), a/M = 0.9 ------------------------------
  const kerrCurve = (a, inc) => {
    const si = Math.sin(inc), ci = Math.cos(inc)
    const rp = 2 * (1 + Math.cos((2 / 3) * Math.acos(-a)))
    const rr = 2 * (1 + Math.cos((2 / 3) * Math.acos(a)))
    const pts = []
    for (let n = 0; n <= 400; n++) {
      const r = rp + (rr - rp) * (n / 400)
      const xi = (r * r * (3 - r) - a * a * (r + 1)) / (a * (r - 1))
      const eta = r * r * r * (4 * a * a - r * (r - 3) * (r - 3)) / (a * a * (r - 1) * (r - 1))
      const b2 = eta + a * a * ci * ci - xi * xi * (ci * ci) / (si * si)
      if (b2 < 0) continue
      const al = -xi / si, be = Math.sqrt(b2)
      pts.push([al, be]); pts.push([al, -be])
    }
    pts.sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]))
    const NA = 256, rad = new Float64Array(NA)
    for (let n = 0; n < NA; n++) {
      const th = -Math.PI + (n + 0.5) * 2 * Math.PI / NA
      let best = 0, bd = 9
      for (const [x, y] of pts) { const d = Math.abs(((Math.atan2(y, x) - th + Math.PI * 3) % (Math.PI * 2)) - Math.PI); if (d < bd) { bd = d; best = Math.hypot(x, y) } }
      rad[n] = best
    }
    return th => { const t = ((th + Math.PI) / (2 * Math.PI)) * NA - 0.5; const j = Math.floor(t); const f = t - j
      return rad[(j + NA) % NA] * (1 - f) + rad[(j + 1 + NA) % NA] * f }
  }

  // ---- one hole --------------------------------------------------------------------
  // Rpx is the Schwarzschild shadow radius in pixels: linear in mass, nothing fudged.
  function hole(cx, cy, Rpx, inc, seed, nStreak, gain) {
    const r = rng(seed), N = makeNoise(seed * 7 + 3)
    const S = Rpx / bc // pixels per M
    const si = Math.sin(inc), ci = Math.cos(inc)
    const o = [si, 0, ci], ex = [0, 1, 0], ey = [-ci, 0, si]
    const rIn = 9.3, rOut = 19.0 // Thorne et al. fig 13 inset
    const KC = kerrCurve(0.98, inc)

    // screen point for a disk point, nth image (0 direct, 1 lensed round the back)
    const img = (rd, ph, n) => {
      const ux = Math.cos(ph), uy = Math.sin(ph)
      let c = ux * o[0] // u . o  (uz = 0)
      if (c > 1) c = 1; else if (c < -1) c = -1
      const p0 = Math.acos(c)
      const psi = n ? 2 * Math.PI - p0 : p0
      const b = solveB(psi, rd)
      if (!(b > 0)) return null
      // e = normalised component of u perpendicular to o, flipped for the lensed image
      let ax = ux - o[0] * c, ay = uy - o[1] * c, az = -o[2] * c
      const L = Math.hypot(ax, ay, az); if (L < 1e-9) return null
      const s = (n ? -1 : 1) / L; ax *= s; ay *= s; az *= s
      let sx = ax * ex[0] + ay * ex[1] + az * ex[2]
      let sy = ax * ey[0] + ay * ey[1] + az * ey[2]
      let X = b * sx, Y = b * sy
      if (b > bc) { // Kerr: pull the Schwarzschild circle onto Bardeen's curve, fading out
        const w = 1 / (1 + (b / bc - 1) * 1.6)
        const f = 1 + (KC(Math.atan2(Y, X)) / bc - 1) * w
        X *= f; Y *= f
      }
      // g: gravitational + Doppler, both on. alpha is the screen x in M.
      const om = Math.pow(rd, -1.5)
      const g = Math.sqrt(Math.max(0, 1 - 3 / rd)) / Math.max(0.12, 1 + om * X * si)
      return [cx + X * S, cy - Y * S, g]
    }
    // What you see is not the bolometric g^4: the disk is a blackbody and a shifted one
    // slides out of the band the eye (or Thorne's Kodak 5245 response) actually samples,
    // which is why the receding side goes to nothing rather than merely dimming. WIEN is
    // h*nu/kT softened for a wide band; at 550 nm and 4500 K the strict value is 5.8.
    const WIEN = 2.2
    const bright = g => {
      const g2 = g * g
      return g2 * g2 * Math.exp(WIEN * (1 - 1 / Math.max(0.2, g)))
    }

    // g carries both the colour and the brightness: I_obs = g^4 I_emit. The receding limb
    // is extinguished rather than merely tinted, which is the whole point of the slide.
    const shade = g => g >= 1
      ? mix(PAL.cyan, PAL.light, Math.min(1, (g - 1) * 1.6))
      : mix(mix(PAL.cyan, PAL.pink, Math.min(1, (1 - g) * 2.6)), PAL.night, Math.min(0.7, (1 - g) * 1.8))

    // --- lensed star field: solve b - D*deflection(b) = rho for the two images --------
    ctx.globalCompositeOperation = 'lighter'
    for (let s = 0; s < 420; s++) {
      const rho = 2.0 + 190 * Math.pow(r(), 1.7), th = r() * 6.283
      const br = Math.pow(r(), 2.4)
      const col = r() < 0.72 ? PAL.light : (r() < 0.6 ? PAL.cyan : PAL.pink)
      for (const sg of [1, -1]) {
        let lo = bc * 1.0005, hi = 400, b = 0
        for (let n = 0; n < 44; n++) { b = (lo + hi) / 2; if (b - DCAM * defl(b) < sg * rho) lo = b; else hi = b }
        if (!(b > bc * 1.002) || b > 380) continue
        // the secondary image is drawn as an arc of the Einstein ring, which is what the
        // smearing round a lens actually is; the primary is a point with a little trail
        const arc = sg > 0 ? 0.004 + br * 0.01 : 0.05 + br * 0.09
        const a = (0.08 + br * 0.8) * (sg > 0 ? 1 : 0.34)
        ctx.strokeStyle = rgba(col, a); ctx.lineWidth = (sg > 0 ? 0.7 + br * 1.0 : 0.6)
        ctx.beginPath()
        let on = false
        for (let j = 0; j <= 4; j++) {
          const t = th + arc * (j / 4 - 0.5)
          const x = cx + b * Math.cos(t) * S * sg, y = cy - b * Math.sin(t) * S * sg
          if (x < -40 || x > W + 40 || y < -40 || y > H + 40 || !clear(x, y)) { on = false; continue }
          if (on) ctx.lineTo(x, y); else { ctx.moveTo(x, y); on = true }
        }
        ctx.stroke()
      }
    }

    // --- the photon ring, under the disk: Bardeen's curve, Doppler-weighted ------------
    // Dashes, not one stroked circle: the ring is the piled-up images of the disk, so it
    // inherits the same asymmetry and the same granularity, and the near side crosses it.
    for (let n = 0; n < 2600; n++) {
      const th = r() * 6.283, R = KC(th) * (1 + (r() - 0.5) * 0.016)
      const X = R * Math.cos(th), Y = R * Math.sin(th)
      const g = Math.sqrt(1 - 3 / 8) / Math.max(0.16, 1 + Math.pow(4.2, -1.5) * X * si * 2.1)
      const I = bright(g) * 0.13 * gain * (0.3 + r())
      if (!(I > 0.012)) continue
      ctx.strokeStyle = rgba(shade(g), Math.min(0.5, I))
      ctx.lineWidth = (0.35 + Rpx / 420) * (0.7 + r() * 0.7)
      const d = 0.01 + r() * 0.026, R2 = KC(th + d)
      ctx.beginPath(); ctx.moveTo(cx + X * S, cy - Y * S)
      ctx.lineTo(cx + R2 * Math.cos(th + d) * S, cy - R2 * Math.sin(th + d) * S); ctx.stroke()
    }

    // --- the disk, as orbiting strands -----------------------------------------------
    const NSEG = 5
    for (let s = 0; s < nStreak; s++) {
      const rd = rIn + (rOut - rIn) * Math.pow(r(), 1.5)
      const ph0 = r() * 6.283
      const dph = 0.3 * Math.pow(6 / rd, 1.5) * (0.6 + r() * 0.9)
      // filaments: a noise field frozen into the disk, so light is strands, never a wash
      const fil = N.fbm(Math.cos(ph0) * rd * 0.42, Math.sin(ph0) * rd * 0.42, 4)
      // feather both rims: a disk that stops dead draws a cut-out, not an arch
      const u = (rd - rIn) / (rOut - rIn)
      const edge = Math.min(1, u / 0.07) * (1 - u * u * u)
      const em = edge * Math.pow(rIn / rd, 1.9) * (0.2 + Math.pow(Math.max(0, fil - 0.3) * 1.8, 1.5))
      for (let n = 0; n < 2; n++) {
        const pts = []
        for (let j = 0; j < NSEG; j++) { const p = img(rd, ph0 + dph * j / (NSEG - 1), n); if (p) pts.push(p) }
        if (pts.length < 2) continue
        const g = pts[0][2]
        const I = em * bright(g) * gain * (n ? 0.62 : 1)
        if (!(I > 0.003)) continue
        ctx.strokeStyle = rgba(shade(g), Math.min(0.8, I))
        ctx.lineWidth = (n ? 0.5 : 0.7) * (0.75 + Rpx / 150)
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1])
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1])
        ctx.stroke()
        if (I > 0.5 && r() < 0.4) { ctx.fillStyle = rgba(PAL.light, Math.min(0.9, I * 0.5)); ctx.fillRect(pts[0][0] - 0.6, pts[0][1] - 0.6, 1.5, 1.5) }
      }
    }

    // --- outer spray: the dust the disk throws, as specks (fig 15b has this) -----------
    for (let s = 0; s < nStreak * 0.55; s++) {
      const rd = rOut * (1 + Math.pow(r(), 1.8) * 1.6)
      const ph0 = r() * 6.283
      const p = img(Math.min(rd, 60), ph0, 0); if (!p) continue
      const g = p[2], I = Math.pow(rOut / rd, 2.6) * bright(g) * gain * 0.42 * (0.3 + r())
      if (!(I > 0.008) || !clear(p[0], p[1])) continue
      ctx.fillStyle = rgba(shade(g), Math.min(0.7, I))
      const sz = 0.7 + Rpx / 220
      ctx.fillRect(p[0], p[1], sz, sz)
    }
    ctx.globalCompositeOperation = 'source-over'
  }

  // ---- the four years ----------------------------------------------------------------
  // hours 229.1 / 545.7 / 1069.6 / 1007.5 -> radii 0.214 / 0.510 / 1.000 / 0.942 of the max
  const BIG = 82
  const years = [
    { y: 2023, f: 0.214, x: 372, y2: 124, inc: 1.33, seed: 11, n: 4200, gain: 1.9 },
    { y: 2024, f: 0.510, x: 878, y2: 160, inc: 1.44, seed: 23, n: 7500, gain: 1.3 },
    { y: 2025, f: 1.000, x: 676, y2: 672, inc: 1.465, seed: 37, n: 17000, gain: 1.0 },
    { y: 2026, f: 0.942, x: 1226, y2: 424, inc: 1.511, seed: 5, n: 19000, gain: 1.35 },
  ]
  for (const h of years) hole(h.x, h.y2, BIG * h.f, h.inc, h.seed, h.n, h.gain)

  // year labels, real type, small and quiet, clear of the text column
  ctx.globalCompositeOperation = 'source-over'
  ctx.font = '600 15px Archivo'
  ctx.letterSpacing = '2px'
  ctx.textAlign = 'center'
  for (const h of years) {
    const R = BIG * h.f
    ctx.fillStyle = rgba(PAL.light, h.y === 2026 ? 0.9 : 0.46)
    ctx.fillText(String(h.y), h.x, h.y2 + R * 1.72 + 20)
  }
  ctx.letterSpacing = '0px'; ctx.textAlign = 'left'
  grain(ctx, W, H, 4)
}
