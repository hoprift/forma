export function animate(time, d, bell, T, length, routes, rotors, ferry) {
  bell.rotation.z = Math.sin(time * 5) * 0.84 * (1 - T.MathUtils.smoothstep(Math.abs((d % length) - 1320), 35, 140))
  for (const { cabin, a, b, s } of routes) cabin.position.lerpVectors(a, b, 0.5 + 0.5 * s * Math.cos(time * 0.12))
  rotors.forEach((m, i) => (m.rotation.z = time * (0.36 + i * 0.04) + i))
  ferry.position.set(415 + 117 * (1 - Math.cos(time * 0.089)), -3 + 0.19 * Math.sin(time * 1.7), -6)
  ferry.rotation.x = 0.021 * Math.sin(time * 1.1)
}
