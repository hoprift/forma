export function birds(t, { phase, flock, bird, x, sin, radius, y, i, z, cos, PI }) {
  const a = phase + t * (flock ? 0.48 : 0.29)
  bird.position.set(x + sin(a) * radius, y + i * 0.7 + sin(2 * a) * 3, z + cos(a) * radius)
  bird.rotation.set(-0.12 * cos(2 * a), a + PI / 2, 0.31 + 0.19 * sin(a * 3), "YXZ")
}

export function desert(t, clock, birds) {
  clock.value = t
  for (const fly of birds) fly(t)
}
