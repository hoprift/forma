export function windmill(dt, d, camera, draw, rotors) {
  draw(camera)
  for (const r of rotors) r.rotation.z += dt * 0.84
}
