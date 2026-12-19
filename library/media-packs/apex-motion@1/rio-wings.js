export function animate(t, id, T, weights, mesh) {
  const time = t * (1 + id * 0.033)
  const cycle = T.MathUtils.euclideanModulo(time, 3.8),
    beat = time * 2.63 * 4
  const strength = T.MathUtils.smoothstep(cycle, 0, 0.3) * (1 - T.MathUtils.smoothstep(cycle, 1.76, 2.24))
  // Periodic Catmull-Rom weights preserve velocity through mid-stroke.
  const k = Math.floor(beat),
    f = beat - k,
    f2 = f * f,
    f3 = f2 * f
  weights[(k - 1) & 3] = strength * (-0.5 * f + f2 - 0.5 * f3)
  weights[k & 3] = strength * (1 - 2.5 * f2 + 1.5 * f3)
  weights[(k + 1) & 3] = strength * (0.5 * f + 2 * f2 - 1.5 * f3)
  weights[(k + 2) & 3] = strength * (-0.5 * f2 + 0.5 * f3)
  mesh.rotation.x = 0.032 * Math.sin(3 * time) - 0.057 * strength * Math.sin((beat * Math.PI) / 2)
  mesh.position.y = -0.037 * strength * Math.cos((beat * Math.PI) / 2)
}
