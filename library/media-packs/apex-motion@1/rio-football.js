export function feet(i, t, homes) {
  const [x, z] = homes[i]
  return [x + Math.sin(2 * t + i) * 0.76, z + 0.58 * Math.sin(3 * t + i)]
}

export function pass(t, { feet, ball, tmp, kids, T, blue, yellow, white, skin }, state) {
  const beat = t / 1.5,
    pass = Math.floor(beat),
    f = beat - pass,
    i = pass % 4
  const [x, z] = feet(i, 1.5 * pass),
    [X, Z] = feet((i + 1) % 4, 1.5 * (pass + 1))
  ball.position.set(x + (X - x) * f, 0.17 + 2.5 * f * (1 - f), z + (Z - z) * f)
  ball.rotation.set(t * 6, 0, t * 8)
  let n = 0
  for (let k = 0; k < 4; k++) {
    const [px, pz] = feet(k, t),
      a = Math.atan2(-px, -pz)
    const sn = Math.sin(a),
      cs = Math.cos(a),
      bob = 0.035 * Math.cos(16 * t + k)
    function limb(color, u, y, v, w, h, d, angle = 0) {
      tmp.position.set(px + u * cs + v * sn, y + bob, pz - u * sn + v * cs)
      tmp.scale.set(w, h, d)
      tmp.rotation.set(angle, a, 0, "YXZ")
      tmp.updateMatrix()
      if (!state.initialized) kids.setColorAt(n, new T.Color(color))
      kids.setMatrixAt(n++, tmp.matrix)
    }
    const jersey = k % 2 ? blue : yellow
    limb(jersey, 0, 0.93, 0, 0.48, 0.54, 0.31)
    limb(k % 2 ? white : blue, 0, 0.61, 0, 0.47, 0.19, 0.3)
    limb(skin[k], 0, 1.37, 0, 0.39, 0.39, 0.39)
    limb(k === 3 ? 0x5b3325 : 0x291e28, 0, 1.57, -0.03, 0.44, 0.17, 0.41)
    for (const s of [-1, 1]) {
      const swing = 0.45 * Math.sin(8 * t + k) * s
      const kick = k === i && s === 1 ? 1.12 * Math.max(0, 1 - f * 4) : 0
      limb(jersey, s * 0.31, 1, 0, 0.14, 0.23, 0.21, swing)
      limb(skin[k], s * 0.31, 0.81, -0.19 * Math.sin(swing), 0.13, 0.25, 0.16, swing)
      limb(skin[k], s * 0.13, 0.34, 0.15 * Math.sin(swing + kick), 0.16, 0.45, 0.18, -swing - kick)
      limb(
        white,
        s * 0.13,
        0.105 + 0.38 * (1 - Math.cos(swing + kick)),
        0.07 + 0.38 * Math.sin(swing + kick),
        0.17,
        0.13,
        0.29,
        -swing - kick
      )
    }
  }
  kids.instanceMatrix.needsUpdate = true
  state.initialized = true
}
