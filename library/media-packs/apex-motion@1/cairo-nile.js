export function fishingRun(t, sin, nileX, cos) {
  const a = t * 0.021,
    z = 219 * sin(a),
    x = nileX(z) + 13 * cos(a)
  const slope = 0.128 * cos(z * 0.008) - 0.084 * sin(z * 0.021)
  return { x, z, yaw: Math.atan2(219 * slope * cos(a) - 13 * sin(a), 219 * cos(a)) }
}

export function boats(time, { boats, fishingRun, landings, PI, sin, waterLevel, cos }) {
  boats.forEach(({ mesh, x, z, yaw }, i) => {
    const phase = time * 1.22 + i * 1.86
    if (x == null) ({ x, z, yaw } = fishingRun(time + ((i - landings.length) * 2 * PI) / (3 * 0.021)))
    else yaw += 0.032 * sin(0.44 * phase)
    mesh.position.set(x, waterLevel - 0.54 + 0.054 * sin(phase), z)
    mesh.rotation.set(0.019 * cos(phase), yaw, 0.044 * sin(phase * 0.73), "YXZ")
  })
}
