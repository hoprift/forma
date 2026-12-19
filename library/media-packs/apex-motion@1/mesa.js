export function animate(t, x, cage, floor, actor, line) {
  const y = 13 + 10 * Math.sin(t * 0.57 + x)
  cage.position.y = floor + y - (actor ? 1.76 : 0)
  line.position.y = floor + (26 + y) / 2
  line.scale.y = 26 - y
}
