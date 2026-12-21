// Run without npm dependencies. Check an untouched delivery with --snapshot,
// or omit the flag to check a new production build with a new Next build ID.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const base = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(base, path));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const publicFiles = readdirSync(join(base, "public"), {
  recursive: true,
}).filter(
  (name) =>
    statSync(join(base, "public", name)).isFile() &&
    !name.endsWith(".DS_Store"),
);
for (const name of publicFiles) {
  assert.equal(
    sha(read(join("public", name))),
    sha(read(join("out", name))),
    "Rebuild to refresh " + name,
  );
}
const pages = [
  "",
  "archive/",
  "dashboard/",
  "technology/",
  "404.html",
  "chapters.html",
];
const refs = new Set();
for (const page of pages) {
  const html = read(
    "out/" + (page.endsWith(".html") ? page : page + "index.html"),
  ).toString();
  assert.match(html, /<html\b/i);
  const origin = "https://example.invalid";
  for (const [, ref] of html.matchAll(/\s(?:src|href)=["']([^"']+)["']/gi)) {
    const url = new URL(ref, origin + "/" + page);
    if (url.origin === origin) refs.add(decodeURIComponent(url.pathname));
  }
}
for (let path of refs) {
  if (path.endsWith("/")) path += "index.html";
  assert.ok(statSync(join(base, "out", path)).isFile(), path);
}
console.log(
  "Export OK · " +
    publicFiles.length +
    " public files · " +
    refs.size +
    " local URLs",
);
if (process.argv.includes("--snapshot")) {
  const { files } = JSON.parse(read("HANDOFF-MANIFEST.json"));
  for (const [name, digest] of Object.entries(files)) {
    assert.ok(resolve(base, name).startsWith(resolve(base) + sep), name);
    assert.equal(
      sha(read(name)),
      digest,
      "File changed since delivery: " + name,
    );
  }
  console.log(
    "Original handoff verified · " +
      Object.keys(files).length +
      " SHA-256 checks passed",
  );
}
