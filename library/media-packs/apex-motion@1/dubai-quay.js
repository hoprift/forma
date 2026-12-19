export function cheer(t, actor, p, d) {
  actor.position.y = p.y + 0.25 * Math.max(0, Math.sin(t * 5.5 + d)) ** 2
  actor.rotation.z = 0.1 * Math.sin(t * 3.1 + d)
}

export function cruise(t, phase, rate, path, rider, direction) {
  const u = (phase + t * rate) % 1
  path.getPointAt(u, rider.position)
  path.getTangentAt(u, direction)
  rider.rotation.set(-Math.asin(direction.y), Math.atan2(direction.x, direction.z), 0, "YXZ")
}
