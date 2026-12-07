# ReleaseBond — back a release promise, paid when the release ships

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Open-source users pay for features on trust: a bounty or a sponsorship goes out
before anything ships. **ReleaseBond** turns "ship release vX with feature Y by
date" into an escrow. The maintainer names the GitHub repo, the tag, the feature
and the deadline; backers fund it. GenLayer validators read the GitHub release
for that tag and decide: it exists, is final (not a draft or pre-release), was
published before the deadline, and its notes cover the feature, with the line
quoted and the notes' SHA-256 pinned. Kept: the pool is paid to the maintainer.
Otherwise each backer is refunded what they put in.

```
maintainer ── promise(repo, tag, feature, deadline) ─▶ ReleaseBond
              validators read the tag: already released ─▶ refused
backer     ── back(promise) + any amount                          before the deadline
anyone     ── check(promise)                                       reads api.github.com/repos/{repo}/releases/tags/{tag}
              final, on time, notes cover it (+ quote, notes hash) ─▶ MET
              published late, or nothing covering it after the deadline ─▶ MISSED
              before the deadline, anything else ─▶ nothing changes
anyone     ── pay_maintainer(promise) ─▶ the pool, when MET
anyone     ── refund(backing) ─▶ that backing, when MISSED
anyone     ── settle_payout(payout, tx, finalize_tx) / payee ── recover(to)
```

## Live deployment

App: https://releasebond.cristhedev.com (promises, backers, the quoted line and every action; source in [`app/`](app/))  
Testnet Bradbury Phase 3 (chainId 4221, GenVM v0.4): [0xa19aDF2cbc05284b45a72F6dEf218DE47751e1bB](https://explorer-bradbury.genlayer.com/address/0xa19aDF2cbc05284b45a72F6dEf218DE47751e1bB)

## Bradbury evidence

Run by [`tests/integration/bradbury.mjs`](tests/integration/bradbury.mjs) on Bradbury Phase 3 (all checks passed). Contract `0xa19aDF2cbc05284b45a72F6dEf218DE47751e1bB` (deploy [`0x3ac5bfcb…`](https://explorer-bradbury.genlayer.com/tx/0x3ac5bfcb1d149c4be9fe06b91f3355c2f5102605a02aec4cda7e02254a7c283f)), code `build/release_bond.py` (sha256 `b0e932ea…`). Three accounts: the maintainer and two backers; amounts are multiples of 0.0001 GEN. The demo releases were published on this repository during the run with `gh release create`: [`demo-v1.1.60191`](https://github.com/cris-the-dev/genlayer-releasebond/releases/tag/demo-v1.1.60191) (final, notes cover offline sync) for promise **#0**, and [`demo-v1.2.60191`](https://github.com/cris-the-dev/genlayer-releasebond/releases/tag/demo-v1.2.60191) (pre-release only) for promise **#1**, whose deadline was 8 minutes after it was made.

| Step | Transaction | Outcome |
|---|---|---|
| promise 0: cris-the-dev/genlayer-releasebond demo-v1.1.60191 ships offline sync for the mobile client | [`0xce621ce4…`](https://explorer-bradbury.genlayer.com/tx/0xce621ce492150108c578db3ac9b2219e6b8a2a8d1687bcac882491ae0b843807) | ok |
| promise 1: cris-the-dev/genlayer-releasebond demo-v1.2.60191 ships CSV export (short deadline) | [`0x31d92f1d…`](https://explorer-bradbury.genlayer.com/tx/0x31d92f1df00130aefb4eeb1897ad77f27c7e6a352164405e0ef3a0bd8f2d723a) | ok: 2 promises OPEN |
| back promise 0 with 1x | [`0x357e7903…`](https://explorer-bradbury.genlayer.com/tx/0x357e790394d73cb14e4721599da1bfdb6731ef2af0b5c01d86ed5efd5f3162df) | ok |
| back promise 0 with 2x | [`0xcbe3115b…`](https://explorer-bradbury.genlayer.com/tx/0xcbe3115b0779a51e6686a02c5660fee9d16a1fdcc1aea15ee185d0aa8082d28f) | ok |
| back promise 1 with 1x | [`0xf8377641…`](https://explorer-bradbury.genlayer.com/tx/0xf8377641091cad5032331bd3d13b8171787127fd475da3d090ec7a22389c5e73) | ok |
| read promise 0 before the release | [`0x64833a50…`](https://explorer-bradbury.genlayer.com/tx/0x64833a5020a9145cd614f0e57b6d18eac4efd19727f371574df554fb18682e40) | ok: no release yet: still OPEN |
| promise the released tag | [`0xd0e736d6…`](https://explorer-bradbury.genlayer.com/tx/0xd0e736d62a9744da7084e20e66fd624c6e5276dd64922858abd000a2596fa7b8) | rejected: a tag already released cannot be promised |
| read promise 0 after the release | [`0x33cb191c…`](https://explorer-bradbury.genlayer.com/tx/0x33cb191cb34484bf3c0dace0a9ceaa41d33643a45ecd89644fd902bed045418e) | ok: MET: notes pinned 5a7350994393…, quoted: “Offline sync for the mobile client: edits made offline are queued and synced when you reconnect.” |
| refund a backing of promise 0 | [`0x09f5eb5f…`](https://explorer-bradbury.genlayer.com/tx/0x09f5eb5fa3a2554fbee51da8d2113d6b84e04b54ac6dda457ceebfd8caf7cf34) | rejected: a kept promise refunds nobody |
| pay the maintainer the pool of promise 0 | [`0x6d5a5851…`](https://explorer-bradbury.genlayer.com/tx/0x6d5a585177f740c4ee122df60dd947a8804c8e0fbc4170f592ae45e53fac722a) | ok: the whole 3x pool paid |
| back promise 1 late | [`0xf5ad7546…`](https://explorer-bradbury.genlayer.com/tx/0xf5ad754605cdd54a0a131aa3731373c5dc34bd43830ed3ff0a68667325da5cab) | rejected: no backing after the deadline |
| read promise 1 after the deadline (pre-release only) | [`0x577d87cb…`](https://explorer-bradbury.genlayer.com/tx/0x577d87cb98b83189bcb952fd60d1a744b00771e9f102221c5c05adc74043c705) | ok: MISSED: prerelease, The release is a pre-release. |
| pay the maintainer of promise 1 | [`0x85645fa5…`](https://explorer-bradbury.genlayer.com/tx/0x85645fa58b0fd6c14b319af975f0d1b74848b5040cb0194a1c9f0b6aa3ebf40e) | rejected: a missed promise pays no maintainer |
| refund the backer of promise 1 | [`0x76a881c5…`](https://explorer-bradbury.genlayer.com/tx/0x76a881c5e3f6ac7783f568b12b0ae115b6884cd343fa55571b1a7d7bf076f716) | ok |


Every payout was settled from its own transfer once the paying transaction finalized:

| Payout | Kind | Finalized by | `settle_payout` | Result |
|---|---|---|---|---|
| 0 | paid 0.0003 GEN to the maintainer | [`0x18116eda…`](https://explorer-bradbury.genlayer.com/tx/0x18116edaaddc2ff0ceb62ba35312fe0daa7932f43ba6a69247cc645748079ac9) | [`0x7e7e6c20…`](https://explorer-bradbury.genlayer.com/tx/0x7e7e6c20cf1290e3371402e994fc26228c89f5b309cddc977d928b400506fe57) | DELIVERED |
| 1 | refund 0.0001 GEN to the backer | [`0x3b71b752…`](https://explorer-bradbury.genlayer.com/tx/0x3b71b752b88560b092e2fdc6791d65e7301bd1395f65e8c9f5dba932dfbcc401) | [`0x2dc845b1…`](https://explorer-bradbury.genlayer.com/tx/0x2dc845b16620faf4293d9b2dba462c3fb57a3bacfdaacd65342748cd5af28d02) | DELIVERED |

Settling the same payout again is rejected ([`0x40c6330d…`](https://explorer-bradbury.genlayer.com/tx/0x40c6330d7aa1a5cfd0e69b80294ccfc4cc3a1ac6a554e45bb39e71630a3843d4)). Afterwards the contract holds exactly what it expects plus 0.0001 GEN sent with the backing that reverted (after the deadline): Bradbury still moves such a call's value into the contract, and `get_accounting` reports it as unaccounted.

## How a promise resolves

1. **The release, from GitHub's API.** Validators fetch the tag's release. None,
   or a draft: no release. A pre-release: not final. Published after the
   deadline: late, missed whatever the notes say.
2. **One narrow question.** For a final, on-time release the LLM sees the
   promised feature and the release name and notes, fenced as data: do the notes
   say this release ships the feature? "Planned", "partial" or behind an unshipped
   flag is not covered. Notes over 20,000 characters are refused, never cut.
3. **Consensus on the answer, the publish time and the notes hash, quote checked
   by text.** Each validator reads the release itself; a "covered" counts only if
   the leader's quote is in its own copy of the notes.
4. **No promise on a known result.** Making a promise reads the tag first and
   refuses one already released (a pre-release is fine).

## Where the money goes

- Backings stay in the contract until the promise ends. They leave as:
  - **paid**: the whole pool to the maintainer, when MET;
  - **refund**: each backing back to its backer, when MISSED.
- Anyone can trigger either; the money always goes to the maintainer or backer.

## Payments and settlement

Every transfer is a recorded payout (sender and creation time). `settle_payout(payout_id, tx_hash, finalize_tx)`
has validators read the paying transaction (this contract's paying method for that payout, by the recorded
sender at the recorded time, finalized with a successful result) and its finalization, and check the
transfer was executed: `DELIVERED`, or `FAILED` and recoverable by the payee with `recover(to)`.
`get_accounting` is informational only.

## Limits

- Validators read the notes, not the code: a release that claims a feature it
  does not ship is a matter of trust in the maintainer.
- GitHub's unauthenticated API is rate limited and cached for up to a minute;
  a reading right after publishing may still see the old state. Check again.
- A release deleted after the promise is MET changes nothing; one deleted before
  is read as missing.
- The maintainer is the address that makes the promise.

## The app

https://releasebond.cristhedev.com ([`app/`](app/)) reads finalized state and treats a write as done only when it is `FINALIZED` with `FINISHED_WITH_RETURN`
and reading the contract back shows the change. GEN amounts use BigInt only. Back appears only before the deadline; "read the release" while open;
pay only for a kept, unpaid promise; refund only for held backings of a missed one. `node app/check-actions.mjs app/index.html` (CI) asserts the controls.

## API

| Method | Who | Notes |
|---|---|---|
| `promise(repo, tag, feature, deadline)` | anyone (the maintainer) | repo `owner/name`, tag up to 60 chars, feature 8–300 chars, deadline within a year; tag not released yet |
| `back(promise_id)` payable | anyone | any amount, before the deadline |
| `check(promise_id)` | anyone | returns the answer: none, prerelease, late, covered, not_covered |
| `pay_maintainer(promise_id)` | anyone | the pool, when MET |
| `refund(backing_id)` | anyone | that backing, when MISSED |
| `settle_payout(payout_id, tx_hash, finalize_tx)` / `recover(to)` | anyone / payee | |
| `get_promise`, `get_promises`, `get_backing`, `get_backings`, `get_payout`, `get_payouts`, `get_accounting`, `get_recoverable` | view | |

## Run

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
genvm-lint check contracts/release_bond.py
pytest tests/direct -v                         # 34 tests
python deploy/shrink.py contracts/release_bond.py build/release_bond.py --pack
node tests/integration/bradbury.mjs build/release_bond.py   # needs gh logged in to the repo's owner
```

Bradbury rejects deploys above ~20 KB; deploy the packed build (29.1 KB → 8.3 KB). CI re-runs the direct tests on it.

## Tests (34 direct)

- **Promising**: the tag is read; a final release is refused, a pre-release accepted; repo, tag, feature and deadline validation.
- **Backing**: amount and deadline.
- **Resolution**: covered on time is MET with quote and notes hash; nothing final by the deadline, a pre-release or notes that do not cover it after the deadline are MISSED; a late release is MISSED even if it covers the feature; an on-time release read after the deadline is MET; a quote not in the notes is an LLM error; notes over the limit are refused.
- **Money**: the maintainer is paid once, only when MET; each backing refunded its own amount, once, only when MISSED.
- **Settlement**: delivered and failed payouts, recovery by the payee, a transaction that is not this payout is rejected.

## License

MIT
