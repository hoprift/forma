export function tram(t, fleet, T) {
  for (const { tram, x, s, start } of fleet)
    tram.position.set(x, 0, T.MathUtils.euclideanModulo(start + s * t * 13 + 600, 1200) - 600)
}

export function cheer(t, moving, shirt, x, y, z, phase) {
  return moving(shirt, x + 0.56, y + 1.8, z, 0.23, 1, 0.26, 0, -0.55 + 0.53 * Math.sin(5 * t + phase))
}

export function fountain(t, x, r, z, moving, ivory) {
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8,
      h = 3 + 2 * Math.sin(t * 2 + a * 3)
    const u = x + Math.sin(a) * r * 0.69,
      v = z + Math.cos(a) * r * 0.69
    moving(0x86eaff, u, 1 + h / 2, v, 0.24, h, 0.24)
    moving(ivory, u, 1.2 + h, v, 0.36, 0.38, 0.36)
  }
  const jet = 6 + 3 * Math.sin(t * 2)
  moving(0x95edff, x, 5 + jet / 2, z, 0.62, jet, 0.62)
}

export function parade(t, coaches, railX, moving, ivory, glass) {
  const mid = -411 + 118 * Math.sin(t * 0.25)
  for (let i = -2; i <= 2; i++) {
    const z = mid + i * 19
    if (coaches[i + 2]) {
      coaches[i + 2].position.set(railX, 12, z)
      continue
    }
    moving(0xe13f2e, railX, 14, z, 3.9, 3.7, 18.75)
    moving(ivory, railX, 15.95, z, 4, 0.32, 18.85)
    moving(ivory, railX, 12.9, z, 4, 0.29, 18.85)
    for (let k = -3; k <= 3; k++) moving(glass, railX, 14.6, z + k * 2.36, 4, 1.46, 2.12)
  }
}
