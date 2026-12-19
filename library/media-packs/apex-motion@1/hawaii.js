export function boats(time, boats) {
  boats.forEach((boat, i) => {
    const phase = time * 1.6 + i * 2.7
    boat.position.y = -2.3 + 0.17 * Math.sin(phase)
    boat.rotation.set(0.04 * Math.sin(phase), 0.06 * Math.cos(phase), 0.07 * Math.cos(phase))
  })
}

export function fleet(time, dummy, sizes, flotilla) {
  for (let i = 0; i < 14; i++) {
    const phase = time * 1.6 + i * 2.7
    for (let k = 0; k < 3; k++) {
      dummy.position.set(
        -78 - 14 * (i % 2) + (k === 1 ? 2.16 : k === 2 ? 1 : 0),
        -1.74 + 0.17 * Math.sin(phase) + (k === 2 ? 0.29 : 0),
        31 + 26 * Math.floor(i / 2)
      )
      dummy.rotation.set(0.04 * Math.sin(phase), 0.06 * Math.cos(phase), 0.07 * Math.cos(phase))
      dummy.scale.set(...sizes[k])
      dummy.updateMatrix()
      flotilla.setMatrixAt(i * 3 + k, dummy.matrix)
    }
  }
  flotilla.instanceMatrix.needsUpdate = true
}
