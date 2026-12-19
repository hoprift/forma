export function animate(time, d, { wrap, fountain, jet, jets, basinY, streamY, peak, m }) {
  const u = wrap(d)
  const visible = u > 575 && u < 1290
  if (fountain) fountain.visible = visible
  if (!visible && !jet) return
  jets.forEach((v, i) => {
    const h = 0.7 + 1.7 * (1 + Math.sin(time * 3.7 - i * 0.59))
    if (jet) {
      const weight = visible ? (h + 0.62 - basinY - streamY) / (peak - streamY) : 0
      for (const { object } of v.levels) object.morphTargetInfluences[0] = weight
      return
    }
    m.position.copy(v)
    m.position.y += 0.62 + h / 2
    m.scale.set(1, h, 1)
    m.updateMatrix()
    fountain.setMatrixAt(i, m.matrix)
  })
  if (fountain) fountain.instanceMatrix.needsUpdate = true
}
