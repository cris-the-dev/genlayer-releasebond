// End-to-end on Testnet Bradbury (Phase 3), on the packed code that is deployed:
//
//   python deploy/shrink.py contracts/release_bond.py build/release_bond.py --pack
//   npm i genlayer-js@2.1.0
//   GL_PK0=0x... GL_PK1=0x... GL_PK2=0x... node tests/integration/bradbury.mjs build/release_bond.py [contract]
//
// Needs `gh` logged in to the owner of REPO: the releases are created mid-run. GL_PK0 is the
// maintainer. Promise 0 (demo tag A, offline sync): two backers; a reading before the release says
// "none"; `gh release create` publishes notes that cover the feature; the next reading is MET with the
// notes' line quoted and their hash pinned, and the pool is paid to the maintainer. Promise 1 (demo tag B,
// a few minutes' deadline): one backer; the tag is published as a pre-release only, so after the
// deadline the reading is MISSED and the backer is refunded. Promising a tag already released, backing
// after the deadline, paying the maintainer of a missed promise and refunding a kept one are refused.
// Every payout settles.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createAccount, createClient, MessageType, encodeExternalMessageFeeParams } from "genlayer-js";
import { testnetBradbury } from "genlayer-js/chains";

const PRICE = 10n ** 14n;
const REPO = process.env.REPO ?? "cris-the-dev/genlayer-releasebond";
const RUN = process.env.RUN ?? String(Math.floor(Date.now() / 1000) % 100000);
const TAG_A = `demo-v1.1.${RUN}`, TAG_B = `demo-v1.2.${RUN}`;
const FEATURE = "offline sync for the mobile client";
const NOTES_A = `## What's new\n\n- Offline sync for the mobile client: edits made offline are queued and synced when you reconnect.\n- Faster startup on cold launch.\n\n(ReleaseBond end-to-end demo release.)`;
const NOTES_B = `## Preview\n\n- Export to CSV, behind a preview flag.\n\n(ReleaseBond end-to-end demo pre-release.)`;
const CONSENSUS_MAIN = testnetBradbury.consensusMainContract.address.toLowerCase();
const T_FINALIZED = "0x24196ec40f90671b7144e716978686b4f3c7d6b00b23da3971ef2b52af27d87f";
const PAYOUT_GAS = 100000n, PAYOUT_GAS_PRICE = 1000000000n;
// Bradbury Phase 3: writes and fee estimates go to the chain RPC (the preset default), which serves no
// gen_* methods; reads, receipts and logs go to the public full node.
const endpoint = "https://rpc.bradbury.genlayer.com";
const a0 = createAccount(process.env.GL_PK0);
const a1 = createAccount(process.env.GL_PK1);
const a2 = createAccount(process.env.GL_PK2);
const c0 = createClient({ chain: testnetBradbury, account: a0 });
const c1 = createClient({ chain: testnetBradbury, account: a1 });
const c2 = createClient({ chain: testnetBradbury, account: a2 });
const rd = createClient({ chain: testnetBradbury, endpoint, account: a0 });
const sha = (t) => createHash("sha256").update(t).digest("hex");
const fees = async (c, payee) => {
  const messageAllocations = payee && [{
    messageType: MessageType.External, onAcceptance: false, recipient: payee, budget: PAYOUT_GAS * PAYOUT_GAS_PRICE,
    callKey: "0x" + "00".repeat(32), feeParams: encodeExternalMessageFeeParams({ gasLimit: PAYOUT_GAS, maxGasPrice: PAYOUT_GAS_PRICE }),
  }];
  // A read, so retrying a dropped connection is safe.
  let e;
  for (let i = 0; !e; i++) {
    try { e = await c.estimateTransactionFees(payee ? { messageAllocations } : {}); }
    catch (err) { if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC|base fee/i.test(String(err?.details ?? err?.message) + String(err?.cause?.cause ?? ""))) throw err; await new Promise((r) => setTimeout(r, 10000)); }
  }
  return { distribution: e.distribution, feeValue: e.feeValue, ...(payee && { messageAllocations: e.messageAllocations }) };
};
// The public RPC drops connections now and then; retry the wait, never the write.
async function wait(c, hash, waitUntil = "decided") {
  for (let i = 0; ; i++) {
    try {
      return await rd.waitForTransactionReceipt({ hash, waitUntil, interval: 10000, retries: 360 });
    } catch (e) {
      if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC/i.test(String(e?.details ?? e?.message) + String(e?.cause?.cause ?? ""))) throw e;
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
}
const check = (ok, what) => {
  console.log(ok ? "  ok  " : "  FAIL", what);
  if (!ok) process.exit(1);
};
// A finalized leader timeout (NOT_VOTED) or vote without a majority (NO_MAJORITY) applied nothing, so sending the call again is safe. Bradbury still
// moves the value of such a transaction, and of a reverted one, into the contract, where
// get_accounting shows it as unaccounted.
// A dropped connection while sending: send again only if the account's nonce did not move (nothing went out).
async function send(c, req) {
  for (let i = 0; ; i++) {
    const n = await rpc("eth_getTransactionCount", [c.account.address, "pending"]);
    try { return await c.writeContract(req); }
    catch (e) {
      if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC/i.test(String(e?.details ?? e?.message) + String(e?.cause?.cause ?? ""))) throw e;
      await new Promise((r) => setTimeout(r, 15000));
      if ((await rpc("eth_getTransactionCount", [c.account.address, "pending"])) !== n) throw e;
    }
  }
}
let stray = 0n;
const NONE = new Set(["NO_MAJORITY", "MAJORITY_DISAGREE"]);
async function tx(c, label, functionName, args, { value = 0n, payee } = {}) {
  for (let i = 0; ; i++) {
    const hash = await send(c, { address, functionName, args, value, fees: await fees(c, payee) });
    let r = await wait(c, hash);
    // NOT_VOTED / NO_MAJORITY can be an intermediate round (one such buy later finalized and ran on
    // Bradbury): wait for finality and retry only if it still applied nothing.
    if (r.txExecutionResultName === "NOT_VOTED" || NONE.has(r.resultName)) r = await wait(c, hash, "finalized");
    // NO_MAJORITY / MAJORITY_DISAGREE (e.g. the leader's LLM quoted text not on the page, which no
    // validator accepts): nothing was applied, whatever the leader returned.
    const res = NONE.has(r.resultName) ? r.resultName : r.txExecutionResultName;
    console.log(`${label}: ${hash} ${res}`);
    if (res !== "FINISHED_WITH_RETURN") stray += value;
    if ((res !== "NOT_VOTED" && !NONE.has(res)) || i >= 5) return { ...r, txExecutionResultName: res, hash };
  }
}
const ok = async (...a) => { const r = await tx(...a); check(r.txExecutionResultName === "FINISHED_WITH_RETURN", `${a[1]} succeeds`); return r; };
// A rejection is a transaction that ran and reverted, never one that was not voted on.
const fails = async (what, ...a) => check((await tx(...a)).txExecutionResultName === "FINISHED_WITH_ERROR", what);
const read = async (functionName, args = []) => {
  let v;
  for (let i = 0; ; i++) {
    try { v = await rd.readContract({ address, functionName, args }); break; }
    catch (e) { if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC/i.test(String(e?.details ?? e?.message) + String(e?.cause?.cause ?? ""))) throw e; await new Promise((r) => setTimeout(r, 10000)); }
  }
  const plain = (x) => (x instanceof Map ? Object.fromEntries([...x].map(([k, y]) => [k, plain(y)])) : Array.isArray(x) ? x.map(plain) : x);
  return plain(v);
};
// RPC nodes behind the edge can lag the one that reported the receipt: re-read until `ok` holds (or give up).
async function settled(fn, args, ok) {
  for (let i = 0; ; i++) {
    const v = await read(fn, args);
    if (ok(v) || i >= 12) return v;
    await new Promise((r) => setTimeout(r, 10000));
  }
}
// Reads only, so retrying a dropped connection is safe.
const rpc = async (method, params) => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json", "user-agent": "releasebond-e2e" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      return (await r.json()).result;
    } catch (e) { if (i >= 5) throw e; await new Promise((r) => setTimeout(r, 10000)); }
  }
};
// The consensus-layer transaction that finalized `hash`: it emits TransactionFinalized(txId).
async function finalizeTx(hash, fromBlock) {
  for (;;) {
    const to = BigInt(await rpc("eth_blockNumber", []));
    for (let b = fromBlock; b <= to; b += 1000n) {
      const end = b + 999n > to ? to : b + 999n;
      const logs = await rpc("eth_getLogs", [{ address: CONSENSUS_MAIN, topics: [T_FINALIZED, hash], fromBlock: "0x" + b.toString(16), toBlock: "0x" + end.toString(16) }]);
      if (logs?.length) return logs[0].transactionHash;
    }
    await new Promise((r) => setTimeout(r, 30000));
  }
}
async function settle(id, paid, fromBlock, again) {
  await wait(c0, paid.hash, "finalized");
  const fin = await finalizeTx(paid.hash, fromBlock);
  console.log(`finalized by ${fin}`);
  await ok(c2, `settle payout ${id}`, "settle_payout", [id, paid.hash, fin]);
  check((await settled("get_payout", [id], (x) => x.status === "DELIVERED")).status === "DELIVERED", `payout ${id} DELIVERED`);
  if (again) await fails("a payout settles once", c2, "settle again", "settle_payout", [id, paid.hash, fin]);
}

let address = process.argv[3];
if (!address) {
  const hash = await c0.deployContract({ code: readFileSync(process.argv[2], "utf8"), args: [], fees: await fees(c0) });
  const r = await wait(c0, hash);
  address = r.txDataDecoded?.contractAddress;
  console.log(`deploy: ${hash} ${r.txExecutionResultName} -> ${address}`);
  check(r.txExecutionResultName === "FINISHED_WITH_RETURN", "deployed");
}
const fromBlock = BigInt(await rpc("eth_blockNumber", []));
stray = BigInt((await read("get_accounting")).unaccounted);
const pid = Number((await read("get_accounting")).payout_count), low = (x) => x?.toLowerCase();
const now = () => Math.floor(Date.now() / 1000), sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const a = (x) => x.address, p = PRICE;
const P0 = Number((await read("get_promises", [0, 1])).total), P1 = P0 + 1, B0 = Number((await read("get_backings", [-1, 0, 1])).total);
const pr = (id, ok) => settled("get_promise", [id], ok);
const gh = (args, notes) => execSync(`gh release create ${args} --repo ${REPO} --notes-file -`, { input: notes, stdio: ["pipe", "inherit", "inherit"] });
// What validators hash: the release name and notes as the API serves them.
const notesHash = async (tag) => { const r = await (await fetch(`https://api.github.com/repos/${REPO}/releases/tags/${tag}`, { headers: { "user-agent": "releasebond-e2e" } })).json(); return sha(`${r.name ?? ""}\n${r.body ?? ""}`); };

await ok(c0, `promise 0: ${REPO} ${TAG_A} ships ${FEATURE}`, "promise", [REPO, TAG_A, FEATURE, now() + 3 * 86400]);
const due = now() + 8 * 60;
await ok(c0, `promise 1: ${REPO} ${TAG_B} ships CSV export (short deadline)`, "promise", [REPO, TAG_B, "export to CSV from the reports page", due]);
check((await pr(P1, (x) => !!x?.repo)).status === "OPEN", "2 promises OPEN");
await ok(c1, "back promise 0 with 1x", "back", [P0], { value: p });
await ok(c2, "back promise 0 with 2x", "back", [P0], { value: 2n * p });
await ok(c1, "back promise 1 with 1x", "back", [P1], { value: p });
await ok(c2, "read promise 0 before the release", "check", [P0]);
check((await pr(P0, (x) => x.backers === 2)).status === "OPEN", "no release yet: still OPEN");

console.log("publishing the releases…");
gh(`${TAG_A} --title ${TAG_A} --target main`, NOTES_A);
gh(`${TAG_B} --title ${TAG_B} --target main --prerelease`, NOTES_B);
// GitHub serves unauthenticated API reads from a cache of up to 60 s: let every validator see the releases.
await sleep(90);
await fails("a tag already released cannot be promised", c1, "promise the released tag", "promise", [REPO, TAG_A, FEATURE, now() + 86400]);
await ok(c2, "read promise 0 after the release", "check", [P0]);
let x = await pr(P0, (y) => y.status !== "OPEN");
check(x.status === "MET" && x.notes_hash === (await notesHash(TAG_A)) && NOTES_A.toLowerCase().replace(/\s+/g, " ").includes(x.quote.toLowerCase()),
  `MET: notes pinned ${x.notes_hash.slice(0, 12)}…, quoted: “${x.quote}”`);
await fails("a kept promise refunds nobody", c2, "refund a backing of promise 0", "refund", [B0], { payee: a(a1) });
const w = await ok(c2, "pay the maintainer the pool of promise 0", "pay_maintainer", [P0], { payee: a(a0) });
check(BigInt((await pr(P0, (y) => BigInt(y.paid) > 0n)).paid) === 3n * p, "the whole 3x pool paid");

const left = due - now() + 30;
if (left > 0) { console.log(`waiting ${Math.ceil(left / 60)} min for promise 1's deadline…`); await sleep(left); }
await fails("no backing after the deadline", c2, "back promise 1 late", "back", [P1], { value: p });
await ok(c2, "read promise 1 after the deadline (pre-release only)", "check", [P1]);
x = await pr(P1, (y) => y.status !== "OPEN");
check(x.status === "MISSED" && x.answer === "prerelease", `MISSED: ${x.answer}, ${x.reason}`);
await fails("a missed promise pays no maintainer", c2, "pay the maintainer of promise 1", "pay_maintainer", [P1], { payee: a(a0) });
const r = await ok(c0, "refund the backer of promise 1", "refund", [B0 + 2], { payee: a(a1) });

const pays = [["paid", 3n * p, a(a0)], ["refund", p, a(a1)]];
for (const [i, [kind, amount, to]] of pays.entries()) {
  const q = await settled("get_payout", [pid + i], (y) => !!y?.kind);
  check(q.kind === kind && BigInt(q.amount) === amount && low(q.to) === low(to), `payout ${pid + i}: ${kind} ${amount} to ${to.slice(0, 8)}`);
}
for (const [i, t] of [w, r].entries()) await settle(pid + i, t, fromBlock, i === 0);
check(BigInt((await read("get_accounting")).unaccounted) === stray, `balance matches what the contract expects to hold (+${stray} from unexecuted or reverted txs)`);
console.log("contract", address, "promises", P0, P1, "tags", TAG_A, TAG_B);
