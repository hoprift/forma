export function animate(time, fans) {
  for (const { fan, y, phase } of fans) {
    fan.position.y = y + 0.21 * Math.max(0, Math.sin(time * 5 + phase)) ** 2
    fan.rotation.z = 0.075 * Math.sin(time * 4 + phase)
  }
}
