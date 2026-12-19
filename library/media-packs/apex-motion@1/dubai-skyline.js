export function spotlights(time, spots, rig, parts, matrix, updatePrefix) {
  spots.forEach(({ frame, phase }, i) => {
    const beat = 6 * time + phase
    rig.root.rotation.z = 0.12 * Math.sin(beat * 0.5)
    rig.root.position.y = 0.07 + 0.18 * Math.max(0, Math.cos(beat))
    rig.joints.left.rotation.z = 0.95 * Math.sin(beat - 0.8)
    rig.joints.right.rotation.z = -0.95 * Math.sin(beat + 0.8)
    rig.root.updateMatrixWorld(true)
    for (const { node, batch } of parts) batch.setMatrixAt(i, matrix.multiplyMatrices(frame, node.matrixWorld))
  })
  for (const { batch } of parts) {
    updatePrefix(batch.instanceMatrix, spots.length)
    // Reserve room for the dancers to jump and wave after the first frame.
    if (!batch.boundingSphere) {
      batch.computeBoundingSphere()
      batch.boundingSphere.radius += 3
    }
  }
}

export function flight(time, plane) {
  const a = time * 0.31 + 0.36
  plane.root.position.set(524 + 64 * Math.sin(a), 80 + 7 * Math.sin(2 * a), -344 - 55 * Math.cos(a))
  plane.root.rotation.set(
    -0.19 * Math.cos(2 * a),
    Math.atan2(64 * Math.cos(a), 55 * Math.sin(a)),
    -0.48 + 0.12 * Math.sin(a),
    "YXZ"
  )
  plane.joints.rotor.rotation.z = time * 42
}

export function balloon(time, i, balloon, x, y, z) {
  const a = time * 0.26 + i * 2
  balloon.position.set(x + 4 * Math.sin(a), y + 3 * Math.sin(a * 0.7), z + 6 * Math.cos(a))
  balloon.rotation.set(0.03 * Math.sin(a), 0.18 * time + i, 0.045 * Math.cos(a))
}
