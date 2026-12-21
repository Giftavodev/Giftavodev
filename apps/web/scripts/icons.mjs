// Export the existing ornament mask at native browser icon sizes. All visible
// artwork is the brand asset. Only transparent margins and ink colour change.
import sharp from "sharp";
import { writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../public/", import.meta.url));
const source = await sharp(root + "Ornament.png")
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const { width, height } = source.info;
let left = width,
  top = height,
  right = 0,
  bottom = 0;
for (let i = 0; i < width * height; i++) {
  if (source.data[i * 4 + 3] < 38) continue;
  const x = i % width,
    y = Math.floor(i / width);
  left = Math.min(left, x);
  right = Math.max(right, x);
  top = Math.min(top, y);
  bottom = Math.max(bottom, y);
}
const bounds = { left, top, width: right - left + 1, height: bottom - top + 1 };
const inks = {
  ivory: [255, 237, 205],
  wine: [132, 31, 50],
  bronze: [175, 114, 55],
};
async function render(size, ink) {
  const data = await sharp(root + "Ornament.png")
    .extract(bounds)
    .resize(size, size, {
      fit: "contain",
      background: "#00000000",
      kernel: "lanczos3",
    })
    .raw()
    .toBuffer();
  for (let i = 0; i < data.length; i += 4) {
    data[i] = ink[0];
    data[i + 1] = ink[1];
    data[i + 2] = ink[2];
    // Preserve the smallest marks in the downsampled 16px and 32px versions.
    if (size <= 48)
      data[i + 3] = Math.round(
        255 * Math.pow(data[i + 3] / 255, size <= 16 ? 0.69 : 0.83),
      );
  }
  return sharp(data, { raw: { width: size, height: size, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}
await mkdir(root + "icons", { recursive: true });
for (const [name, rgb] of Object.entries(inks)) {
  for (const size of [16, 32, 48, 64]) {
    await writeFile(
      root + "icons/ornament-" + name + "-" + size + ".png",
      await render(size, rgb),
    );
  }
}
await writeFile(root + "icon.png", await render(512, inks.ivory));
await writeFile(root + "apple-touch-icon.png", await render(180, inks.wine));
// Standard multi-resolution ICO for browsers and bookmarks using /favicon.ico.
const sizes = [16, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
const chunks = [header];
let offset = header.length;
for (const [i, size] of sizes.entries()) {
  const buf = await render(size, inks.bronze);
  const pos = 6 + i * 16;
  header[pos] = header[pos + 1] = size % 256;
  header.writeUInt16LE(1, pos + 4);
  header.writeUInt16LE(32, pos + 6);
  header.writeUInt32LE(buf.length, pos + 8);
  header.writeUInt32LE(offset, pos + 12);
  chunks.push(buf);
  offset += buf.length;
}
await writeFile(root + "favicon.ico", Buffer.concat(chunks));
