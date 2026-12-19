export function pods(time, pods, ferries) {
  pods.forEach((pod, i) => {
    pod.position.x = ferries[i][0] + 9.8 * Math.sin(time * 0.82 + i * 1.38)
  })
}

export function ferries(time, ferries, parts, obj, mesh) {
  ferries.forEach(([x, y, z], i) => {
    const offset = 9.8 * Math.sin(time * 0.82 + i * 1.38)
    parts.forEach(([, dx, dy, dz, w, h, l], k) => {
      obj.position.set(x + offset + dx, y + dy, z + dz)
      obj.scale.set(w, h, l)
      obj.updateMatrix()
      mesh.setMatrixAt(i * parts.length + k, obj.matrix)
    })
  })
  mesh.instanceMatrix.needsUpdate = true
}
