export function railway(t, cars) {
  return cars.forEach((car, i) => {
    const x = ((t * 25 + 460 - i * 17 + 10) % 460) - 150
    car.position.x = x
    car.visible = Math.abs(x) < 164
  })
}

export function balloon(t, g, x, h, d) {
  return g.position.set(x + 14 * Math.sin(t * 0.12), h + 3 * Math.sin(t * 0.45 + d), 0)
}
