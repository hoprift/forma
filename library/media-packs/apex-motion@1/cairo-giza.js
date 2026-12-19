export function animate(time, { rovers, excursion, half, heightAt, sin, cos, balloons }) {
  rovers.forEach((car, i) => {
    if (!car) return
    const { x, z, yaw } = excursion(time * 7 + (i * 2 * half) / 3)
    const rise = heightAt(x + sin(yaw), z + cos(yaw)) - heightAt(x - sin(yaw), z - cos(yaw))
    car.position.set(x, heightAt(x, z), z)
    car.rotation.set(-Math.atan2(rise, 2), yaw, 0, "YXZ")
  })
  balloons.forEach(({ mesh, x, y, z }, i) => {
    if (!mesh) return
    mesh.position.set(x + sin(time * 0.023 + i) * 31, y + sin(time * 0.093 + i) * 5, z + cos(time * 0.034 + i) * 22)
    mesh.rotation.set(0.022 * sin(time * 0.27 + i), time * 0.045 + i, 0.019 * cos(time * 0.33 + i), "YXZ")
  })
}
