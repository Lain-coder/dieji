import { build } from "esbuild";
import { PNG } from "pngjs";
import { createHash } from "node:crypto";
import { cpSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
cpSync("public", "dist", { recursive: true });
// Git may check out CRLF on Windows. A line-ending change alone must not
// invalidate the PWA shell or make the packaged sources build a new version.
const readText = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
for (const file of ["dist/index.html", "dist/manifest.webmanifest"])
  writeFileSync(file, readText(file));
// Manifest IDs resolve against the origin. A relative start_url alone also works on custom paths.
if (process.env.DIEJI_BASE_PATH) {
  const path = process.env.DIEJI_BASE_PATH;
  if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(path))
    throw Error("Invalid DIEJI_BASE_PATH");
  const file = "dist/manifest.webmanifest";
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...manifest, id: path }, null, 2));
}
await build({
  entryPoints: ["src/app.tsx"],
  bundle: true,
  minify: true,
  outfile: "dist/app.js",
  target: ["chrome110", "safari16.4"],
  legalComments: "inline",
});
// Two folded pages. Supersample the diagonal edges for small launcher sizes.
for (const n of [180, 192, 512]) {
  const png = new PNG({ width: n, height: n });
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const rgb = [0, 0, 0];
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          const u = Math.abs((x + i / 4) / n - 0.5),
            v = (y + j / 4) / n;
          const d = v - u * 0.51;
          const color =
            u < 0.29 && d > 0.48 && d < 0.594
              ? [207, 184, 255]
              : u < 0.29 && d > 0.275 && d < 0.389
                ? [255, 255, 255]
                : [119, 76, 207];
          color.forEach((a, k) => (rgb[k] += a / 16));
        }
      png.data.set([...rgb, 255], 4 * (y * n + x));
    }
  writeFileSync("dist/" + n + ".png", PNG.sync.write(png));
}
const hash = createHash("sha256");
for (const file of readdirSync("dist").sort())
  if (file !== "sw.js") hash.update(readFileSync("dist/" + file));
const sw = readText("sw.js");
writeFileSync(
  "dist/sw.js",
  sw.replace("__VERSION__", hash.update(sw).digest("hex").slice(0, 16)),
);
