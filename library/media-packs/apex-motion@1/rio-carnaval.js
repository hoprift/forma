export function dancer(t, mesh, float) {
  mesh.rotation.z = Math.sin(t * (float ? 2 : 6)) * (float ? 0.018 : 0.11)
  mesh.position.y = Math.abs(Math.sin(t * 5)) * (float ? 0.02 : 0.14)
}

export function parade(t, d, batches, tmp) {
  for (const { meshes, actors, float, scale } of batches) {
    for (const mesh of meshes) {
      mesh.count = 0
      mesh.visible = false
    }
    if (!(d > 3530 && d < 4670)) continue
    tmp.scale.setScalar(scale)
    actors.forEach(({ p, q, side, phase, d: meter }) => {
      const distance = Math.abs(d - meter)
      const mesh = meshes[distance < 55 ? 0 : distance < 155 ? 1 : 2] ?? meshes[0]
      const beat = 5 * t + phase
      tmp.position.copy(p)
      tmp.quaternion.copy(q)
      tmp.translateZ(3 * Math.sin(0.53 * t) + 0.18 * Math.cos(beat))
      tmp.translateY(float ? 0 : 0.15 * Math.abs(Math.sin(beat)))
      tmp.rotateY(-side * 1.28 + (float ? 0 : 0.32 * Math.sin(beat)))
      tmp.rotateZ(Math.cos(beat) * (float ? 0.013 : 0.12))
      tmp.updateMatrix()
      mesh.setMatrixAt(mesh.count++, tmp.matrix)
    })
    for (const mesh of meshes)
      if (mesh.count) {
        mesh.visible = true
        mesh.instanceMatrix.needsUpdate = true
      }
  }
}
