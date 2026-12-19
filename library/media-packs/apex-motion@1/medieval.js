export function grille(t, grille, pose, d) {
  return (grille.position.y = pose.p.y + 7.7 + 1.9 * Math.sin(t * 1.25 + d))
}

export function wheel(t, wheel) {
  return (wheel.rotation.x = -t * 0.73)
}

export function clock(t, hand, speed) {
  return (hand.rotation.z = -t * speed)
}

export function legs(x, y, z, t, out, i, draft) {
  const reach = Math.max(0, (draft ? 1.5 : 1.2) - y)
  out[i + (draft ? 0 : 2)] = (draft ? x : z) + reach * 0.4 * Math.sin(t * (draft ? 7 : 9)) * Math.sign(x * z)
}

export function rider(t, d, point, pony, hooves, pi, length) {
  const u = t * 0.58,
    { p, angle } = point(3560 + Math.sin(u) * 26, 28 + 3 * Math.cos(u))
  pony.position.copy(p)
  pony.rotation.y = angle + Math.atan2(3 * Math.sin(u), 26 * Math.cos(u))
  hooves.forEach((m, i) => (m.rotation.x = Math.sin(t * 9 + i * pi * 0.7) * 0.38))
  pony.visible = Math.abs((d % length) - 3560) < 380
}

export function wagon(x, y, z, t, out, i) {
  if (Math.abs(x) < 0.61 || y > 0.71) return
  const hub = z < 0.6 ? -0.01 : 1.23,
    c = Math.cos(t * 6.4),
    s = Math.sin(t * 6.4)
  out[i + 1] = 0.35 + (y - 0.35) * c + (z - hub) * s
  out[i + 2] = hub + (z - hub) * c - (y - 0.35) * s
}

export function journey(t, point, d, heightAt, cart, wheels, legs) {
  const u = Math.sin(t * 0.16),
    v = Math.cos(t * 0.16),
    { p, angle } = point(d + u * 47, -20 + 6 * v)
  p.y = heightAt(p.x, p.z)
  cart.position.copy(p)
  cart.rotation.y = angle + Math.atan2(6 * u, 47 * v)
  wheels.forEach((m) => (m.rotation.x = -t * 6.4))
  legs.forEach((m, i) => (m.rotation.x = Math.sin(t * 7) * 0.5 * (i % 3 ? 1 : -1)))
}

export function wings(x, y, z, t, out, i) {
  const span = Math.max(0, Math.abs(x) - 0.48),
    angle = 0.52 * Math.sin(3 * t)
  out[i] = x + Math.sign(x) * span * (Math.cos(angle) - 1)
  out[i + 1] = y + span * Math.sin(angle)
  if (z < -1.35) out[i] += 0.27 * (-z - 1.35) * Math.sin(2 * t + z * 1.6)
}

export function dragon(t, dragon, pi, wings, tail) {
  const u = t * 0.21
  dragon.position.set(556 + 132 * Math.cos(u), 140 + 12 * Math.sin(2 * u), -85 + 114 * Math.sin(u))
  dragon.rotation.set(0, pi - u, 0.14 * Math.cos(u))
  wings.forEach((w, i) => (w.rotation.z = (i ? 1 : -1) * 0.52 * Math.sin(3 * t)))
  tail.forEach((m, i) => {
    m.position.x = i * 0.48 * Math.sin(2 * t - i * 0.4)
    m.position.y = i * 0.4
  })
}
