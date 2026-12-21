import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"

export async function loadRoom(scene) {
    const { scene: room } = await new GLTFLoader().loadAsync(new URL("./bedroom/world.glb", import.meta.url).href)
    room.traverse((object) => {
        if (object.isMesh) {
            object.receiveShadow = true
            object.castShadow = false
        }
    })
    scene.add(room)
    return room
}

// Forma item markers, updated by room-build.mjs
export const starSpawns = [[-4.68,1.16,5.86],[5.16,2.32,5.82],[0,0,5.45],[-5.8,0,-5.7],[6.62,0,-5.7]]
