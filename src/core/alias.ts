/**
 * Asset aliases: unique, human readable names in addition to UUIDs ("sole-scooter", "rio-crate").
 *
 * An alias lives in the asset's management metadata (library/meta/<uuid>.json), never in a revision file, so setting
 * or renaming it creates no revision. Aliases and cluster IDs share one namespace and may not shadow preset kinds,
 * UUIDs or the revision keywords. Anywhere a reference is accepted, "alias", "alias@3" and "alias@approved" work like
 * the UUID forms. Stored documents (scenes, clusters) keep UUIDs, so renaming an alias never breaks them.
 */
import { z } from "zod"

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const ALIAS_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
export const RESERVED = ["approved", "latest", "assembly", "custom", "preset", "scene", "cluster"]
export const isUuid = (s: string) => UUID_RE.test(s)

export const aliasSchema = z
    .string()
    .min(2)
    .max(48)
    .regex(ALIAS_RE, "Alias: lowercase letters, digits and single hyphens, starting with a letter (e.g. sole-scooter)")
    .refine((s) => !isUuid(s), "An alias cannot look like a UUID")

/** Why a name cannot be used as alias (undefined = fine). taken: name of a preset kind or another alias owner. */
export function aliasProblem(alias: string, presetKinds: readonly string[]): string | undefined {
    const parsed = aliasSchema.safeParse(alias)
    if (!parsed.success) return parsed.error.issues[0]?.message ?? "Invalid alias"
    if (RESERVED.includes(alias)) return '"' + alias + '" is reserved'
    if (presetKinds.includes(alias)) return '"' + alias + '" is a preset ID'
    return undefined
}

/** Suggest an alias from a display name: "Sole Scooter" -> "sole-scooter". */
export function suggestAlias(name: string) {
    const s = name
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/ß/g, "ss")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .replace(/^([0-9])/, "a-$1")
        .slice(0, 48)
        .replace(/-+$/, "")
    return s.length >= 2 ? s : "asset-" + s
}

export type AliasLookup = (name: string) => string | undefined
/** "alias@3" -> "<uuid>@3". Unknown names, presets and UUIDs come back unchanged. */
export function expandRef(ref: string, lookup: AliasLookup): string {
    const at = ref.indexOf("@")
    const head = (at < 0 ? ref : ref.slice(0, at)).trim()
    if (isUuid(head) || !ALIAS_RE.test(head)) return ref
    const id = lookup(head)
    return id ? id + (at < 0 ? "" : ref.slice(at)) : ref
}
