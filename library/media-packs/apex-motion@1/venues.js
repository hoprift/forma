export function swing(t, rig, g, i) {
  rig.quaternion.copy(g.quaternion)
  rig.rotateZ(0.24 * Math.sin(t * 3 + i))
}

export function metro(t, metro, i, car, place, extra) {
  const d = metro + 193 - ((t * 19 + 270 - i * 10.8) % 270)
  car.visible = d > metro + 5 && d < metro + 174
  place(car, d, 13 + extra)
}
