export function landscapeSteps(i: { size: number; kind: string; seed: number }) {
    const d = i.size * 0.38,
        river = i.kind === "river",
        coast = i.kind === "coast"
    const ops: { op: string; a: Record<string, unknown> }[] = [
        {
            op: "terrain_generate",
            a: {
                preset: river ? "valley" : coast ? "coastline" : "alpine",
                seed: i.seed,
                size: i.size,
                biome: true,
                auto: true,
                erosion: { thermal: 12, hydraulic: 1500 },
                ...(coast ? { coast: "w", water: 0 } : {}),
            },
        },
    ]
    if (river)
        ops.push({
            op: "terrain_water",
            a: {
                river: {
                    points: [
                        [-d, -d],
                        [-d * 0.1, 0],
                        [d * 0.25, d * 0.55],
                        [d, d],
                    ],
                    width: 5,
                    depth: 1.5,
                },
            },
        })
    else ops.push({ op: "terrain_stamp", a: { stamp: "cliff", at: [-d * 0.4, d * 0.4], radius: d * 0.4, height: coast ? 6 : 15 } })
    return ops
}
