export function gallop(t, gallop, buck) {
  gallop(0.74 * Math.sin(t * 10))
  buck.position.y = 0.47 * Math.abs(Math.sin(t * 5))
  buck.rotation.x = 0.15 * Math.sin(t * 10)
}

export function jump(b, t, root, neck, head, tail, legs) {
  const a = 10.4 * t
  b[root].position.y = 0.079 + 0.16 * Math.sin(a) ** 2 + 0.36 * Math.max(0, Math.sin(t * 2.35)) ** 12
  b[neck].rotation.x = 0.08 * Math.sin(a + 0.4)
  b[head].rotation.x = -0.07 * Math.sin(a)
  b[tail].rotation.x = 0.45 + 0.21 * Math.sin(a)
  for (const { hip, knee, phase } of legs) {
    b[hip].rotation.x = 0.79 * Math.sin(a + phase)
    b[knee].rotation.x = -0.78 * Math.max(0, Math.cos(a + phase))
  }
}
