export function elephant(b, t, motion, { head, sin, cos, ears, sides, trunk, tail, legs }) {
  b[head].rotation.set(0.08 * sin(t * 1.46), 0.23 * sin(0.86 * t), 0.046 * cos(t))
  for (let i = 0; i < ears.length; i++) b[ears[i]].rotation.y = sides[i] * (0.07 + 0.14 * sin(t * 3 + i * 0.2))
  trunk.forEach((id, i) => {
    b[id].rotation.x = 0.075 * sin(t * 1.53 - i * 0.36) + 0.18 * Math.pow(0.5 + 0.5 * cos(t * 0.85), 3)
    b[id].rotation.z = 0.055 * cos(t * 1.1 - i * 0.28)
  })
  b[tail].rotation.z = 0.36 * sin(1.95 * t)
  for (const { hip, knee, phase } of legs) {
    b[hip].rotation.x = motion * 0.25 * sin(t * 2.7 + phase)
    b[knee].rotation.x = -motion * 0.28 * Math.max(0, cos(t * 2.7 + phase))
  }
}

export function giraffe(b, t, motion, { sin, neck, tall, head, cos, tail, ears, legs }) {
  const dip = Math.pow(0.5 + 0.5 * sin(t * 0.97), 3)
  b[neck].rotation.x = -0.043 - 0.073 * sin(t * 2.72) - (tall ? 0.396 : 0.955) * dip * (1 - motion)
  b[head].rotation.y = 0.38 * cos(1.37 * t)
  b[head].rotation.x = 0.075 * cos(2 * t) + (tall ? 0.22 : -0.182) * dip
  b[tail].rotation.z = 0.42 * sin(2.4 * t)
  ears.forEach((id, i) => (b[id].rotation.z = 0.12 * cos(t * 4 + i)))
  for (const { hip, knee, phase } of legs) {
    const a = t * (tall ? 2.7 : 6.4) + phase
    b[hip].rotation.x = motion * 0.39 * sin(a)
    b[knee].rotation.x = -motion * 0.51 * Math.max(0, cos(a))
  }
}

export function yawn(b, t, cos, head, sin, jaw, ears) {
  const yawn = Math.pow(0.5 + 0.5 * cos(t * 0.862), 6)
  b[head].rotation.x = 0.075 * sin(t) + 0.434 * yawn
  b[head].rotation.y = 0.19 * sin(t * 0.762)
  b[jaw].rotation.x = -0.775 * yawn
  ears.forEach((ear, i) => (b[ear].rotation.x = 0.46 * sin(17 * t + i) * Math.pow(0.5 + 0.5 * cos(t * 2.7), 5)))
}

export function wings(b, t, cos, head, sin, wings) {
  const push = 0.5 + 0.5 * cos(t * 1.5)
  b[head].rotation.y = 0.3 * sin(t * 0.71)
  b[head].rotation.x = -0.19 + 0.15 * cos(t * 0.85)
  for (const { shoulder, wrist, s } of wings) {
    b[shoulder].rotation.z = s * (0.038 + 0.57 * push * sin(t * 9))
    b[wrist].rotation.z = s * (0.047 + 0.42 * push * sin(t * 9 - 1.6))
  }
}

export function graze(b, t, head, sin, cos, tail) {
  b[head].rotation.set(0.06 * sin(t * 1.35), 0.39 * sin(t * 0.71), 0.045 * cos(t))
  b[tail].rotation.y = 0.82 * sin(2 * t)
  b[tail].rotation.x = -0.14 * (1 + sin(1.7 * t))
}

export function idle(b, t, body, sin, head, cos) {
  b[body].rotation.x = -0.095 + 0.105 * sin(t * 0.93)
  b[head].rotation.set(-0.19 + 0.23 * cos(t * 1.77), 0.44 * sin(t * 1.25), 0)
}

export function stride(angle, sin, cos, legs, hip) {
  const swing = sin(angle),
    drop = cos(angle)
  for (const { pos, joints } of legs) {
    for (const [i, r, z, side] of joints) pos.setXYZ(i, pos.getX(i), hip - r * drop, z + r * swing * side)
    pos.needsUpdate = true
  }
}

export function gait(t, gait, animal, sin, trot, name) {
  animal.rotation.y = Math.PI + 0.07 * sin(t * 1.6)
  animal.rotation.z = 0.025 * sin(t * 2.7)
  if (gait) {
    animal.position.y = 0.12 * gait * Math.abs(sin(t * 6))
    trot(0.51 * gait * sin(t * 6))
  }
  if (name === "eagle") animal.rotation.z = 0.17 * sin(3 * t)
  else animal.scale.y = 1 + 0.014 * sin(t * 3)
}

export function roaming(model, t, i, place, sin, cos) {
  const a = t * 0.152 + i * 1.03
  place(model, 188 + 27 * sin(a), -26.7 + 6.6 * cos(a), Math.atan2(6.6 * sin(a), 27 * cos(a)))
  model.userData.update(t + 0.48 * i, 0.25 + 0.75 * Math.abs(cos(a)))
}

export function standing(model, t, place, d, x, yaw) {
  place(model, d, x, yaw)
  model.userData.update(t + d * 0.371)
}

export function flight(model, t, i, p, cos, sin, d, PI) {
  const a = t * 0.31 + 1.93 * i,
    r = 26 + i * 7
  model.position.set(p.x + cos(a) * r, p.y + 13 + 3 * i + 1.16 * sin(a * 2), p.z + sin(a) * r - (d === 341 ? 0 : 68))
  model.rotation.set(0.062 * cos(2 * a), PI - a, -0.31, "YXZ")
  model.userData.update(t + 0.781 * i)
}

export function ripple(model, t, { ripple, x, cos, sin, waterLevel, scale, z, yaw }) {
  ripple.visible = model.visible
  if (!model.visible) return
  const a = t + 0.31 * x,
    depth = 1.285 - 0.347 * cos(0.862 * a)
  model.position.set(x + sin(a * 0.42), waterLevel - depth * scale, z + cos(a * 0.57))
  model.rotation.y = yaw + 0.22 * sin(0.37 * a)
  model.userData.update(a)
  ripple.position.copy(model.position)
  ripple.position.y = waterLevel + 0.065
  ripple.rotation.y = model.rotation.y
  const r = scale * (1.15 + 0.12 * sin(2.2 * a))
  ripple.scale.set(r, 1, 1.9 * r)
}

export function herd(t, d, actors, wrap, length) {
  for (const { model, d: mark, move } of actors) {
    const delta = wrap(d - mark + length / 2) - length / 2
    const visible = delta > -370 && delta < 265
    if (!visible && !model.visible) continue
    model.visible = visible
    move(model, t)
  }
}
