export function animate(time, koi, fish, school) {
  for (const [index, { p, phase, actor }] of koi.entries()) {
    const a = time * 0.91 + phase
    fish.position.set(p.x + 1.94 * Math.sin(a), p.y + 0.24, p.z + 2.75 * Math.cos(a))
    fish.rotation.y = Math.atan2(1.94 * Math.cos(a), -2.75 * Math.sin(a))
    if (actor) {
      actor.position.copy(fish.position)
      actor.position.y -= 0.14
      actor.rotation.y = fish.rotation.y
      continue
    }
    fish.updateMatrix()
    school.setMatrixAt(index, fish.matrix)
  }
  if (school) school.instanceMatrix.needsUpdate = true
}
