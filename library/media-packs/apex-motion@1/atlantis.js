export function tentacles(time, bends, kind) {
  for (const { pos, vertices } of bends) {
    for (const [j, x, y, z, span, phase] of vertices) {
      const delta = span * Math.sin(time + phase)
      if (kind === "tail") pos.setX(j, x + 0.26 * delta)
      else pos.setY(j, y + (kind === "arms" ? 0.22 : 0.42) * delta)
    }
    pos.needsUpdate = true
  }
}

export function aquarium(
  time,
  distance,
  {
    seals,
    orb,
    shrine,
    pearls,
    part,
    aqua,
    circle,
    amber,
    ivory,
    school,
    shoals,
    wrap,
    length,
    T,
    pose,
    jade,
    sub,
    vessel,
    pearl,
    dark,
    bronze,
    water,
    pool,
    vents,
    swimmers,
    wildlife,
    swim,
    sides,
    kraken,
    monster,
    arms,
    body,
  },
  state
) {
  state.count = 0
  for (let i = 0; i < seals.length; i++) seals[i].rotation.z = time * (i % 2 ? 0.46 : -0.38)
  const yOrb = orb.y + 12.75 + 0.8 * Math.sin(time * 1.35)
  if (shrine)
    for (const ball of pearls) {
      ball.position.y = (yOrb - orb.y) / 11 - 1.156
      ball.rotation.y = time
    }
  else part(aqua, orb.x, yOrb, orb.z, 9, 9, 9, time)
  for (let i = 0; i < 18; i++) {
    const a = (i * circle) / 18 + time * 0.56
    part(i % 2 ? amber : ivory, orb.x + 6 * Math.cos(a), yOrb + 3 * Math.sin(a), orb.z + 5 * Math.sin(a), 1.2, 1.2, 1.2)
  }
  // These fish drift above the lane until the approaching cars scatter them.
  if (school) for (const mesh of school) mesh.count = 0
  for (const { d, p, angle, s } of shoals) {
    const gap = wrap(d - distance + length / 2) - length / 2
    const flee = T.MathUtils.smoothstep(gap, -122, -45) * (1 - T.MathUtils.smoothstep(gap, 8, 90))
    for (let j = 0; j < 14; j++) {
      const v = j * 0.74 + time * 1.7,
        u = (j % 4) * 2 - 3 + Math.sin(v) + flee * 4 * s,
        w = j - 7 + Math.sin(v * 0.71)
      const x = p.x + u * Math.cos(angle) + w * Math.sin(angle),
        z = p.z - u * Math.sin(angle) + w * Math.cos(angle)
      const y = p.y + 6.2 + (j % 3) + 0.58 * Math.sin(v) + flee * (4 + (j % 5))
      const yaw = angle - 0.38 * Math.sin(v) - s * flee * 0.51
      if (school) {
        const mesh = school[Math.abs(gap) < 55 ? 0 : Math.abs(gap) < 155 ? 1 : 2]
        pose.position.set(x, y - 0.48, z)
        pose.scale.setScalar(2.1)
        pose.rotation.set(0, yaw + Math.PI + 0.09 * Math.sin(7 * v), 0)
        pose.updateMatrix()
        mesh.setMatrixAt(mesh.count++, pose.matrix)
        continue
      }
      part(j % 2 ? amber : aqua, x, y, z, 0.58, 0.96, 2, yaw)
      part(
        j % 2 ? ivory : jade,
        x + Math.sin(yaw) * 1.1,
        y,
        z + Math.cos(yaw) * 1.1,
        0.2,
        1.1,
        0.74,
        yaw + Math.sin(7 * v) * 0.44
      )
    }
  }
  if (school) for (const mesh of school) mesh.instanceMatrix.needsUpdate = true
  // A survey sub shuttles between the roof of the lock and the outer lab.
  const u = time * 0.45,
    a = sub.angle + u
  const sx = sub.p.x + 30 * Math.sin(a),
    sy = sub.p.y + 40 + 2.6 * Math.cos(u * 2),
    sz = sub.p.z + 30 * Math.cos(a)
  const yaw = a - Math.PI * 0.5
  if (!vessel) {
    part(amber, sx, sy, sz, 5.6, 5.3, 14, yaw)
    part(0x24dbff, sx - 4.2 * Math.sin(yaw), sy + 0.56, sz - 4.2 * Math.cos(yaw), 4.3, 4, 6, yaw)
    part(pearl, sx, sy + 2, sz, 2, 4, 3, yaw)
    part(dark, sx, sy + 4, sz, 0.59, 3.8, 0.59)
    part(amber, sx, sy + 6, sz, 1.3, 1.3, 1.3)
    part(bronze, sx + 7 * Math.sin(yaw), sy, sz + 7 * Math.cos(yaw), 0.4, 4, 0.5, yaw, time * 8)
  } else {
    vessel.position.set(sx, sy - 3, sz)
    vessel.rotation.set(0, yaw + Math.PI, 0.08 * Math.sin(u), "YXZ")
  }
  water.position.y = 0.23 + 0.22 * Math.sin(time * 0.36)
  pool.position.y = 0.14 + 0.12 * Math.sin(time * 0.64)
  for (const v of vents)
    for (let k = 0; k < 11; k++) {
      const t = (k * 1.18 + time * 2) % 12,
        r = 0.09 + t * 0.023
      part(0x9feefb, v.x + Math.sin(k + t), v.y + t, v.z + Math.cos(t * 2 + k), r, r, r)
    }
  swimmers.forEach(({ p, angle }, i) => {
    const t = time * 0.43 + i * 2,
      yaw = angle + Math.atan2(-Math.cos(t), Math.sin(t))
    const x = p.x + 22 * Math.sin(t + angle),
      y = p.y + 23 + 2 * Math.sin(2 * t),
      z = p.z + 22 * Math.cos(t + angle)
    const animal = wildlife[i]
    if (animal) {
      swim[i](t * (i % 2 ? 4 : 5))
      animal.position.set(x, y - (i % 2 ? 1.7 : 2.5), z)
      animal.rotation.set(0.1 * Math.cos(2 * t), yaw + Math.PI + 0.1 * Math.sin(t * 5), 0.18 * Math.sin(t * 4), "YXZ")
      return
    }
    const fish = (c, a, b, d, w, h, l, roll = 0, pitch = 0) =>
      part(
        c,
        x + a * Math.cos(yaw) + d * Math.sin(yaw),
        y + b,
        z - a * Math.sin(yaw) + d * Math.cos(yaw),
        w,
        h,
        l,
        yaw,
        roll,
        pitch
      )
    if (i % 2 === 0) {
      fish(0x447190, 0, 0, 0, 3.9, 3.8, 16)
      fish(0xc4e4e6, 0, -0.8, -1, 3.6, 2.6, 13)
      fish(0x33536c, 0, 2, 0, 0.4, 4, 2.3, 0, 0.56)
      const swing = Math.sin(t * 5)
      fish(0x426580, swing, 0, 7, 1.87, 1.63, 6)
      for (const s of sides) {
        fish(0x112136, s * 1.42, 0.15, -4.6, 0.42, 0.49, 0.5)
        fish(0x3d6682, s * 2.5, -0.4, -1, 5, 0.48, 2, -s * 0.27)
        fish(0x345775, swing * 1.7, s * 1.35, 9.5, 0.75, 4.2, 1.6, 0, s * 0.49)
      }
    } else {
      fish(0x1e4667, 0, 0, 0, 6, 1.9, 8)
      fish(0x97e2dd, 0, -0.53, 0, 5.5, 1, 7)
      fish(0x22576a, 0, 0, 7, 0.35, 0.34, 12)
      for (const s of sides) {
        const a = Math.sin(t * 4) * 0.66
        fish(0x22537c, s * (2 + 3 * Math.cos(a)), 3 * Math.sin(a), 0, 8, 1.2, 4.8, s * a)
        fish(0x153851, s * 1.25, 0, -3.3, 0.74, 0.8, 3.7)
      }
    }
  })
  const { x, y, z } = kraken,
    h = y + 2.6 * Math.sin(time * 0.65)
  if (!monster) {
    part(0x93386a, x, h + 3, z, 27, 34, 27)
    part(0xbf4577, x, h - 5, z, 28, 21, 28)
    for (let j = 0; j < 8; j++) {
      const a = (j * circle) / 8
      if (j % 2 === 0) {
        part(0xffcb58, x + 12.7 * Math.sin(a), h - 4, z + 12.7 * Math.cos(a), 6, 6, 4, a)
        part(0x351634, x + 14.1 * Math.sin(a), h - 4, z + 14.1 * Math.cos(a), 1.6, 4, 2, a)
      }
      for (let k = 0; k < 21; k++) {
        const b = a + 0.023 * k * Math.cos(time * 0.7 + j + k * 0.13),
          r = 9 + k * 1.52,
          size = 7 - 0.23 * k
        const u = x + r * Math.sin(b),
          v = z + r * Math.cos(b),
          w = h - 7 + Math.sin(k * 0.28 + j + time) * k * 0.47
        part(0xbd497a, u, w, v, size, size, size * 1.37, b)
        if (k % 2 === 0) part(0xffac99, u, w - 0.45 * size, v, size * 0.51, 0.98, size * 0.58, b)
      }
    }
  } else {
    monster.position.set(x, h - 12, z)
    monster.rotation.y = 0.18 * Math.sin(time * 0.7)
    arms(time * 1.3)
    monster.scale.y = 18 + 1.4 * Math.sin(time * 1.1)
  }
  body.count = state.count
  body.instanceMatrix.needsUpdate = true
  if (state.first) body.instanceColor.needsUpdate = true
  state.first = false
}
