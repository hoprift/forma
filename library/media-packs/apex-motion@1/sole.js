export function cableCar(dt, d, camera, detail, city, cabin, a, b, state) {
  detail(camera)
  state.time += dt
  city(state.time, d)
  cabin.position.lerpVectors(a, b, 0.5 - 0.49 * Math.cos(state.time * 0.15))
}
