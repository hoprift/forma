export function animate(t, d, { foam, pods, PI, cos, sin, tmp, drop, sea, racers, courseX, courseZ, heading }) {
  if (foam) foam.count = 0
  for (const [j, group] of pods.entries()) {
    group.visible = Math.abs(d - (j ? 2140 : 294)) < 302
    if (!group.visible) continue
    for (const [i, body] of group.children.entries()) {
      // Two alternating leaps per circuit. Turn underwater beyond the landing.
      const u = t * 0.81 - i * 0.69 + j,
        phase = ((u % PI) + PI) % PI
      const h = 6.9 - i * 0.53,
        x = -30 * cos(u),
        z = 5 * sin(u) + 4 * i - 4
      body.position.set(x, h * sin(phase) - 2.4, z)
      body.visible = body.position.y > -2.1
      body.rotation.set(
        Math.atan2(h * cos(phase), Math.hypot(30 * sin(u), 5 * cos(u))),
        Math.atan2(-30 * sin(u), -5 * cos(u)),
        0.16 * sin(u),
        "YXZ"
      )
      const splashing = Math.abs(body.position.y) < 2.25
      if (!splashing) continue
      tmp.position.set(x, 0, z).applyQuaternion(group.quaternion).add(group.position)
      const px = tmp.position.x,
        pz = tmp.position.z
      for (let n = 0; n < 12; n++) {
        const f = (t * 1.7 + n * 0.618) % 1
        drop(px + cos(n * 2.4) * f * 2.2, sea + f * (1 - f) * (5 + (n % 4)), pz + sin(n * 2.4) * f * 2.2, 0.56 * (1 - f))
      }
    }
  }
  for (const [i, boat] of racers.entries()) {
    boat.visible = Math.abs(d - 1980) < 345
    const u = t * 0.33 + i * 1.17
    boat.position.set(courseX(u), sea + 0.16 * sin(t * 7 + i), courseZ(u))
    if (!boat.visible || !boat.children.length) continue
    boat.rotation.set(0.053 * sin(t * 7 + i), heading(u), 0.31 * cos(u) ** 4, "YXZ")
    for (let n = 0; n < 21; n++) {
      // Evaluate the past trajectory so foam follows the turn.
      const f = (n + ((t * 13) % 1)) / 21,
        v = u - 0.62 * f - 0.076
      const a = heading(v)
      for (const s of [-1, 1]) {
        const w = s * (0.4 + 3.1 * f)
        drop(
          courseX(v) + cos(a) * w,
          sea + 0.13 + sin(n * 7 + t * 11) ** 2 * (1 - f) ** 4 * 1.7,
          courseZ(v) - sin(a) * w,
          1.14 * (1 - f),
          3.7 * (1 - f) + 0.55,
          a
        )
      }
    }
  }
  if (!foam) return
  foam.visible = foam.count > 0
  if (foam.visible) foam.instanceMatrix.needsUpdate = true
}
