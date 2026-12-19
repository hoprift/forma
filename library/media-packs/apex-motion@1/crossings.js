export function bridge(t, car, leaf, s, open) {
  leaf.rotation.z = -s * open(car) * 2.12
}

export function boards(t, car, { wrap, lip, open, smoothstep, d, board, s, i }) {
  const a = wrap(car.distance) - lip
  const f = open(car) * smoothstep(a, d - 22, d + 1)
  board.rotation.z = s * f * (0.94 + 0.49 * Math.sin(i * 3 + s))
  board.rotation.x = f * 0.15 * Math.sin(i)
  board.position.y = -f * f * (1.4 + (i % 4) * 0.68)
}

export function lift(t, car, open, platform, y, cables) {
  const height = 14.2 * open(car)
  platform.position.y = y + height
  for (const cable of cables) {
    cable.position.y = (18 - height) * 0.5
    cable.scale.y = 1 - height / 18
  }
}

export function slab(t, car, open, slab, y) {
  const phase = open(car)
  slab.position.y = y - phase * 14
  slab.visible = phase < 0.98
}

export function swell(t, car, smoothstep, ocean, level) {
  // Keep the foam below the safety deck on a slow crossing.
  const swell = car.gear === -1 ? 0 : smoothstep(car.v, 48, 68)
  ocean.position.y = level + 0.26 * Math.sin(t * 2.7) - 5 * (1 - swell)
}

export function waterfall(t, i, drop) {
  const u = (t * 1.6 + i * 0.31) % 1
  drop.position.x = u * 1.9
  drop.position.y = 0.36 + 5 * u * (1 - u)
}
