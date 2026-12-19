export function animate(t, tails) {
  return tails.forEach((tail, i) => (tail.rotation.z = 0.27 * Math.sin(3 * t + i)))
}
