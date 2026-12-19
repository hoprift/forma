export function panels(t, car, length, panels) {
  const intact = car.smashLap !== Math.floor(car.distance / length) || car.time <= car.smash
  for (const panel of panels) panel.visible = intact
}

export function shards(t, car, length, shard, panels, start, i) {
  const age = car.smashLap !== Math.floor(car.distance / length) ? 0 : car.time - car.smash
  const a = age > 0 && age < 1 ? age : 0
  shard.visible = age < 1 && (!panels.length || age > 0)
  shard.position.copy(start)
  shard.position.x += a * start.x * 3
  shard.position.y += a * (5 + (i % 4) - 10 * a)
  shard.position.z -= a * (8 + (i % 5))
  shard.rotation.x = a * ((i % 3) + 4)
  shard.rotation.z = a * (i - 5)
}

export function plates(t, car, wrap, lip, T, plates) {
  const a = wrap(car.distance) - lip
  const open =
    car.gear !== -1 && car.v > 48 && a < 42 ? T.MathUtils.smoothstep(a, -50, -2) * (1 - T.MathUtils.smoothstep(a, 30, 42)) : 0
  plates.forEach(({ g, origin }, i) => {
    const phase = T.MathUtils.clamp(open * 1.6 - (i % 10) * 0.06, 0, 1)
    g.position.y = origin - phase * 6
    g.visible = phase < 1
  })
}

export function fish(t, fish, i) {
  fish.position.y = 4 + Math.sin(t + i)
  fish.position.z = 4 * Math.cos(t * 0.7 + i)
}

export function avalanche(t, car, T, wrap, cut, i, snow) {
  const drop = T.MathUtils.smoothstep(wrap(car.distance), cut + i * 2 - 55, cut + i * 2 + 12)
  snow.position.x = -14 - (1 - drop) * 19 - (i % 3)
  snow.position.y = 2 + Math.abs(Math.sin(i + t)) * 3 + (1 - drop) * 21
  snow.rotation.z = t + i
}

export function rocks(t, car, { T, wrap, z, sector, cut, i, m, extraWidth }) {
  const phase = T.MathUtils.clamp((wrap(car.distance) - (z === 7 ? sector.start : cut) - i * 6 + 104) / 95, 0, 1)
  m.position.set(
    (i % 2 ? 1 : -1) * (10 + (i % 2 ? extraWidth(cut + i * 6) : 0) + (1 - phase) * 16),
    1 + (1 - phase) * (z === 10 ? 60 : 25) + Math.sin(i + t),
    0
  )
  m.rotation.x = t + i
  m.rotation.y = t * 1.6
}

export function lava(t, car, flow, y, T, wrap, d, i) {
  flow.position.y = y + 0.14 + 4 * T.MathUtils.smoothstep(wrap(car.distance) - d, -80, 0) + 0.22 * Math.sin(t * 5 + i)
}

export function spray(t, spray, i) {
  spray.children.forEach((m) => {
    m.position.x = 5 + 1.6 * Math.sin(t * 2 + i)
  })
}

export function herd(t, cut, i, point, extraWidth, g, animal) {
  const d = cut + ((i * 11 + 8 * t) % 160)
  const { p, q } = point(d, i % 2 ? 11 + extraWidth(d) : -11)
  g.position.copy(p)
  g.quaternion.copy(q)
  animal.userData.update(t + i * 0.34)
}
