export function runway(time, d, root, p, c, s, fork) {
  const phase = time * 0.87 + d
  const x = -5 + 6.6 * Math.cos(phase)
  root.position.set(p.x + x * c, p.y, p.z - x * s)
  fork.position.y = 1.65 + 1.17 * Math.sin(phase)
}

export function aircraft(time, plane, quarter) {
  const a = time * 0.31 + 1.5
  plane.root.position.set(495 + 114 * Math.sin(a), 81 + 6 * Math.cos(a * 2), 100 + 114 * Math.cos(a))
  plane.root.rotation.set(0.1 * Math.sin(a * 2), a + quarter, 0.38, "YXZ")
  plane.joints.rotor.rotation.z = time * 38
}
