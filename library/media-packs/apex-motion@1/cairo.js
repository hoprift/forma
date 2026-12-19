export function cruise(time, nileX) {
  const radius = 34,
    reach = 530,
    turn = Math.PI * radius,
    loop = 2 * (reach + turn)
  let d = (time * 6 + 156) % loop
  const side = d < loop / 2 ? 1 : -1
  d %= loop / 2
  const a = Math.max(0, d - reach) / radius
  const z = side * (Math.min(reach, d) - reach / 2 + radius * Math.sin(a))
  const x = nileX(z) + side * radius * Math.cos(a)
  const slope = 0.128 * Math.cos(z * 0.008) - 0.084 * Math.sin(z * 0.021)
  return { x, z, yaw: Math.atan2(side * (slope * Math.cos(a) - Math.sin(a)), side * Math.cos(a)) }
}

export function river(time, { water, animateRiver, animateGiza, animateDesert, animateCity, boat, cruise, waterLevel }) {
  water(time)
  animateRiver(time)
  animateGiza(time)
  animateDesert(time)
  animateCity(time)
  if (!boat) return
  const { x, z, yaw } = cruise(time)
  boat.position.set(x, waterLevel - 0.8 + 0.07 * Math.sin(time * 1.6), z)
  boat.rotation.set(0.009 * Math.cos(time), yaw, 0.014 * Math.sin(time * 1.3), "YXZ")
}
