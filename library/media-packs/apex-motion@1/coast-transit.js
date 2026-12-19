export function rail(t, cars, T, length, curve) {
  return cars.forEach((mesh, i) => {
    const u = T.MathUtils.euclideanModulo(t * 20 - i * 9.5 + 91, length) / length
    mesh.position.copy(curve.getPointAt(u))
    const v = curve.getTangentAt(u)
    mesh.rotation.y = Math.atan2(v.x, v.z)
  })
}

export function aircraft(t, T, plane, rotor, pos, base) {
  const phase = T.MathUtils.euclideanModulo(t, 23)
  const approach = 1 - T.MathUtils.smoothstep(phase, 7, 9.5)
  const climb = T.MathUtils.smoothstep(phase, 9.5, 13)
  plane.position.set(412, 40 + 2 * Math.sin(t) + 21 * approach + 36 * climb, -662 + 24 * phase)
  plane.visible = phase < 22
  if (!plane.visible) return
  rotor.rotation.z = t * 39
  plane.rotation.z = 0.09 * Math.sin(t * 1.7)
  if (!pos) return
  for (let i = 0; i < pos.count; i++) {
    const x = base.getX(i)
    pos.setZ(i, base.getZ(i) + (0.38 * Math.sin(x * 0.6 + t * 7) * (9.66 - x)) / 19.32)
  }
  pos.needsUpdate = true
}
