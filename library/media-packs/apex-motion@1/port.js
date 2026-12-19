export function animate(time, launch) {
  const a = time * 0.13
  launch.position.set(412 + 103 * Math.cos(a), -1.9 + 0.15 * Math.sin(time * 3), -214 + 41 * Math.sin(a))
  launch.rotation.y = Math.atan2(103 * Math.sin(a), -41 * Math.cos(a))
}
