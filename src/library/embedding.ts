const concepts = [
    "seat chair stool sofa bank bench sitz stuhl",
    "light lamp lantern laterne licht leuchte",
    "pallet box crate cargo kiste box container",
    "vehicle scooter car truck auto roller",
    "plant tree bush baum pflanze palm",
    "structure building haus house wall",
    "maritime dock harbor harbour boat ship hafen schiff",
    "street road asphalt straße strasse",
    "food market fruit shop obst markt",
    "barrel drum fass",
    "metal steel eisen stahl",
    "wood timber holz",
]
export function vector(s: string) {
    const words = s.toLowerCase().split(/[^\p{L}0-9]+/u)
    const v = Array(256).fill(0) as number[]
    for (const word of words) {
        if (!word) continue
        for (const [j, g] of concepts.entries()) if (g.split(" ").some((t) => word === t || (t.length >= 4 && word.includes(t)))) v[j] += 3
        let h = 0
        for (const c of word) h = (31 * h + c.charCodeAt(0)) >>> 0
        v[32 + (h % 224)]++
    }
    return v
}
export const similarity = (a: number[], b: number[]) => a.reduce((s, n, j) => s + n * b[j], 0) / (Math.hypot(...a) * Math.hypot(...b) || 1)
