export function wind(t, position, light) {
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      v = -position.getY(i),
      phase = 11 * x + v * 1.6 - t * 2.7
    const shade = 0.91 + 0.12 * Math.cos(phase)
    position.setZ(i, v * (0.073 * Math.sin(phase) + 0.093 * Math.sin(3 * x + t * 2)))
    light.setXYZ(i, shade, shade, shade)
  }
  position.needsUpdate = light.needsUpdate = true
}

export function traffic(t, { i, k, l, arc, r, body, x, yaw, z }) {
  const d = (t * (7 + i) + (k * (l + arc)) / 2) % (2 * (l + arc)),
    s = d < l + arc ? 1 : -1
  const pos = d % (l + arc),
    a = Math.max(0, (pos - l) / r)
  const u = s * r * Math.cos(a),
    v = 11 + (s > 0 ? 1 : 0) * l + s * (Math.min(pos, l) - l + r * Math.sin(a))
  body.position.set(x + u * Math.cos(yaw) + v * Math.sin(yaw), -0.35, z + v * Math.cos(yaw) - u * Math.sin(yaw))
  body.rotation.y = yaw + (s > 0 ? 0 : Math.PI) - a
}
