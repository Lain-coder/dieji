// Android WebView does not send blob: downloads to a normal HTTP download
// manager. Pass bounded chunks to the system-selected document instead.
let channel;
let active;
const chunkSize = 48 * 1024;
const readBase64 = (part) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(part);
  });
window.addEventListener("message", (event) => {
  if (event.data !== "dieji-export-v1" || event.ports.length !== 1) return;
  channel?.close();
  channel = event.ports[0];
  channel.onmessage = async ({ data }) => {
    if (!active) return;
    if (data === "pull") {
      const file = active;
      try {
        if (file.offset === file.blob.size) {
          channel.postMessage("finish");
          return;
        }
        const part = file.blob.slice(file.offset, file.offset + chunkSize);
        const bytes = await readBase64(part);
        if (active !== file) return;
        file.offset += part.size;
        channel.postMessage("chunk:" + bytes);
      } catch {
        channel.postMessage("abort");
        active = undefined;
      }
    } else if (data === "done" || data === "cancel" || data === "error") {
      active = undefined;
    }
  };
});
document.addEventListener(
  "click",
  async (event) => {
    const link = event.target.closest?.("a[download]");
    if (!link) return;
    event.preventDefault();
    if (!channel) {
      alert("系统文件服务尚未就绪，请稍后重试。");
      return;
    }
    if (active) {
      alert("前一个文件仍在保存，请稍后重试。");
      return;
    }
    const url = link.href;
    if (
      !url.startsWith("blob:" + location.origin + "/") &&
      !url.startsWith("data:application/octet-stream;base64,")
    )
      return;
    active = { offset: 0 };
    try {
      const response = await fetch(url);
      if (!response.ok) throw Error();
      active.blob = await response.blob();
      const mime =
        active.blob.type === "application/json"
          ? "application/json"
          : "application/octet-stream";
      channel.postMessage(
        JSON.stringify({ name: link.download, mime, size: active.blob.size }),
      );
    } catch {
      active = undefined;
      alert("无法读取导出内容，请重试。");
    }
  },
  true,
);
