export function animate(time, waves, t, arms) {
  waves.forEach(([x, y, z, a], i) => {
    t.position.set(x, y, z)
    t.rotation.set(0.16, a, -0.55 + 0.47 * Math.sin(time * 4 + i), "YXZ")
    t.updateMatrix()
    arms.setMatrixAt(i, t.matrix)
  })
  arms.instanceMatrix.needsUpdate = true
}
