export function metro(car, t, train, coach, metroX) {
  const z = ((t * 20 + train * 384 + 788 - coach * 16.5) % 1536) - 768
  car.position.set(metroX, 21.69, z)
}

export function taxi(car, t, { i, j, quarter, straight, bend, PI, sin, cos, x, z, heightAt }) {
  const d = (t * (6 + (i % 4)) + i * 29 + 2 * j * quarter) % (4 * quarter)
  const side = Math.floor(d / quarter),
    u = d % quarter
  const turn = Math.max(0, u - straight) / bend
  const a = (side * PI) / 2
  const along = -26 + bend + Math.min(straight, u) + bend * sin(turn)
  const across = -26 + bend * (1 - cos(turn))
  const X = x + 26 + along * cos(a) - across * sin(a),
    Z = z + 26 + along * sin(a) + across * cos(a)
  const yaw = PI / 2 - a - turn
  const front = heightAt(X + sin(yaw), Z + cos(yaw)),
    rear = heightAt(X - sin(yaw), Z - cos(yaw))
  car.position.set(X, (front + rear) / 2, Z)
  car.rotation.set(Math.atan2(rear - front, 2), yaw, 0, "YXZ")
}

export function crowd(fan, t, { sin, phase, x, y, z, facing, s }) {
  const jump = Math.max(0, sin(phase + t * 5.4)) ** 2
  fan.position.set(x, y + 0.24 * jump, z)
  fan.rotation.set(0, facing, 0.08 * sin(t * 4 + phase), "YXZ")
  fan.scale.setScalar(s)
}

export function pigeon(bird, t, { phase, x, r, sin, y, i, z, cos, PI }) {
  const a = t * 0.49 + phase
  bird.position.set(x + r * sin(a), y + i * 0.41 + sin(a * 2) * 2, z + r * cos(a))
  bird.rotation.set(-0.16 * cos(2 * a), a + PI / 2, 0.27 + 0.13 * sin(t * 4 + i), "YXZ")
  bird.scale.setScalar(1.7)
}

export function felucca(boat, t, { i, PI, side, sin, cos, nileX, waterLevel }) {
  const a = t * 0.012 + (i * 2 * PI) / 3 + side * 0.85,
    z = 272 * sin(a),
    dx = side * (50 + 4.5 * cos(a))
  const slope = 0.128 * cos(z * 0.008) - 0.084 * sin(z * 0.021)
  boat.position.set(nileX(z) + dx, waterLevel - 0.55 + 0.06 * sin(t + i), z)
  boat.rotation.set(0, Math.atan2(slope * 272 * cos(a) - side * 4.5 * sin(a), 272 * cos(a)), 0.055 * sin(t + i), "YXZ")
}
