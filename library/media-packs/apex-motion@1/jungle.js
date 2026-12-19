export function orbit(t, i, point, g) {
  const phase = (i * Math.PI) / 4 + t * 0.047
  const { p, angle } = point(917 + 152 * Math.sin(phase), -19 + 3.8 * Math.cos(phase))
  g.position.set(p.x, 0.69 + 0.13 * Math.sin(t * 2 + i), p.z)
  g.rotation.set(
    0.035 * Math.cos(t + i),
    angle + Math.atan2(3.8 * Math.sin(phase), 152 * Math.cos(phase)),
    0.035 * Math.sin(t + i)
  )
  g.updateMatrixWorld()
}

export function elephant(t, elephant, i) {
  elephant.rotation.y = 0.09 * Math.sin(1.48 * t + i)
  elephant.scale.y = 2 + 0.035 * Math.sin(2 * t + i)
}

export function ear(t, ear, s, i) {
  return (ear.rotation.y = s * (0.24 + 0.32 * Math.sin(2 * t + i)))
}

export function trunk(t, i, trunk, tip, g) {
  const a = 0.39 * Math.sin(1.48 * t + i)
  trunk.rotation.z = a
  trunk.position.x = 1.2 * Math.sin(a)
  tip.position.x = 2.4 * Math.sin(a)
  tip.position.y = 2.99 - 2.46 * Math.cos(a)
  g.updateMatrixWorld()
}

export function drop(t, a, drop) {
  const k = (a + t * 0.42) % 1
  drop.position.setX(25 - 2.25 * k)
  drop.position.y = 32 - 30 * k * k
}

export function rotor(t, rotor) {
  return (rotor.rotation.z = -t * 0.88)
}

export function mill(t, mill, pose) {
  mill.g.rotation.set(-t * 0.88, pose.angle, 0, "YXZ")
  mill.g.updateMatrixWorld()
}

export function path(t, distance, { wrap, d, length, i, T, bird, pose, y, macaw, feathers, wings, flanks }) {
  const delta = wrap(distance - d + length * 0.5) - length * 0.5 - i * 2
  const u = T.MathUtils.smoothstep(delta, -106, 42)
  const lift = u * (1 - T.MathUtils.smoothstep(delta, 130, 320))
  bird.g.position.copy(pose.p).addScaledVector(pose.right, -lift * 17)
  bird.g.position.y = y + 1.4 + lift * (18 + i * 2)
  bird.g.rotation.y = pose.angle + 1
  if (macaw) {
    const flap = 0.9 * Math.sin(t * 16 + i) * lift
    if (lift || macaw.userData.flying) for (const flex of feathers) flex(flap)
    macaw.userData.flying = lift > 0
  }
  wings.forEach((w, k) => (w.rotation.z = flanks[k] * (0.3 + 0.9 * Math.sin(t * 16 + i) * lift)))
  bird.g.updateMatrixWorld()
}

export function jungle(t, distance, moves, parts, batch) {
  for (const move of moves) move(t, distance)
  parts.forEach(([o], i) => batch.setMatrixAt(i, o.matrixWorld))
  batch.instanceMatrix.needsUpdate = true
}
