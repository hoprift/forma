export function animate(time, plumes, dummy, steam) {
  plumes.forEach(([x, y, z], i) => {
    for (let j = 0; j < 7; j++) {
      const a = (time * 0.19 + i * 0.23 + j / 7) % 1
      dummy.position.set(x + 21 * a * a, y + 21 * a, z + Math.sin(7 * a + i) * 3)
      const w = 4.4 * (1 - a ** 6)
      dummy.scale.set(w * 1.35, w, w)
      dummy.updateMatrix()
      steam.setMatrixAt(i * 7 + j, dummy.matrix)
    }
  })
  steam.instanceMatrix.needsUpdate = true
}
