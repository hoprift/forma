export function animate(time, animate, ferry, axis, anchor) {
  for (const update of animate) update(time)
  const t = time * 0.031 * 2 * Math.PI
  ferry.position
    .set(43 * Math.cos(t), 0, -34 - 9 * Math.sin(t))
    .applyAxisAngle(axis, anchor.angle)
    .add(anchor.p)
  ferry.position.y = -2.05 + 0.14 * Math.sin(time * 2)
  ferry.rotation.y = anchor.angle + Math.atan2(9 * Math.cos(t), -43 * Math.sin(t))
}
