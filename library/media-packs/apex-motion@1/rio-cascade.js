export function animate(t, time, dots, tmp, riverY, riverZ, spray) {
  time.value = t
  dots.forEach(([phase, z, size], i) => {
    const a = (t * 0.69 + phase) % 1
    const x = 1024 - a * 8 + Math.sin(z * 12)
    tmp.position.set(x, riverY(x) + size * 7 * a * (1 - a), riverZ(x) + z)
    tmp.scale.set(2 * size, size * (1 - a), size)
    tmp.updateMatrix()
    spray.setMatrixAt(i, tmp.matrix)
  })
  spray.instanceMatrix.needsUpdate = true
}
