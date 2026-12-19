export function water(t, time) {
  time.value = t
}

export function banners(t, banners, pos, flock, X, sides) {
  let k = 0
  for (const { p, right } of banners) {
    const phase = 2.7 * t + p.z * 0.22
    for (let j = 0; j < 6; j++)
      for (const n of [j, j + 1, j + 1, j]) {
        const u = n / 6,
          wave = u * Math.sin(phase - u * 4)
        const outside = k % 4 >= 2
        const width = outside ? 2.45 + 0.16 * wave : 0.075
        const wind = right.x * wave * (outside ? 0.66 : 0.08)
        pos.setXYZ(
          k++,
          p.x + right.x * width - right.z * wind,
          8.35 - u * 4.5 + 0.18 * wave,
          p.z + right.z * width + right.x * wind
        )
      }
  }
  for (let i = 0; i < flock; i++) {
    const a = t * 0.22 - i * 0.066
    const x = X + 54 * Math.sin(a),
      z = -58 + 24 * Math.cos(a) + (i % 3) * 3
    const y = 15 + 6 * Math.cos(2 * a) + Math.sin(i * 9) * 3
    const u = 54 * Math.cos(a),
      v = -24 * Math.sin(a),
      norm = 1 / Math.hypot(u, v)
    const wing = Math.sin(9 * t + i * 2.35)
    function vertex(dx, dy, dz) {
      pos.setXYZ(k++, x + (u * dx - v * dz) * norm, y + dy, z + (v * dx + u * dz) * norm)
    }
    vertex(0.77, 0, 0)
    vertex(-0.64, 0, 0.22)
    vertex(-0.46, 0.25, 0)
    vertex(-0.64, 0, -0.22)
    for (const s of sides) {
      const elbow = 0.28 + 0.38 * wing
      vertex(0.41, 0, 0)
      vertex(-0.3, 0, 0)
      vertex(-0.31, elbow, 0.62 * s)
      vertex(0.28, elbow, 0.62 * s)
      vertex(-0.31, elbow, 0.62 * s)
      vertex(0.28, elbow, 0.62 * s)
      vertex(-0.54, wing, 1.31 * s)
    }
  }
  pos.needsUpdate = true
}
