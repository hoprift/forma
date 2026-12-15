import React from "react"
import { part, type Asset } from "./catalog"
type Part = NonNullable<Asset["parts"]>[number]
export function Modifiers({ p, edit }: { p: Part; edit: (v: Partial<Part>) => void }) {
    const pipe = p.type === "pipe" || p.type === "link"
    const profile = p.type === "lathe" || p.type === "extrude"
    const field = pipe ? "path" : "profile"
    const points = pipe
        ? p.type === "pipe"
            ? [
                  [0, 0, 0],
                  [0, 1, 0],
                  [1, 1, 0],
              ]
            : [
                  [0, 0, 0],
                  [1, 1, 0],
              ]
        : p.type === "lathe"
          ? [
                [0.3, 0],
                [0.5, 0.4],
                [0.2, 1],
            ]
          : [
                [-0.5, 0],
                [0, 1],
                [0.5, 0],
            ]
    return (
        <>
            <div className="xyz">
                <label>
                    Copies
                    <input
                        aria-label="Copies"
                        type="number"
                        min={1}
                        max={24}
                        value={p.repeat ?? 1}
                        onChange={(e) => edit({ repeat: Math.min(24, Math.max(1, Math.floor(+e.target.value))) })}
                    />
                </label>
                <button className={p.radial ? "active" : ""} onClick={() => edit({ radial: !p.radial })}>
                    Radial
                </button>
                <button className={p.mirror ? "active" : ""} onClick={() => edit({ mirror: !p.mirror })}>
                    Mirror
                </button>
            </div>
            {!p.radial && (p.repeat ?? 1) > 1 && (
                <>
                    Step · X Y Z
                    <div className="xyz">
                        {(p.step ?? [1.2, 0, 0]).map((v, i) => (
                            <input
                                key={i}
                                type="number"
                                step=".1"
                                value={v}
                                onChange={(e) => {
                                    const step: [number, number, number] = [...(p.step ?? ([1.2, 0, 0] as const))]
                                    step[i] = Math.max(-500, Math.min(500, +e.target.value))
                                    edit({ step })
                                }}
                            />
                        ))}
                    </div>
                </>
            )}
            {(pipe || p.type === "bevel") && (
                <label>
                    Radius
                    <input type="range" min=".01" max="1" step=".01" value={p.radius ?? 0.08} onChange={(e) => edit({ radius: +e.target.value })} />
                </label>
            )}
            {(pipe || profile) && (
                <>
                    {field} · JSON
                    <textarea
                        key={JSON.stringify(p[field])}
                        defaultValue={JSON.stringify(p[field] ?? points)}
                        onBlur={(e) => {
                            try {
                                const parsed = part.parse({ ...p, [field]: JSON.parse(e.target.value) })
                                edit(parsed)
                            } catch {
                                e.target.value = JSON.stringify(p[field] ?? points)
                                alert("Invalid coordinates. Previous points restored.")
                            }
                        }}
                    />
                </>
            )}
        </>
    )
}
