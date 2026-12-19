export function animate(time, d, groups, length, forward, ahead, T) {
  for (const { members, flock, path, speed, meter } of groups) {
    const delta = Math.abs(d - meter)
    flock.visible = delta < 490 || delta > length - 490
    if (!flock.visible) continue
    members.forEach((bird, i) => {
      const t = time + i * 0.49 + meter * 0.074
      const u = (t * speed) % 1
      path.getPointAt(u, bird.position)
      path.getTangentAt(u, forward)
      path.getTangentAt((u + 0.014) % 1, ahead)
      const bank = T.MathUtils.clamp((ahead.x * forward.z - ahead.z * forward.x) * 2.1, -0.72, 0.72)
      bird.position.y += Math.sin(t * 1.73 + i) * 0.57
      bird.position.x += forward.z * (i - 1.5) * 1.19
      bird.position.z -= forward.x * (i - 1.5) * 1.19
      bird.rotation.set(Math.asin(forward.y), Math.atan2(-forward.x, -forward.z), bank, "YXZ")
      bird.userData.update(t)
    })
  }
}
