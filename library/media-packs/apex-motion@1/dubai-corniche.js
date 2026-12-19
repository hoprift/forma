export function cheer(fan, t, p, i, angle) {
  fan.position.set(p.x, p.y - 0.08 + 0.24 * Math.max(0, Math.sin(t * 5 + i)) ** 2, p.z)
  fan.rotation.set(0, angle - 1.42, 0.09 * Math.sin(t * 3 + i), "YXZ")
}

export function jet(jet, t, i, p, angle) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.7 - i * 0.59)
  const height = 2.2 + (0.6 + 0.4 * Math.cos(i * 0.7 + t)) * pulse * 7.5
  jet.position.set(p.x, -2.05 - 0.56 * height, p.z)
  jet.rotation.y = angle
  jet.scale.set(1.35, height, 1.35)
}

export function bird(bird, t, i) {
  const a = t * 0.46 + i * 0.18,
    r = 22 + 3 * (i % 3)
  bird.position.set(269 + r * Math.sin(a), 10 + i * 0.48 + 2 * Math.cos(a * 2), 378 + r * Math.cos(a))
  bird.rotation.set(-0.14 * Math.sin(a * 2), a + Math.PI / 2, 0.27 * Math.sin(4 * t + i), "YXZ")
  bird.scale.setScalar(1.7)
}
