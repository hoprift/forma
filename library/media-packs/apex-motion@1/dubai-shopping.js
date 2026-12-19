export function animate(time, fans, riders) {
  for (const { model, y, phase } of fans) {
    model.position.y = y + 0.22 * Math.max(0, Math.sin(time * 5 + phase)) ** 2
    model.rotation.z = 0.085 * Math.sin(time * 3 + phase)
  }
  for (const { model, from, to, offset } of riders) {
    const t = (time * 0.092 + offset) % 1
    model.position.lerpVectors(from, to, t)
    model.scale.setScalar(Math.min(1, t * 14, (1 - t) * 14))
  }
}
