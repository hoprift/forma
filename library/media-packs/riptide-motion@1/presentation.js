export function idle(t, chest, head, arms, down) {
  const breathe = Math.sin(t * 2.15)
  chest.position.y += 0.006 * breathe
  chest.rotation.y = 0.014 + 0.02 * breathe
  head.rotation.y = 0.36 + 0.12 * Math.sin(t * 0.75)
  for (const { s, a, b, p } of arms) {
    a.rotation.set(-0.19 + 0.03 * breathe, 0, s * 0.27)
    b.position.copy(down).applyQuaternion(a.quaternion).add(a.position)
    b.rotation.set(0.47 + 0.04 * breathe, 0, s * 0.03)
    p.position.copy(down).applyQuaternion(b.quaternion).add(b.position)
    p.rotation.set(0, 0, s * 0.1)
  }
}
export function targetBadge(badge, time, i) {
  badge.rotation.y = time * 2
  badge.position.y = 2.07 + 0.05 * Math.sin(time * 4 + i)
}
export function damage(element, duration, hold) {
  return element.animate([{ opacity: 1 }, { opacity: 1, offset: hold }, { opacity: 0 }], { duration, easing: "ease-out" })
}
export function score(element) {
  return element.animate([{ scale: "1.2" }, { scale: ".96", offset: 0.65 }, { scale: "1" }], {
    duration: 245,
    easing: "ease-out",
  })
}
export function weaponEntry(weapon) {
  return weapon.animate(
    [
      { opacity: 0, translate: "-7% 4%", scale: ".92" },
      { opacity: 1, translate: "0 0", scale: "1" },
    ],
    { duration: 210, easing: "ease-out" }
  )
}
const short = { duration: 185, easing: "ease-out" }
// Keep the hold and fade even when players opt out of movement.
function show(reduced, el, frames, duration) {
  return el.animate(reduced.matches ? frames.map(({ opacity, offset }) => ({ opacity, offset })) : frames, { duration })
}
export function shot(reticle) {
  return reticle.animate([{ transform: "scale(1.48)" }, { transform: "scale(1)" }], short)
}
export function kill(killWave) {
  return killWave.animate(
    [
      { opacity: 0, scale: ".58" },
      { opacity: 0.94, scale: ".86", offset: 0.17 },
      { opacity: 0.48, scale: "1.22", offset: 0.48 },
      { opacity: 0, scale: "1.58" },
    ],
    { duration: 285, easing: "ease-out" }
  )
}
export function marker(reduced, marker, killed, head) {
  return show(
    reduced,
    marker,
    [
      { opacity: 1, transform: "scale(1.42)" },
      { opacity: 1, transform: "scale(.91)", offset: 0.18 },
      { opacity: 1, transform: "scale(1)", offset: 0.36 },
      { opacity: 0, transform: "scale(1.13)" },
    ],
    killed ? 410 : head ? 310 : 205
  )
}
export function burst(burst, killed) {
  return burst.animate(
    [
      { opacity: 0, scale: ".52" },
      { opacity: 1, scale: ".87", offset: 0.27 },
      { opacity: 0, scale: killed ? "1.55" : "1.12" },
    ],
    { duration: killed ? 350 : 215 }
  )
}
export function reward(reduced, reward) {
  return show(
    reduced,
    reward,
    [
      { opacity: 0, transform: "scale(.88) translateY(10px)" },
      { opacity: 1, transform: "scale(1.05)", offset: 0.08 },
      { opacity: 1, transform: "scale(1)", offset: 0.14 },
      { opacity: 1, transform: "scale(1)", offset: 0.78 },
      { opacity: 0, transform: "translateY(-18px)" },
    ],
    1200
  )
}
export function medal(echo, streak, chain, medal, fields) {
  echo.animate(
    [
      { opacity: 1, scale: ".96" },
      { opacity: 0, scale: "1.85" },
    ],
    { duration: 395, easing: "ease-out" }
  )
  if (streak > 1)
    chain.animate(
      [
        { scale: "1.7", rotate: "-9deg" },
        { scale: "1", rotate: "0deg" },
      ],
      { duration: 290, easing: "ease-out" }
    )
  medal.animate([{ transform: "rotate(-30deg) scale(1.6)" }, { transform: "none" }], short)
  fields.count.animate([{ transform: "scale(1.7)", color: "var(--orange)" }, { transform: "none" }], {
    duration: 350,
    easing: "ease-out",
  })
}
export function disc(reduced, bull) {
  return show(
    reduced,
    bull,
    [
      { opacity: 1, translate: "0 6px" },
      { opacity: 1, translate: "0 0", offset: 0.65 },
      { opacity: 0, translate: "0 -6px" },
    ],
    1100
  )
}
export function flyby(reduced, streak, peak) {
  return show(
    reduced,
    streak,
    [
      { opacity: 0, transform: "translateX(26%) scaleX(.24)" },
      { opacity: peak, offset: 0.24, transform: "translateX(57%) scaleX(.86)" },
      { opacity: peak * 0.8, offset: 0.52, transform: "translateX(104%)" },
      { opacity: 0, transform: "translateX(178%) scaleX(.55)" },
    ],
    175
  )
}
