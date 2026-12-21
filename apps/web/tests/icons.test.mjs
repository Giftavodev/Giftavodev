import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";

const file = (name) =>
  readFileSync(new URL("../public/" + name, import.meta.url));
async function checkIcon(buf, size) {
  const { data, info } = await sharp(buf)
    .extractChannel("alpha")
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, size);
  assert.equal(info.height, size);
  for (const corner of [0, size - 1, size * size - size, size * size - 1])
    assert.equal(data[corner], 0);
  // Both the handle and the base reach the last visible pixel of the tab slot.
  assert.ok(data.subarray(0, size).some((x) => x > 35));
  assert.ok(data.subarray(-size).some((x) => x > 35));
}
test("The transparent ornament fills light and dark tab icons and touch icons", async () => {
  for (const theme of ["ivory", "wine"])
    for (const size of [16, 32, 48, 64])
      await checkIcon(
        file("icons/ornament-" + theme + "-" + size + ".png"),
        size,
      );
  await checkIcon(file("apple-touch-icon.png"), 180);
  await checkIcon(file("icon.png"), 512);
});
test("The fallback icon contains six square sizes with transparent corners", async () => {
  const ico = file("favicon.ico");
  assert.equal(ico.readUInt16LE(4), 6);
  for (let i = 0; i < 6; i++) {
    const p = 6 + 16 * i;
    const start = ico.readUInt32LE(p + 12);
    await checkIcon(
      ico.subarray(start, start + ico.readUInt32LE(p + 8)),
      ico[p] || 256,
    );
  }
});
