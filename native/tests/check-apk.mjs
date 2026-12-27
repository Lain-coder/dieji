import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import assert from "node:assert/strict";

const apk = readFileSync(process.argv[2]);
const eocd = apk.lastIndexOf(Buffer.from([80, 75, 5, 6]));
assert(eocd > 0);
const count = apk.readUInt16LE(eocd + 10);
let pos = apk.readUInt32LE(eocd + 16);
const contents = new Map();
for (let i = 0; i < count; i++) {
  assert.equal(apk.readUInt32LE(pos), 0x02014b50);
  const method = apk.readUInt16LE(pos + 10);
  const length = apk.readUInt32LE(pos + 20);
  const nameLength = apk.readUInt16LE(pos + 28);
  const name = apk.subarray(pos + 46, pos + 46 + nameLength).toString();
  const start = apk.readUInt32LE(pos + 42);
  assert.equal(apk.readUInt32LE(start), 0x04034b50);
  const data =
    start + 30 + apk.readUInt16LE(start + 26) + apk.readUInt16LE(start + 28);
  const bytes = apk.subarray(data, data + length);
  if (name === "resources.arsc") {
    assert.equal(method, 0, "Uncompressed resource table required");
    assert.equal(data % 4, 0, "Resource table must be aligned");
  }
  assert(!contents.has(name));
  assert(
    /^(AndroidManifest\.xml|classes\.dex|resources\.arsc|res\/.+\.(png|xml)|assets\/(app\.js|app\.css|export\.js|notices\.txt|index\.html|192\.png))$/.test(
      name,
    ),
    name,
  );
  contents.set(name, method === 0 ? bytes : inflateRawSync(bytes));
  pos +=
    46 + nameLength + apk.readUInt16LE(pos + 30) + apk.readUInt16LE(pos + 32);
}
assert(contents.get("AndroidManifest.xml").length > 100);
assert(contents.get("resources.arsc").length > 0);
assert(
  contents
    .get("classes.dex")
    .includes("Lio/github/laincoder/dieji/preview/MainActivity;"),
);
for (const name of [
  "app.js",
  "app.css",
  "export.js",
  "notices.txt",
  "192.png",
  "index.html",
]) {
  assert.deepEqual(
    contents.get("assets/" + name),
    readFileSync("work/native/android-assets/" + name),
  );
}
const manifest = readFileSync("native/android/AndroidManifest.xml", "utf8");
assert(!/uses-permission|debuggable="true"/.test(manifest));
assert(
  manifest.includes(
    'android:versionName="' +
      JSON.parse(readFileSync("package.json", "utf8")).version +
      '"',
  ),
);
console.log(
  "PASS APK aligned resource table, launcher class and six bundled assets, no requested permissions",
);
