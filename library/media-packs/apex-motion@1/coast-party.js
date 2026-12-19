export function animate(time, d, stage, bodies, crowd) {
  stage.visible = Math.abs(d - 2195) < 330
  if (!stage.visible) return
  bodies.forEach((body, i) => (body.rotation.x = -0.19 * Math.max(0, Math.sin(time * 4.2 + i * 2)) ** 2))
  for (const group of crowd) group?.update(time)
}
