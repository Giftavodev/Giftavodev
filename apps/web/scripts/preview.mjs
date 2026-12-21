// Dependency-free preview of the static export. Intentionally loopback only.
import { createServer } from "node:http";
import { createReadStream, realpathSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const port = Number(process.argv[2] ?? 4174);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Pass a port number between 1 and 65535.");
const root = realpathSync(fileURLToPath(new URL("../out/", import.meta.url)));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};
async function serve(req, res, file, status) {
  const path = await realpath(file);
  if (!path.startsWith(root + sep)) throw new Error("Unknown file");
  const meta = await stat(path);
  if (!meta.isFile()) throw new Error("Unknown file");
  res.writeHead(status, {
    "Content-Type": mime[extname(path)] || "application/octet-stream",
    "Content-Length": meta.size,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") return res.end();
  await pipeline(createReadStream(path), res);
}

createServer(async (req, res) => {
  if (!["GET", "HEAD"].includes(req.method))
    return res.writeHead(405, { Allow: "GET, HEAD" }).end();
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = decodeURIComponent(url.pathname);
    if (
      !/^\/(?!\/)/.test(path) ||
      /[\\:\0]/.test(path) ||
      path.split("/").includes("..")
    )
      return res.writeHead(400).end();
    const file = resolve(root, "." + path);
    if ((await stat(file)).isDirectory()) {
      if (!url.pathname.endsWith("/"))
        return res
          .writeHead(308, { Location: url.pathname + "/" + url.search })
          .end();
      return await serve(req, res, resolve(file, "index.html"), 200);
    }
    await serve(req, res, file, 200);
  } catch {
    if (res.headersSent) return res.destroy();
    try {
      await serve(req, res, resolve(root, "404.html"), 404);
    } catch {
      if (!res.headersSent) res.writeHead(404).end();
    }
  }
}).listen(port, "127.0.0.1", () => {
  console.log("Giftavo preview at http://127.0.0.1:" + port + "/");
});
