export function animate(t, { right, left, cars, cabin, cabins, y, slope, parts, dummy, mesh }) {
  const span = right - left
  for (let j = 0; j < cars; j++) {
    const u = ((t * 8) / span + (j * 2) / cars) % 2,
      x = left + span * (1 - Math.abs(1 - u))
    const z = (u < 1 ? 1 : -1) * 3 * Math.min(1, (x - left) * 0.3, (right - x) * 0.3)
    if (cabin) {
      // Keep the roller axle on the cable and the original floor clearance.
      cabins[j].position.set(x, y + slope * x - 5.635, z)
      continue
    }
    parts.forEach(([, dx, dy, dz, w, h, l], k) => {
      dummy.position.set(x + dx, y + slope * x + dy, z + dz)
      dummy.scale.set(w, h, l)
      dummy.updateMatrix()
      mesh.setMatrixAt(j * parts.length + k, dummy.matrix)
    })
  }
  if (mesh) mesh.instanceMatrix.needsUpdate = true
}
