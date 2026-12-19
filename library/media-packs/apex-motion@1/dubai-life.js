export function watercraft(time, { phase, rate, path, hull, direction, draft, size, offset }) {
  const u = (phase + time * rate) % 1,
    wave = 1.8 * time + phase * 12
  path.getPointAt(u, hull.position)
  path.getTangentAt(u, direction)
  hull.position.y += 0.09 * Math.sin(wave) - draft * size
  hull.rotation.set(0.025 * Math.cos(wave), Math.atan2(direction.x, direction.z) - offset, 0.035 * Math.sin(wave * 0.8), "YXZ")
}

export function buoy(time, buoy, sea, i) {
  buoy.position.y = sea - 0.48 + 0.12 * Math.sin(time * 2 + i)
  buoy.rotation.x = 0.1 * Math.cos(time * 2 + i)
}

export function flight(time, { i, phase, gull, x, radius, y, z }) {
  const a = time * 0.3 - i * 0.14 + phase,
    pass = time * 1.25 + i
  gull.position.set(x + radius * Math.sin(a), y + i * 0.79 + 1.4 * Math.cos(pass), z + radius * Math.cos(a))
  gull.rotation.set(0.1 * Math.sin(pass), a + Math.PI / 2, 0.32 + 0.1 * Math.sin(pass), "YXZ")
}
