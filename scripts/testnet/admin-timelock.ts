/**
 * The admin multisig acting through the timelock on a test chain (RUNBOOKS.md 3), shared by admin-resume.ts and
 * always-open.ts. One batch of calls is scheduled and then executed by the timelock (minimum delay 0 s on 46630); each
 * of the two timelock calls is a multisig transaction approved by two of the three owners: giftavo-admin-2 approves its
 * hash on chain (approveHash), giftavo-admin-1 executes it (the sender counts as the second owner). Every call is
 * simulated as the multisig first: nobody approves a transaction that would revert.
 *
 * Test chains only: on mainnet the delay is 48 hours and the signers are the boss's (S-007).
 * --impersonate: a local fork (127.0.0.1) with anvil impersonation, no key opened.
 */
import { createWalletClient, encodeFunctionData, keccak256, toHex, concat, pad, getAddress, http, parseEventLogs, type Address, type Hex } from "viem";
import { network, settings } from "../../src/lib/config.ts";
import { connectChain } from "../../src/lib/chain.ts";
import { addressBook, openKey } from "../../src/lib/keys.ts";
import { rpcTransport } from "../../src/lib/rpc.ts";
import { timelockAbi } from "../../packages/abi/generated.ts";

export const SAFE_ABI = [
  { type: "function", name: "nonce", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "getThreshold", inputs: [], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "getOwners", inputs: [], outputs: [{ type: "address[]" }], stateMutability: "view" },
  { type: "function", name: "approvedHashes", inputs: [{ type: "address" }, { type: "bytes32" }], outputs: [{ type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "approveHash", inputs: [{ name: "hashToApprove", type: "bytes32" }], outputs: [], stateMutability: "nonpayable" },
  {
    type: "function", name: "getTransactionHash", stateMutability: "view", outputs: [{ type: "bytes32" }],
    inputs: [{ name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }, { name: "operation", type: "uint8" }, { name: "safeTxGas", type: "uint256" }, { name: "baseGas", type: "uint256" }, { name: "gasPrice", type: "uint256" }, { name: "gasToken", type: "address" }, { name: "refundReceiver", type: "address" }, { name: "_nonce", type: "uint256" }],
  },
  {
    type: "function", name: "execTransaction", stateMutability: "payable", outputs: [{ type: "bool" }],
    inputs: [{ name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }, { name: "operation", type: "uint8" }, { name: "safeTxGas", type: "uint256" }, { name: "baseGas", type: "uint256" }, { name: "gasPrice", type: "uint256" }, { name: "gasToken", type: "address" }, { name: "refundReceiver", type: "address" }, { name: "signatures", type: "bytes" }],
  },
  { type: "event", name: "ExecutionSuccess", inputs: [{ name: "txHash", type: "bytes32", indexed: true }, { name: "payment", type: "uint256", indexed: false }] },
  { type: "event", name: "ExecutionFailure", inputs: [{ name: "txHash", type: "bytes32", indexed: true }, { name: "payment", type: "uint256", indexed: false }] },
] as const;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

/** The test chain context every admin script starts from; refuses mainnet and impersonation off a local fork. */
export function adminContext() {
  const net = network();
  if (net === "mainnet") throw new Error("test chains only: on mainnet the admin multisig waits the 48-hour timelock (RUNBOOKS 3)");
  const impersonate = process.argv.includes("--impersonate");
  const s = settings();
  if (impersonate && !/^http:\/\/127\.0\.0\.1:/.test(s.rpc)) throw new Error("--impersonate only on a local fork (127.0.0.1)");
  const chain = connectChain(s);
  return { net, impersonate, s, d: s.deployment, chain, pub: chain.pub };
}
export type AdminContext = ReturnType<typeof adminContext>;

/** Schedules and executes one timelock batch as the admin multisig (or the plain admin account on the local chain). */
export async function adminTimelockBatch(x: AdminContext, batch: { targets: Address[]; payloads: Hex[]; label: string }) {
  const { net, impersonate, s, d, chain, pub } = x;
  const admin = getAddress(d.adminSafe as Address);
  const isSafe = ((await pub.getCode({ address: admin })) ?? "0x") !== "0x";
  const book = addressBook("testnet");
  type Signer = { address: Address; send: (to: Address, data: Hex) => Promise<Hex> };
  const signer = async (role: "admin-1" | "admin-2"): Promise<Signer> => {
    if (impersonate) {
      const address = getAddress(book.get(`giftavo-${role}`)!);
      await pub.request({ method: "anvil_impersonateAccount" as never, params: [address] as never });
      await pub.request({ method: "anvil_setBalance" as never, params: [address, toHex(10n ** 22n)] as never });
      const w = createWalletClient({ chain: chain.chain, transport: http(s.rpc) });
      return { address, send: (to, data) => w.sendTransaction({ account: address, to, data, chain: chain.chain }) };
    }
    const acct = await openKey(net, role);
    const w = createWalletClient({ account: acct, chain: chain.chain, transport: rpcTransport(s.rpc, s.chainId) });
    return { address: acct.address, send: (to, data) => w.sendTransaction({ account: acct, to, data, chain: chain.chain }) };
  };

  const values = batch.targets.map(() => 0n);
  const salt = keccak256(toHex(`${batch.label} ${Date.now()}`));
  const delay = await pub.readContract({ address: d.timelock, abi: timelockAbi, functionName: "getMinDelay" });
  if (delay > 0n) throw new Error(`the timelock delay is ${delay} s: this test-chain script runs only with a 0 s delay`);
  const calls: { what: string; data: Hex }[] = [
    { what: "schedule", data: encodeFunctionData({ abi: timelockAbi, functionName: "scheduleBatch", args: [batch.targets, values, batch.payloads, `0x${"0".repeat(64)}`, salt, delay] }) },
    { what: "execute", data: encodeFunctionData({ abi: timelockAbi, functionName: "executeBatch", args: [batch.targets, values, batch.payloads, `0x${"0".repeat(64)}`, salt] }) },
  ];
  // the schedule is simulated before any password is asked (the execute can only be simulated once it is scheduled)
  await pub.call({ account: admin, to: d.timelock, data: calls[0]!.data }).catch((e: Error) => {
    throw new Error(`the timelock schedule would fail, nothing sent: ${e.message.split("\n").slice(0, 3).join(" ")}`);
  });

  const a1 = await signer("admin-1");
  const a2 = isSafe ? await signer("admin-2") : null;
  const txs: { what: string; tx: Hex }[] = [];
  const mined = async (what: string, h: Hex) => {
    const r = await pub.waitForTransactionReceipt({ hash: h, timeout: 180_000 });
    if (r.status !== "success") throw new Error(`${what} reverted (${h})`);
    txs.push({ what, tx: h });
    console.log(`  ${what}: ${h}`);
    return r;
  };
  if (isSafe) {
    const owners = (await pub.readContract({ address: admin, abi: SAFE_ABI, functionName: "getOwners" })).map((o) => getAddress(o));
    const threshold = Number(await pub.readContract({ address: admin, abi: SAFE_ABI, functionName: "getThreshold" }));
    for (const o of [a1, a2!]) if (!owners.includes(getAddress(o.address))) throw new Error(`${o.address} is not an owner of the admin multisig`);
    if (threshold > 2) throw new Error(`the admin multisig needs ${threshold} owners; this script brings two`);
  }

  for (const c of calls) {
    await pub.call({ account: admin, to: d.timelock, data: c.data }).catch((e: Error) => {
      throw new Error(`the timelock ${c.what} would fail, nothing sent for it: ${e.message.split("\n").slice(0, 3).join(" ")}`);
    });
    if (!isSafe) {
      await mined(`timelock ${c.what} (admin account)`, await a1.send(d.timelock, c.data));
      continue;
    }
    const nonce = await pub.readContract({ address: admin, abi: SAFE_ABI, functionName: "nonce" });
    const hash = await pub.readContract({ address: admin, abi: SAFE_ABI, functionName: "getTransactionHash", args: [d.timelock, 0n, c.data, 0, 0n, 0n, 0n, ZERO, ZERO, nonce] });
    await mined(`multisig ${c.what}: giftavo-admin-2 approves its hash`, await a2!.send(admin, encodeFunctionData({ abi: SAFE_ABI, functionName: "approveHash", args: [hash] })));
    // pre-validated signatures (v = 1), sorted by owner address: admin-2's approved hash, admin-1 as the sender
    const sig = [a1.address, a2!.address]
      .map((o) => getAddress(o))
      .sort((p, q) => (BigInt(p) < BigInt(q) ? -1 : 1))
      .map((o) => concat([pad(o, { size: 32 }), pad("0x00", { size: 32 }), "0x01"]));
    const r = await mined(`multisig ${c.what}: giftavo-admin-1 executes it`, await a1.send(admin, encodeFunctionData({ abi: SAFE_ABI, functionName: "execTransaction", args: [d.timelock, 0n, c.data, 0, 0n, 0n, 0n, ZERO, ZERO, concat(sig)] })));
    if (parseEventLogs({ abi: SAFE_ABI, logs: r.logs, eventName: "ExecutionSuccess" }).length !== 1) throw new Error(`the multisig did not run the ${c.what} call`);
  }
  return { admin, timelock: d.timelock as Address, delaySeconds: Number(delay), salt, txs };
}
