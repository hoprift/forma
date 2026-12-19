export function debris(temp, p, o, t, i, T) {
  const seed = i * 7.7 + o.d
  const flight = 0.56 + 0.47 * Math.abs(Math.sin(seed))
  const bounce = t < flight ? t : (t - flight) % 0.36
  const y = 10 * bounce * ((t < flight ? flight : 0.36) - bounce)
  temp.position.set(
    p.x + t * (o.side * 3 + Math.sin(seed) * 5),
    p.y + y,
    p.depth - o.speed * t * (0.66 + 0.31 * Math.cos(seed))
  )
  temp.position.applyQuaternion(o.q).add(o.p)
  temp.quaternion.copy(o.q)
  temp.rotateX(-t * (4 + i))
  temp.rotateZ(t * 6 * Math.sin(seed))
  temp.scale.set(p.w, p.h, p.z).multiplyScalar(1 - T.MathUtils.smoothstep(t, 1, 1.45))
  temp.updateMatrix()
}
export function award(panel, reduced) {
  return panel.animate(
    [
      { opacity: 0, translate: reduced ? "none" : "0 14px" },
      { opacity: 1, translate: "none", offset: 0.12 },
      { opacity: 1, translate: "none", offset: 0.76 },
      { opacity: 0, translate: reduced ? "none" : "0 -9px" },
    ],
    1350
  )
}
