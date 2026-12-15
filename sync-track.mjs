import { writeFileSync } from "node:fs"
import { selectCourse, courses, point, halfWidth, length } from "../racing/route.js"
selectCourse(courses.find((c) => c.id === "sole"))
const line = []
for (let d = 0; d < length; d += 4)
    line.push(
        point(d)
            .p.toArray()
            .map((x) => +x.toFixed(3))
    )
writeFileSync("track.json", JSON.stringify({ name: "Monte Sole", halfWidth, line }))
