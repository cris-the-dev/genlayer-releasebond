// Asserts which ReleaseBond app controls appear per promise state, time and backing, and that GEN amounts are exact
// (run: node app/check-actions.mjs app/index.html).
import { readFileSync } from "node:fs";
const html = readFileSync(process.argv[2], "utf8");
const js = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const body = js.slice(js.indexOf("function actions"), js.indexOf("async function show"));
const gl = readFileSync(new URL("./gl.js", import.meta.url), "utf8");
const pick = (name) => gl.slice(gl.indexOf(`export const ${name} =`), gl.indexOf("\n};\n", gl.indexOf(`export const ${name} =`)) + 3).replace("export ", "");
const { gen, toWei } = new Function(`${pick("gen")}\n${pick("toWei")}\nreturn { gen, toWei };`)();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const line = (name) => js.match(new RegExp(`const ${name} = .*;`))[0];
const make = new Function("esc", "gen", "B", "short", "EXPLORER", "ctx", `let me = ctx.me; const view = ctx.view; const when = (t) => String(t); ${line("addr")} ${line("ANSWER")} ${body}; return { actions, backings, ruling, refundable };`);
const DUE = 2000, P = 10n ** 15n;
const mk = { id: 0, status: "OPEN", answer: "none", quote: "", reason: "", notes_hash: "", pool: 3n * P, paid: 0n, refunded: 0n, deadline: DUE, backers: 2, published: 0 };
const bs = [{ id: 0, backer: "0xA", amount: P, status: "HELD" }, { id: 1, backer: "0xB", amount: 2n * P, status: "HELD" }];
const fns = (me) => make(esc, gen, BigInt, (a) => a, "x", { me, view: { backings: bs } });
const run = (me, m = {}, now = 10, recov = 0) => fns(me).actions({ ...mk, ...m }, recov, now);
const has = (s, f) => s.includes(`data-form="${f}"`);
const check = (name, ok) => { console.log(ok ? "ok  " : "FAIL", name); if (!ok) process.exitCode = 1; };

check("no wallet: prompt only", run(null).includes("Connect a wallet") && !run(null).includes("form"));
check("back only while open and before the deadline", has(run("0xA"), "back") && !has(run("0xA", {}, DUE), "back") && !has(run("0xA", { status: "MET" }), "back"));
check("read the release while open, also after the deadline", has(run("0xA"), "check") && has(run("0xA", {}, DUE), "check") && !has(run("0xA", { status: "MISSED" }), "check"));
check("pay the maintainer only when kept and unpaid", has(run("0xA", { status: "MET" }), "pay") && !has(run("0xA", { status: "MET", paid: 3n * P }), "pay") && !has(run("0xA", { status: "MISSED" }), "pay"));
check("recover only with a failed transfer", has(run("0xX", {}, 10, 5n), "recover") && !run("0xX", {}, 10, 0n).includes("recover"));
const c = fns("0xX").refundable;
check("refund: held backings of a missed promise only", c({ ...mk, status: "MISSED" }, bs[0]) && !c({ ...mk, status: "MET" }, bs[0]) && !c({ ...mk, status: "MISSED" }, { ...bs[0], status: "PAID" }));
check("backings: refund button only with a wallet", !fns(null).backings({ ...mk, status: "MISSED" }).includes("data-act") && fns("0xX").backings({ ...mk, status: "MISSED" }).includes('data-act="refund"'));
const r = fns("0xX").ruling;
check("ruling: quote escaped; missed explained", r({ ...mk, status: "MET", quote: "<b>", notes_hash: "ab" }).includes("&lt;b&gt;") && r({ ...mk, status: "MISSED", answer: "late" }).includes("after the deadline"));
check("exact amounts", gen(10n ** 14n) === "0.0001" && toWei("0.009007199254740993") === 9007199254740993n);
