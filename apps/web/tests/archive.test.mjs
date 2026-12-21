import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { styles } from "../src/dashboard/lib/ledger.js";
const load = (path) =>
  readFileSync(new URL("../public/" + path, import.meta.url));
const books = JSON.parse(load("books.json"));
const checkAssets = (paths) => {
  const assets = paths.map((p) => load(p));
  assets.forEach((bytes) =>
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP"),
  );
  for (const [i, file] of assets.entries())
    assert.ok(
      !assets.slice(0, i).some((other) => file.equals(other)),
      paths[i],
    );
};

test("Every archive book has a unique cover, a title, an introduction and a full reading page", () => {
  assert.equal(books.length, 12);
  assert.equal(new Set(books.map((b) => b.title)).size, 12);
  checkAssets(books.map((b) => "archive/volume" + b.cover + ".webp"));
  for (const [i, b] of books.entries()) {
    assert.equal(
      b.topic,
      ["Giving", "Delivery", "Security", "Spending"][Math.floor(i / 3)],
    );
    assert.ok(b.title && b.subtitle && b.intro.length >= 40);
    assert.ok(b.sections.length >= 2);
    assert.ok(
      b.sections.every(
        ([label, body]) => label.trim().length && body.trim().length >= 30,
      ),
    );
    assert.ok(b.sections.map((s) => s[1]).join(" ").length >= 180);
  }
});
test("All gift formats and the card calculator have an entry in the archive", () => {
  assert.deepEqual(
    books.flatMap((b) => b.sections.map((s) => s[2]).filter(Boolean)),
    ["wrap", "bundle", "monthly", "group"],
  );
  assert.equal(books.at(-1).title, "Gift fees");
  assert.match(
    load("technology/index.html").toString(),
    /url=\/archive\/#chapters/,
  );
});
test("Each of the twenty archive photographs is present", () => {
  checkAssets(
    Array.from({ length: 20 }, (_, i) => "archive/photo" + i + ".webp"),
  );
});
test("Every wrapping choice has its own transparent gift box", () => {
  assert.equal(styles.length, 8);
  checkAssets(styles.map((s) => "boxes/" + s + ".webp"));
  styles.forEach((s) =>
    assert.ok(
      load("boxes/" + s + ".webp").includes(Buffer.from("ALPH")) ||
        load("boxes/" + s + ".webp").includes(Buffer.from("VP8L")),
    ),
  );
});
