export function animate(t, d, boat, wrap) {
  boat.visible = wrap(d) > 3470 || wrap(d) < 230
  const a = t * 0.115
  boat.position.set(-140 + 89 * Math.sin(a), 0.04 * Math.sin(t * 2), 186 + 9 * Math.cos(a))
  boat.rotation.y = Math.atan2(89 * Math.cos(a), -9 * Math.sin(a))
}
