export function tide(t, tide) {
  return (tide.value = t)
}

export function wave(t, { moving, shirt, x, y, r, z, phase }) {
  return moving(shirt, x + 0.49, y + 1.65 * r, z, 0.26, 0.88, 0.25, 0, -0.7 + 0.55 * Math.sin(t * 5 + phase))
}

export function orbit(
  t,
  { speed, phase, cx, rx, sin, cz, rz, cos, atan2, shell, hull, PI, moving, color, birch, sides, blue, coral, wood }
) {
  const a = t * speed + phase,
    x = cx + rx * sin(a),
    z = cz + rz * cos(a)
  const yaw = atan2(rx * cos(a), -rz * sin(a)),
    c = cos(yaw),
    s = sin(yaw)
  const y = 0.23 + 0.053 * sin(3 * t + phase),
    l = shell ? 12 : 5.7,
    w = shell ? 1.65 : 2.26
  if (hull) {
    hull.position.set(x, y - 0.47, z)
    hull.rotation.y = yaw + (shell ? 0 : -PI / 2)
  }
  if (!hull) {
    moving(color, x, y, z, w, 0.73, l, yaw)
    moving(birch, x, y + 0.34, z, w * 0.76, 0.18, l * 0.94, yaw)
  }
  for (const side of sides) {
    if (!hull) moving(color, x + s * l * 0.51 * side, y + 0.04, z + c * l * 0.51 * side, w * 0.68, 0.55, 1.3, yaw)
    moving(
      0xc5ede1,
      x - s * (l * 0.51 + 1.6) + c * w * 0.72 * side,
      -0.16,
      z - c * (l * 0.51 + 1.6) - s * w * 0.72 * side,
      0.22,
      0.07,
      4.8,
      yaw - side * 0.23
    )
  }
  const seats = shell ? 4 : 2
  for (let j = 0; j < seats; j++) {
    const k = (j - (seats - 1) * 0.5) * 2.5,
      u = x + k * s,
      v = z + k * c
    const stroke = sin(t * 3 + phase)
    moving(shell ? blue : coral, u, y + 1, v, 0.83, 1.2, 0.72, yaw)
    moving(0xffbf89, u, y + 1.91, v, 0.56, 0.58, 0.55, yaw)
    const r = j % 2 ? 1 : -1
    moving(
      wood,
      u + c * r,
      y + 0.8,
      v - s * r,
      5.4,
      0.15,
      0.21,
      yaw + 0.47 * stroke * r,
      r * (-0.23 + 0.18 * cos(t * 3 + phase))
    )
  }
}

export function train(
  t,
  { lead, T, rideLength, cyclePath, atan2, moving, hypot, sides, tau, ink, cos, sin, PI, shirt, birch }
) {
  const distance = lead + t * 9.6,
    u = T.MathUtils.euclideanModulo(distance / rideLength, 1)
  const pos = cyclePath.getPointAt(u),
    v = cyclePath.getTangentAt(u),
    yaw = atan2(-v.z, v.x)
  function part(color, x, y, z, w, h, l, roll = 0) {
    moving(color, pos.x + v.x * x - v.z * z, y - 0.18, pos.z + v.z * x + v.x * z, w, h, l, yaw, roll)
  }
  function rod(color, x, y, a, b, z, w) {
    part(color, (x + a) / 2, (y + b) / 2, z, hypot(x - a, y - b), w, w, atan2(b - y, a - x))
  }
  for (const s of sides) {
    for (let i = 0; i < 10; i++) {
      const a = (i * tau) / 10
      part(ink, s * 0.88 + 0.53 * cos(a), 0.58 + 0.53 * sin(a), 0, 0.37, 0.11, 0.14, a + PI / 2)
    }
    rod(shirt, s * 0.88, 0.58, s * 0.47, 1.36, 0, 0.13)
    rod(shirt, s * 0.88, 0.58, 0, 0.59, 0, 0.12)
    const px = s * 0.28 * sin(distance * 0.94),
      py = 0.59 + s * 0.28 * cos(distance * 0.94)
    const dx = px + 0.32,
      dy = py - 1.42,
      bend = Math.sqrt(Math.max(0, 0.61 ** 2 / (dx * dx + dy * dy) - 0.25))
    const kx = -0.32 + dx / 2 - dy * bend,
      ky = 1.42 + dy / 2 + dx * bend
    rod(ink, -0.32, 1.42, kx, ky, s * 0.19, 0.22)
    rod(ink, kx, ky, px, py, s * 0.19, 0.16)
    part(birch, px + 0.06, py, s * 0.19, 0.39, 0.14, 0.22)
  }
  part(ink, 0, 1.29, 0, 1.16, 0.13, 0.15)
  part(shirt, 0.01, 1.79, 0, 0.96, 0.62, 0.56, 0.67)
  part(0xf2bc80, 0.49, 2.25, 0, 0.51, 0.51, 0.52)
  part(shirt, 0.49, 2.56, 0, 0.74, 0.24, 0.63)
  rod(shirt, 0.18, 2, 0.61, 1.46, 0, 0.27)
  part(ink, 0.61, 1.42, 0, 0.17, 0.17, 1.05)
}

export function circle(
  t,
  { PI, wheelX, cos, sin, moving, birch, wheelZ, sides, brass, coral, blue, mint, teal, bunting, ink }
) {
  for (let i = 0; i < 20; i++) {
    const a = t * 0.185 + (i * PI) / 10,
      b = a + PI / 20
    const x = wheelX + 28 * cos(a),
      y = 35 + 28 * sin(a)
    moving(birch, wheelX + 14 * cos(a), 35 + 14 * sin(a), wheelZ, 28, 0.54, 0.56, 0, a)
    for (const s of sides) {
      const z = wheelZ + 2.6 * s
      moving(i % 2 ? brass : coral, wheelX + 27.66 * cos(b), 35 + 27.66 * sin(b), z, 8.85, 0.85, 0.85, 0, b + PI / 2)
      moving(birch, wheelX + 23 * cos(b), 35 + 23 * sin(b), z, 7.39, 0.31, 0.31, 0, b + PI / 2)
      moving(
        i % 2 ? blue : mint,
        wheelX + 25.37 * cos(b),
        35 + 25.37 * sin(b),
        z,
        9.35,
        0.41,
        0.42,
        0,
        b + PI / 2 + (i % 2 ? 0.54 : -0.54)
      )
      moving(birch, x, y, z, 1.1, 1.1, 1.1)
    }
    moving(teal, x, y, wheelZ, 0.58, 0.58, 6)
    moving(bunting[i % 6], x, y - 3, wheelZ, 4, 1.7, 4)
    moving(ink, x, y - 1.6, wheelZ, 3.8, 1.5, 3.8)
    moving(birch, x, y - 0.63, wheelZ, 4.2, 0.55, 4.2)
  }
}

export function balloons(t, balloons, sin, cos) {
  return balloons.forEach((balloon, i) => {
    balloon.position.set(
      305 + i * 241 + 33 * sin(i + t * 0.09),
      43.5 + i * 11 + 11 * sin(i + t * 0.3),
      240 + 106 * cos(i * 3 + t * 0.08)
    )
  })
}

export function clouds(t, { sin, cos, moving, wood, sides, ink, envelopes, balloon }) {
  for (let i = 0; i < 3; i++) {
    const x = 305 + i * 241 + 33 * sin(i + t * 0.09),
      z = 240 + 106 * cos(i * 3 + t * 0.08)
    const y = 45 + i * 11 + 11 * sin(i + t * 0.3)
    moving(wood, x, y, z, 4, 3, 4)
    for (const s of sides) moving(ink, x + 2 * s, y + 3, z, 0.18, 5, 0.18, 0, -s * 0.13)
    envelopes.setMatrixAt(i, balloon.makeTranslation(x, y, z))
  }
  envelopes.instanceMatrix.needsUpdate = true
}

export function notes(t, { sin, i, trumpet, x, cos, z, moving, brass }) {
  const note = 0.14 + 0.26 * sin(t * 4.5 + i * 0.67)
  if (trumpet) {
    trumpet.rotation.z = note
    trumpet.position.set(x + cos(note) + 0.36 * sin(note), 3.58 + sin(note) - 0.36 * cos(note), z)
    return
  }
  moving(brass, x + 0.85, 3.58 + note * 0.85, z, 1.74, 0.22, 0.25, 0, note)
  moving(brass, x + 1.79, 3.58 + note * 1.79, z, 0.48, 0.73, 0.77, 0, note)
  moving(0xa3672c, x + 2.06, 3.58 + note * 2.06, z, 0.09, 0.56, 0.58, 0, note)
}

export function park(t, d, wrap, actors, fleet, envelopes, updates, state) {
  const distance = wrap(d)
  const active = distance > 1100 && distance < 4060
  actors.visible = fleet.visible = active
  if (envelopes) envelopes.visible = active
  if (!active) return
  state.count = 0
  for (const update of updates) update(t)
  actors.count = state.count
  actors.instanceMatrix.needsUpdate = true
  actors.instanceColor.needsUpdate = true
}
