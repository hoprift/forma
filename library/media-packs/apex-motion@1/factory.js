export function animate(
  t,
  distance,
  {
    wrap,
    truck,
    presses,
    frame,
    draw,
    white,
    orange,
    amber,
    dark,
    point,
    body,
    blue,
    glass,
    sides,
    load,
    sensors,
    aqua,
    belts,
    robots,
    steel,
    train,
    bed,
    car,
    paints,
    moving,
  },
  state
) {
  state.count = 0
  const a = wrap(distance)
  const inYard = a > 2120 && a < 2960
  truck.visible = inYard
  for (const { die } of presses) if (die) die.visible = inYard
  if (inYard) {
    presses.forEach(({ pose, die }, i) => {
      const f = frame(pose, draw),
        y = 3.72 + 3.2 * Math.abs(Math.sin(t * 1.65 - i * 0.54))
      if (!die) {
        f(white, 0, (y + 10) / 2, 0, 2, 10 - y, 2)
        f(orange, 0, y, 0, 9, 1.35, 9)
        f(y < 4.2 ? amber : dark, 0, y - 0.67, 0, 7.6, 0.25, 8)
      } else die.position.y = pose.p.y + y - 0.7
      if (y < 4.2) for (let k = -3; k <= 3; k++) f(amber, -4.8, 3.1 + Math.cos(t * 25 + k) * 0.5, k, 0.6, 0.17, 0.13)
    })
    const pose = point(2605 + 43 * Math.sin(t * 0.38), 27),
      fork = frame(pose, draw)
    truck.position.copy(pose.p)
    truck.rotation.y = pose.angle
    if (!body) {
      fork(amber, 0, 0.92, 0, 3.6, 1.5, 5)
      fork(blue, 0, 2.5, 0, 3, 2.2, 2.5)
      fork(glass, 0, 2.75, 0, 3.1, 1.2, 2.6)
      fork(amber, 0, 3.8, 0, 3.5, 0.4, 3.3)
      for (const s of sides) {
        fork(dark, s * 1.2, 2.4, -2.5, 0.34, 5, 0.47)
        for (const z of [-1.7, 1.7]) fork(dark, s * 1.72, 0.74, z, 0.56, 1.5, 1.42)
      }
    }
    if (load) load.position.y = 0.95 + 0.9 * Math.cos(t * 0.76)
    else fork(white, 0, 1.9 + 0.9 * Math.cos(t * 0.76), -4.1, 3.8, 1.9, 3)
  }
  const inspecting = a > 2670 || a < 120
  for (const [pose, d, head] of sensors) {
    if (head) head.visible = inspecting
    if (!inspecting) continue
    const f = frame(pose, draw),
      active = Math.abs(d - a - 10) < 14
    f(active ? 0x57ff86 : aqua, 19.75, 8.36, 0, 12, 0.42, 1)
    const x = 19.75 + 4 * Math.sin(t * 2.7 + d * 0.09)
    if (head) head.position.set(pose.p.x + x * Math.cos(pose.angle), pose.p.y + 7.55, pose.p.z - x * Math.sin(pose.angle))
    else f(active ? white : blue, x, 8, 0, 2, 0.61, 1.2)
  }
  for (const [pose, w, d] of belts) {
    const f = frame(pose, draw)
    f((d + Math.floor(t * 16) * 2) % 8 === 0 ? aqua : blue, 0, 0.11, 0, w, 0.08, 0.28)
  }
  for (const [pose, s, i, pivot] of robots) {
    const f = frame(pose, draw),
      phase = t * 2.1 + i
    const a = 0.48 + 0.31 * Math.sin(phase),
      b = 0.8 + 0.24 * Math.cos(phase)
    const x = 19 - 5 * Math.sin(a),
      y = 2 + 5 * Math.cos(a),
      end = x - 3.4 * Math.cos(b),
      v = y - 3.4 * Math.sin(b)
    if (pivot) {
      // Pivot below the shoulder. Aim the nozzle at the moving paint spot.
      pivot.rotation.z = Math.atan2(v - 0.65, 19 - end) - Math.atan2(3.15, 5.7)
      pivot.scale.setScalar(Math.hypot(v - 0.65, 19 - end) / Math.hypot(3.15, 5.7))
    } else {
      f(blue, s * 19, 0.7, 0, 3, 3, 3)
      f(orange, (s * (19 + x)) / 2, (y + 2) / 2, 0, 1.1, 5, 1.2, "box", s * a)
      f(dark, x * s, y, 0, 1.5, 1.5, 1.6)
      f(amber, (s * (x + end)) / 2, (y + v) / 2, 0, 3.4, 0.85, 1, "box", s * b)
      f(steel, end * s, v, 0, 0.7, 1.2, 0.7)
    }
    if (Math.sin(phase * 18) > 0.1) f(aqua, end * s, v - 0.65, 0, 0.43, 0.43, 0.43)
  }
  for (let i = 0; i < 9; i++) {
    const z = -363 + ((t * 13 + i * 19) % 619)
    if (train[i]) {
      train[i].position.z = z
      continue
    }
    const f = frame({ p: { x: -34, y: bed + 0.76, z }, angle: 0 }, draw)
    f(blue, 0, 0, 0, 6, 0.72, 18.6)
    f(amber, 0, 3.45, 0, 6, 0.32, 18.6)
    for (const s of sides) {
      f(steel, 0, 3, s * 8, 6, 6, 0.35)
      for (let k = 0; k < 2; k++) car(f, 0, k * 3.3 + 0.38, 4 * s, paints[(i + k) % 4])
    }
  }
  moving.count = state.count
  moving.instanceMatrix.needsUpdate = moving.instanceColor.needsUpdate = true
}
