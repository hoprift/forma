export function clock(t, mat) {
  return (mat.uniforms.time.value = t)
}

export function strip(time, d, animate, updateStrip, point, pools) {
  animate(time)
  updateStrip(time, d)
  const eye = point(d).p
  for (const [center, pos] of pools) {
    if (center.distanceToSquared(eye) > 460 ** 2) continue
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 12,
        r = i < 24 ? 10 : 17
      const h = (i < 24 ? 18 : 9) * (1 + 0.5 * Math.sin(2 * time + 3 * a))
      for (let j = 0; j < 32; j++) {
        const t = (j / 32 + time * 0.72) % 1,
          rho = r + (i < 24 ? -6 : 4) * t
        pos.setXYZ(32 * i + j, Math.cos(a) * rho, 1.7 + 4 * h * t * (1 - t), Math.sin(a) * rho)
      }
    }
    pos.needsUpdate = true
  }
}

export function train(time, d, { train, point, cab, movie, spray, length, jets, dots }) {
  train.position.set(340, 37, 20 + 495 * Math.cos(time * 0.085))
  const phase = time * 0.29
  const drive = point(3139 + 39 * Math.sin(phase), 32.7 + 2.6 * Math.cos(phase))
  cab.position.copy(drive.p)
  cab.rotation.y = drive.angle + Math.atan2(2.6 * Math.sin(phase), 39 * Math.cos(phase))
  movie.material.uniforms.clock.value = time
  spray.visible = Math.abs((d % length) - 2550) < 415
  if (!spray.visible) return
  const rise = Math.max(0, 1 - Math.abs((d % length) - 2535) / 88)
  jets.forEach(({ root, phase, s }, i) => {
    const h = 4 + 7 * (1 + Math.sin(phase + time * 2.83)) + rise * 9
    for (let j = 0; j < 18; j++) {
      const u = (j / 18 + time * 0.63) % 1
      dots.setXYZ(i * 18 + j, root.x - u * s * 1.6, root.y + 4 * h * u * (1 - u), root.z + u * s * 3.6)
    }
  })
  dots.needsUpdate = true
}
