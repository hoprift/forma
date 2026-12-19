export function animate(time, d, { wrap, cards, confetti, TAU, tmp, polar, particles, paper }) {
  const pos = wrap(d)
  cards.visible = pos > 3450 && pos < 4180
  confetti.visible = pos > 3740 && pos < 3960
  if (!cards.visible) return
  for (let i = 0; i < 144; i++) {
    const a = (TAU * i) / 144
    const y = 22 + 3.4 * Math.max(0, Math.sin(a * 3 + time * 4)) ** 3
    tmp.position.set(...polar(a, 54, y))
    tmp.rotation.set(0, Math.PI / 2 - a, 0)
    tmp.scale.set(2.2, 1.65, 0.18)
    tmp.updateMatrix()
    cards.setMatrixAt(i, tmp.matrix)
  }
  cards.instanceMatrix.needsUpdate = true
  if (!confetti.visible) return
  for (let i = 0; i < 360; i++) {
    const t = (time * 0.42 + i * 0.618) % 1
    particles[3 * i] = -9 + Math.sin(i * 37.7) * 17 + 2 * Math.sin(i + time * 3)
    particles[3 * i + 1] = 15 * (1 - t * t)
    particles[3 * i + 2] = Math.sin(i * 45.4) * 43 + 12 * t
  }
  paper.attributes.position.needsUpdate = true
}
