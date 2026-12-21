import http from "node:http"
import fs from "node:fs"
import path from "node:path"
process.chdir(import.meta.dirname)
function data() {
    const events = fs
        .readdirSync("feed")
        .flatMap((f) =>
            fs
                .readFileSync("feed/" + f, "utf8")
                .trim()
                .split(/\r?\n/)
                .map((l) => ({ agent: f.split(".")[0], t: Date.parse(l.split("|")[0]), msg: l.slice(l.indexOf("|") + 1) }))
        )
        .filter((e) => e.t)
        .sort((a, b) => b.t - a.t)
    const files = fs
        .readdirSync(".", { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && !/node_modules|\.git|\\feed$/.test(f.parentPath))
        .map((f) => {
            let name = path.relative(".", path.join(f.parentPath, f.name)).replaceAll("\\", "/"),
                s = fs.statSync(name)
            return { name, t: s.mtimeMs, size: s.size }
        })
        .sort((a, b) => b.t - a.t)
    return { events, files }
}
http.createServer((req, res) => {
    try {
        res.setHeader("Cache-Control", "no-store")
        res.setHeader("X-Content-Type-Options", "nosniff")
        let n = decodeURIComponent(req.url.split("?")[0].slice(1))
        if (n === "data") {
            res.setHeader("Content-Type", "application/json")
            return res.end(JSON.stringify(data()))
        }
        if (!n) n = "monitor.html"
        else if (!data().files.some((f) => f.name === n)) throw Error()
        res.setHeader(
            "Content-Type",
            n === "monitor.html"
                ? "text/html;charset=utf-8"
                : { png: "image/png", jpg: "image/jpeg", webp: "image/webp", webm: "video/webm", mp4: "video/mp4" }[n.split(".").pop()] ||
                      "text/plain;charset=utf-8"
        )
        fs.createReadStream(n).pipe(res)
    } catch {
        res.writeHead(404)
        res.end()
    }
}).listen(14320, "127.0.0.1")
