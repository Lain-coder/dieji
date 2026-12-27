import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const files = {
  "index.html": "text/html",
  "app.js": "text/javascript",
  "sw.js": "text/javascript",
  "app.css": "text/css",
  "manifest.webmanifest": "application/manifest+json",
  "180.png": "image/png",
  "192.png": "image/png",
  "512.png": "image/png",
};
export const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0],
    file = path === "/" ? "index.html" : path.slice(1);
  if (!Object.hasOwn(files, file) || !["HEAD", "GET"].includes(req.method)) {
    res.writeHead(404);
    return res.end();
  }
  try {
    const data = await readFile(new URL("./dist/" + file, import.meta.url));
    res.writeHead(200, {
      "Content-Type": files[file],
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'",
    });
    res.end(data);
  } catch {
    res.writeHead(503);
    res.end("Run npm run build first");
  }
});
const port = process.argv.includes("--preview") ? 41741 : 41740;
const url = "http://127.0.0.1:" + port + "/";
function ready() {
  console.log("迭记  " + url);
  if (process.argv.includes("--open") && process.platform === "win32")
    execFile("explorer.exe", [url]);
}
server.on("error", async (error) => {
  if (error.code === "EADDRINUSE" && process.argv.includes("--open")) {
    try {
      const response = await fetch(url + "manifest.webmanifest", {
        redirect: "error",
        signal: AbortSignal.timeout(2000),
      });
      if ((await response.json()).name === "迭记") {
        ready();
        return;
      }
    } catch {}
  }
  console.error("启动失败，请检查本地端口 " + port, error.message);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", ready);
