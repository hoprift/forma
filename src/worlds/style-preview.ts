import * as T from "three"
import { environmentProfile, shadeLandscape, shadeFoliage } from "@kern/runtime"
import { createGrading } from "../grading"
import { createLagoon } from "../lagoon-preview"
import type { EnvironmentRig, SceneContent } from "../scenes/engine"
import type { TerrainScene } from "../terrain/scene"
import type { EnvironmentStyle } from "./schema"

export type PreviewQuality = "low" | "medium" | "high" | "ultra"

// The editor previews noon, with fixed weather. Slider edits update uniforms, never the asset cache.
export function stylePreview(scene: T.Scene, renderer: T.WebGLRenderer, rig: EnvironmentRig, terrain: TerrainScene, props: SceneContent) {
    const grade = createGrading(renderer)
    const water = terrain.terrain?.water.sea
    // Games with a moving tide omit the static ocean from the exported meshes.
    const level = water?.level ?? 0
    const lagoon = terrain.terrain ? createLagoon(scene, terrain.state.data, level) : undefined
    const sunDir = new T.Vector3(0, 1, -.56).normalize()
    const fog = new T.FogExp2(0xc9f6fc, .0058)
    const { sun, hemi, fill } = rig
    const old = { tone: renderer.toneMapping, exposure: renderer.toneMappingExposure, shadows: renderer.shadowMap.enabled,
        type: renderer.shadowMap.type, size: sun.shadow.mapSize.x }
    renderer.toneMapping = T.NoToneMapping
    renderer.toneMappingExposure = 1
    renderer.shadowMap.type = T.PCFShadowMap
    scene.fog = fog
    fill.visible = false
    if (lagoon) {
        lagoon.sky.raycast = lagoon.sea.raycast = () => {}
        lagoon.u.sunDirection.value.copy(sunDir)
    }
    const settings = { value: new T.Vector4() }
    const breeze = new T.Vector2()
    const foliage = { value: 1 }
    const releases: (() => void)[] = []
    function patch(mat: T.Material, name: string, hook: (s: Parameters<T.Material["onBeforeCompile"]>[0]) => void) {
        const previous = mat.onBeforeCompile, key = mat.customProgramCacheKey, base = key.call(mat)
        mat.onBeforeCompile = function(s, gl) { previous.call(this, s, gl); hook(s) }
        mat.customProgramCacheKey = () => base + name
        mat.needsUpdate = true
        releases.push(() => {
            mat.onBeforeCompile = previous
            mat.customProgramCacheKey = key
            mat.needsUpdate = true
        })
    }
    if (terrain.terrain) patch(terrain.surfaceMaterial, "-land", s => shadeLandscape(s, settings))
    const seen = new Set<T.Material>()
    for (const content of [props, terrain.foliage]) for (const asset of content.cache.map.values()) {
        if (!/palm|tree|shrub|plant|agave|broadleaf|cypress|acacia|bush|lime|grass|fern|mangrove/i.test(asset.name)) continue
        for (const mesh of asset.lods) {
            const mat = mesh.material as T.Material
            if (seen.has(mat)) continue
            seen.add(mat)
            patch(mat, "-leaves", s => shadeFoliage(s, breeze, foliage))
        }
    }
    function shadowSize(size: number) {
        if (sun.shadow.mapSize.x === size) return
        sun.shadow.map?.dispose()
        sun.shadow.map = null
        sun.shadow.mapSize.setScalar(size)
    }
    let profile = environmentProfile()
    return {
        apply(style: EnvironmentStyle, quality: PreviewQuality, dynamicSea: boolean) {
            const p = profile = environmentProfile(style, quality)
            grade.applyProfile(p)
            settings.value.set(water?.enabled || dynamicSea ? level : -100000, p.preset === "tropical" ? 1 : .8, p.preset === "neutral" ? .5 : 1, p.ao)
            foliage.value = p.preset === "neutral" ? .6 : 1
            hemi.color.set(p.shadowColor)
            hemi.groundColor.set(0xffdbbc)
            hemi.intensity = 1.65 * p.fillIntensity
            sun.color.set(p.sunColor)
            sun.intensity = 2.45 * p.sunIntensity
            sun.castShadow = renderer.shadowMap.enabled = old.shadows && p.shadowSize > 0
            if (sun.castShadow) shadowSize(p.shadowSize)
            const radius = Math.max(1, p.shadowRange)
            Object.assign(sun.shadow.camera, { left: -radius, right: radius, bottom: -radius, top: radius, near: .5, far: 164 })
            sun.shadow.camera.updateProjectionMatrix()
            sun.shadow.normalBias = .027
            sun.shadow.bias = -.0002
            lagoon?.applyProfile(p)
            lagoon?.u.sunTint.value.copy(sun.color)
        },
        render(camera: T.PerspectiveCamera, target: T.Vector3, seconds: number) {
            breeze.set(seconds * 1.55, .018 * profile.wind)
            sun.target.position.copy(target)
            sun.position.copy(target).addScaledVector(sunDir, 79)
            const distance = camera.position.distanceTo(target)
            fog.density = Math.min(.0058 * profile.haze, .45 / Math.max(1, distance))
            if (lagoon) {
                lagoon.u.haze.value = fog.density
                lagoon.u.clockTime.value = seconds
                lagoon.sky.position.copy(camera.position)
                lagoon.sea.visible = settings.value.x === level && terrain.getView().water
                terrain.previewSea(lagoon.sea.visible)
                lagoon.sea.position.set(Math.round(camera.position.x), level, Math.round(camera.position.z))
                lagoon.sea.scale.setScalar(Math.max(1, distance / 225))
            }
            grade.render(scene, camera)
        },
        dispose() {
            grade.dispose()
            for (const release of releases) release()
            lagoon?.dispose()
            terrain.previewSea(false)
            renderer.toneMapping = old.tone
            renderer.toneMappingExposure = old.exposure
            renderer.shadowMap.enabled = old.shadows
            renderer.shadowMap.type = old.type
            shadowSize(old.size)
        }
    }
}
