export function sway(b, t, d, hoist, tar, cream, load, plank) {
  const x = -22 + 10 * Math.sin(t * 0.68 + d),
    h = 1.5 + 3 * (0.5 + 0.5 * Math.cos(t * 1.36 + d * 2))
  if (hoist) hoist.position.x = x
  else b(tar, x, 20, 0, 3.1, 1.6, 2.5)
  for (const z of [-1, 1]) b(cream, x, 19.5 - h / 2, z, 0.17, h, 0.17)
  if (!load) {
    b(plank, x, 18.3 - h, 0, 3.5, 2.8, 3.4)
    for (const z of [-1, 1]) b(tar, x, 18.3 - h, z, 3.58, 2.89, 0.3)
  } else load.position.set(x, 16.9 - h, 0)
}

export function open(b, t, a, T, tar, oak) {
  const open = 1 - T.MathUtils.smoothstep(Math.abs(a - 25), 15, 56)
  for (let j = 0; j < 12; j++) b(tar, 12.6 + j * 1.45, 9 + open * 2.7, 4.8, 0.22, 6, 0.25)
  b(oak, 20.6, 7 + open * 2.7, 4.8, 17, 0.5, 0.5)
}

export function flight(b, t, a, T, d, gulls, cream) {
  const flight = 1 - T.MathUtils.smoothstep(Math.abs(a + 32), 28, 105)
  for (let j = 0; j < 7; j++) {
    const wing = 0.7 * Math.sin(t * 7 + j)
    const x = (d === 3210 ? -32 : -15) - j * 0.9 + flight * (19 + 8 * Math.sin(t + j)),
      y = 1.4 + flight * (18 + 5 * Math.sin(j)) + Math.cos(t * 2 + j) * 0.5
    if (gulls[j]) {
      const gull = gulls[j]
      gull.position.set(x, y, j * 2.8)
      gull.scale.x = 2 * Math.cos(wing)
      gull.rotation.z = wing * 0.25
      continue
    }
    for (const s of [-1, 1]) b(cream, x + s * 0.73, y, j * 2.8, 1.75, 0.2, 0.6, s * wing)
  }
}

export function port(time, distance, machines, moving, surf, tide, flotilla, state) {
  state.count = 0
  for (const run of machines) run(time, distance)
  moving.count = state.count
  moving.instanceMatrix.needsUpdate = moving.instanceColor.needsUpdate = true
  surf.position.y = tide(time) * 0.78 - 0.23
  for (const { ship, d, wreck } of flotilla) {
    ship.position.y = (wreck ? -5 : -3) + 0.35 * Math.sin(time + d)
    ship.rotation.z = (wreck ? 0.68 : 0) + 0.075 * Math.sin(time * 1.4 + d)
    ship.rotation.x = 0.06 * Math.cos(time * 0.85 + d)
  }
}
