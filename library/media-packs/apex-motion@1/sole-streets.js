export function piazza(time, d, { piazza, wrap, flock, fx, fz, dummy, arms, waving, drops }, state) {
  const distance = piazza.center - wrap(d)
  if (distance < 64 && distance > 0 && !state.near) state.startled = time
  state.near = distance < 64 && distance > 0
  flock.visible = distance < 175 && distance > -145
  if (flock.visible)
    for (let i = 0; i < 14; i++) {
      const age = Math.max(0, time - state.startled - i * 0.035)
      const flight = age < 6 ? (6 * Math.sin((age * Math.PI) / 6)) / Math.PI : 0
      const dir = i * 2.4
      const r = 7.6 + flight * 4
      const x = fx + r * Math.cos(dir),
        z = fz + r * Math.sin(dir)
      const y = 1.56 + flight * (3.6 + (i % 4)) + 0.09 * Math.sin(time * 5 + i)
      const flap = flight ? 0.95 * Math.sin(19 * age + i) : -0.36
      for (const s of [-1, 0, 1]) {
        dummy.position.set(x, y, z)
        dummy.rotation.set(0, -dir - Math.PI / 2, s * flap, "YXZ")
        dummy.translateX(s * (flight ? 0.43 : 0.17))
        if (s) dummy.scale.set(flight ? 0.95 : 0.3, 0.11, 0.44)
        else dummy.scale.set(0.32, 0.33, 0.7)
        dummy.updateMatrix()
        flock.setMatrixAt(i * 3 + s + 1, dummy.matrix)
      }
    }
  dummy.scale.setScalar(1)
  flock.instanceMatrix.needsUpdate = true
  arms.forEach(([x, z, yaw, i], j) => {
    const a = 0.8 * Math.sin(time * (4 + (i % 4)) + i)
    dummy.rotation.set(0, yaw, a, "YXZ")
    dummy.position.set(x, 1.37, z)
    dummy.translateY(0.34)
    dummy.updateMatrix()
    waving.setMatrixAt(j, dummy.matrix)
  })
  waving.instanceMatrix.needsUpdate = true
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 28; j++) {
      const a = (i * Math.PI) / 6,
        t = (j / 28 + time * 0.72) % 1,
        r = 3.55 + 3.46 * t
      dummy.position.set(fx + r * Math.cos(a), 4.34 - 3 * t + 11 * t * (1 - t), fz + r * Math.sin(a))
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(0.24, 0.35, 0.24)
      dummy.updateMatrix()
      drops.setMatrixAt(i * 28 + j, dummy.matrix)
    }
  dummy.scale.setScalar(1)
  drops.instanceMatrix.needsUpdate = true
}
