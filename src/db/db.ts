/** Postgres (database giftavo) through Bun's built-in client. One schema per test run keeps tests apart. */
import { SQL } from "bun";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hexToBytes, bytesToHex, getAddress, type Address, type Hex } from "viem";

export type Db = SQL;

export function connect(url: string, schema = "public"): Db {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error("bad schema name");
  const u = new URL(url);
  if (u.pathname.replace("/", "") !== "giftavo") throw new Error("Giftavo uses the Postgres database giftavo only");
  return new SQL({ url, max: 8, connection: { search_path: schema } } as ConstructorParameters<typeof SQL>[0]);
}

export async function migrate(db: Db, schema = "public") {
  if (schema !== "public") await db.unsafe(`create schema if not exists ${schema}`);
  await db.unsafe(`set search_path to ${schema}`);
  await db.unsafe(readFileSync(join(import.meta.dir, "schema.sql"), "utf8"));
}

export async function dropSchema(db: Db, schema: string) {
  if (schema === "public" || !schema.startsWith("test_")) throw new Error("only test schemas are dropped");
  await db.unsafe(`drop schema if exists ${schema} cascade`);
}

/** bytea helpers: addresses and hashes are stored as raw bytes. */
export const b = (h: Hex | Address) => Buffer.from(hexToBytes(h));
export const hex = (v: Uint8Array | Buffer | null): Hex | null => (v ? bytesToHex(new Uint8Array(v)) : null);
export const addr = (v: Uint8Array | Buffer | null): Address | null => (v ? getAddress(bytesToHex(new Uint8Array(v))) : null);
