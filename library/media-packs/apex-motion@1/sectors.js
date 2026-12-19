export function trolley(t, trolley, i) {
  return (trolley.position.x = 7 * Math.sin(t + i))
}

export function crane(t, crane, g, T, i) {
  return crane.position.copy(g.position).add(new T.Vector3(7 * Math.sin(t + i), 8.6, 0).applyQuaternion(g.quaternion))
}

export function piston(t, piston, g, T, i) {
  return piston.position
    .copy(g.position)
    .add(new T.Vector3(0, 7 + 2.35 * Math.sin(2.4 * t + i), 0).applyQuaternion(g.quaternion))
}

export function pickups(t, driver, anim, rings, pickup, wrap) {
  for (const move of anim) move(t, driver)
  rings.forEach(({ ring, spark }, i) => {
    const { x, d } = pickup(i, driver?.lapTimes?.length || 0)
    ring.position.x = spark.position.x = x
    spark.rotation.y = t * 3
    spark.position.y = 1.38 + 0.23 * Math.sin(t * 4 + i)
    ring.visible = spark.visible = !driver || wrap(driver.distance) < d
  })
}
