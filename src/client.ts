// Only the two packaged clients set these constants at build time.
declare const DIEJI_PLATFORM: "windows" | "android";
declare const DIEJI_VERSION: string;
export const platform =
  typeof DIEJI_PLATFORM === "undefined" ? "web" : DIEJI_PLATFORM;
export const packaged = platform !== "web";
export const version =
  typeof DIEJI_VERSION === "undefined" ? "" : DIEJI_VERSION;

export function downloadJson(content: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(content)], { type: "application/json" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  // The Android host handles attached download links through its file picker.
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
