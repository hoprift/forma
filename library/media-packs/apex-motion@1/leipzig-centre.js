export function arc(t, p, first, n, index, x, z, sin, cos) {
  for (let i = 0; i <= n; i++) {
    const u = i / n,
      wave = t * 3.4 + index + i * 0.44
    const y = 9.6 - u * 5
    p.setXYZ(first + i * 2, x, y, z)
    p.setXYZ(first + i * 2 + 1, x + 1.25 + 0.52 * sin(wave), y + 0.23 * cos(wave), z + 2.55 + 0.24 * cos(wave))
  }
}

export function jet(t, p, first, n, { sin, i, PI, fountainX, dx, reach, fountainZ, dz, axis }) {
  const height = 4.8 + 1.8 * sin(t * 2.35 + (i * PI) / 2)
  for (let j = 0; j <= n; j++) {
    const u = j / n,
      r = 0.135 + 0.042 * sin(j - t * 15)
    const x = fountainX + dx * (9.7 + (reach * 22 - 9.7) * u)
    const z = fountainZ + dz * (9.7 + (reach * 14 - 9.7) * u)
    const y = 4.73 - 3.85 * u + height * 4 * u * (1 - u)
    if (axis) {
      p.setXYZ(first + 2 * j, x, y + r, z)
      p.setXYZ(first + 2 * j + 1, x, y - r, z)
    } else {
      p.setXYZ(first + 2 * j, x + r * dz, y, z - r * dx)
      p.setXYZ(first + 2 * j + 1, x - r * dz, y, z + r * dx)
    }
  }
}
