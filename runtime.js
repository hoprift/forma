import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"

// One instance buffer per LOD. Reuse for all copies sharing the same recipe.
// options (all optional, defaults keep the original behaviour):
//   frustum: true   skip instances whose bounding sphere is outside the camera frustum
//   sphere:  THREE.Sphere in model space for the frustum test (default: from meshes[0].geometry)
//   fade:    metres before cutoff over which instances shrink to zero instead of popping
//   capacity: instance slots to allocate (default matrices.length). Lets callers append to matrices later.
// Every batch keeps userData.slots: packed instance index -> index into matrices (for picking).
export function batchLevels(meshes, matrices, near = 24, far = 65, cutoff = 210, options = {}) {
    const root = new T.Group()
    const frustumTest = !!options.frustum
    const fade = Math.max(0, options.fade ?? 0)
    let sphere = options.sphere
    if (frustumTest && !sphere) {
        const g = meshes[0].geometry
        if (!g.boundingSphere) g.computeBoundingSphere()
        sphere = g.boundingSphere
    }
    const capacity = Math.max(1, matrices.length, options.capacity ?? 0)
    const colors = options.colors
    const batches = meshes.map((m) => {
        const batch = new T.InstancedMesh(m.geometry, m.material, capacity)
        batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
        batch.frustumCulled = false
        batch.count = 0
        batch.userData.slots = new Int32Array(capacity)
        // Optional per-instance tint (multiplies the material colour), e.g. vegetation colour variation.
        if (colors) batch.instanceColor = new T.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3)
        root.add(batch)
        return batch
    })
    const v = new T.Vector3(),
        eye = new T.Vector3(),
        world = new T.Matrix4(),
        shrink = new T.Matrix4(),
        s = new T.Sphere(),
        frustum = new T.Frustum(),
        viewProj = new T.Matrix4()
    function update(camera) {
        camera.getWorldPosition(eye)
        root.updateWorldMatrix(true, false)
        if (frustumTest) {
            camera.updateMatrixWorld()
            viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
            frustum.setFromProjectionMatrix(viewProj, camera.coordinateSystem)
        }
        for (const b of batches) b.count = 0
        for (let i = 0, n = Math.min(matrices.length, capacity); i < n; i++) {
            const matrix = matrices[i]
            world.multiplyMatrices(root.matrixWorld, matrix)
            const distance = v.setFromMatrixPosition(world).distanceTo(eye)
            if (distance > cutoff) continue
            if (frustumTest && !frustum.intersectsSphere(s.copy(sphere).applyMatrix4(world))) continue
            const b = batches[distance < near ? 0 : distance < far ? 1 : 2]
            b.userData.slots[b.count] = i
            if (colors) b.instanceColor.array.set(colors.subarray(i * 3, i * 3 + 3), b.count * 3)
            if (fade > 0 && distance > cutoff - fade) {
                const k = Math.max(0.001, (cutoff - distance) / fade)
                b.setMatrixAt(b.count++, shrink.copy(matrix).multiply(world.makeScale(k, k, k)))
            } else b.setMatrixAt(b.count++, matrix)
        }
        for (const b of batches) {
            b.instanceMatrix.needsUpdate = true
            if (colors) b.instanceColor.needsUpdate = true
            b.visible = b.count > 0
        }
    }
    function dispose() {
        root.removeFromParent()
        for (const b of batches) b.dispose()
    }
    return { root, update, dispose, batches, capacity }
}
export async function loadTrackProps(scene, urls, placements) {
    const loader = new GLTFLoader()
    const meshes = await Promise.all(urls.map(async (url) => (await loader.loadAsync(url)).scene.children[0]))
    const batch = batchLevels(meshes, placements)
    scene.add(batch.root)
    return {
        update: batch.update,
        dispose() {
            batch.dispose()
            for (const m of meshes) {
                m.geometry.dispose()
                m.material.dispose()
            }
        },
    }
}
