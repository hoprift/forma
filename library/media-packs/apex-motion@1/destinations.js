export function vents(dt, phases, vents, attr, state) {
  state.time += dt
  for (let i = 0; i < 400; i++) {
    const a = i * 2.4,
      t = (state.time * 0.48 + phases[i]) % 1,
      v = vents[i % 4]
    attr.setXYZ(i, v.x + Math.cos(a) * t * 14, v.y + 54 + (44 + 28 * Math.sin(i)) * t * (1 - t), v.z + Math.sin(a) * t * 14)
  }
  attr.needsUpdate = true
}
