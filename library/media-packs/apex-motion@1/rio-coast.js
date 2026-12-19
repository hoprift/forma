export function surf(time, crests, tide) {
  return crests.forEach((wave, j) => {
    tide.value = time
    const t = (time * 0.12 + j / 3) % 1
    wave.position.x = -16 + 18 * t
    wave.material.opacity = 0.93 * Math.sin(t * Math.PI)
  })
}

export function gondolas(time, cabins, position) {
  return cabins.forEach((cabin, j) => {
    const side = j * 2 - 1,
      t = 0.5 + side * 0.495 * Math.sin(time * 0.15)
    cabin.position.copy(position(t, side))
  })
}
