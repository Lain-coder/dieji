import { build } from "esbuild";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const base = "work/native";
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
function ico(icon) {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = sizes.map(icon);
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  for (const [i, png] of images.entries()) {
    const p = 6 + i * 16;
    header[p] = header[p + 1] = sizes[i] % 256;
    header.writeUInt16LE(1, p + 4);
    header.writeUInt16LE(32, p + 6);
    header.writeUInt32LE(png.length, p + 8);
    header.writeUInt32LE(offset, p + 12);
    offset += png.length;
  }
  return Buffer.concat([header, ...images]);
}

export async function prepare(icon) {
  writeFileSync(join(base, "Dieji.ico"), ico(icon));
  for (const platform of ["windows", "android"]) {
    const dir = join(base, platform + "-assets");
    mkdirSync(dir, { recursive: true });
    const html = readFileSync(join(base, "web/index.html"), "utf8")
      .replace(/ *<link rel="(manifest|apple-touch-icon)"[^>]*>\s*\n/g, "")
      .replace(
        '<script defer src="./app.js"></script>',
        (platform === "android"
          ? '<script defer src="./export.js"></script>\n    '
          : "") + '<script defer src="./app.js"></script>',
      );
    writeFileSync(join(dir, "index.html"), html);
    writeFileSync(join(dir, "192.png"), icon(192));
    await build({
      entryPoints: [
        "src/app.tsx",
        ...(platform === "android" ? ["native/android/export.js"] : []),
      ],
      bundle: true,
      minify: true,
      outdir: dir,
      entryNames: "[name]",
      target: ["chrome110"],
      legalComments: "inline",
      define: {
        DIEJI_PLATFORM: JSON.stringify(platform),
        DIEJI_VERSION: JSON.stringify(version),
      },
    });
    const licenses = ["LICENSE", "THIRD_PARTY_NOTICES.md"].map((f) =>
      readFileSync(f, "utf8"),
    );
    writeFileSync(join(dir, "notices.txt"), licenses.join("\n\n"));
  }
  for (const [density, size] of [
    ["mdpi", 48],
    ["hdpi", 72],
    ["xhdpi", 96],
    ["xxhdpi", 144],
    ["xxxhdpi", 192],
  ]) {
    const folder = join(base, "res", "mipmap-" + density);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "ic_launcher.png"), icon(size));
  }
}
