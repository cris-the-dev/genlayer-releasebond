"""Promising a release, backing it, validators reading the GitHub release, maintainer payout, pro rata refunds and payout settlement."""

import hashlib

import pytest

from tests.direct.conftest import AMOUNT, DAY, FEATURE, NOTES, QUOTE, TAG, back, chain_balance, now, promise, release, tick, to_hex

def check(vm, c, pid=0, **kw):
    release(vm, **kw)
    tick(vm)
    return c.check(pid)

def funded(vm, c, *who):
    for w in who:
        back(vm, c, w)
    chain_balance(vm, len(who) * AMOUNT)

def test_promise_reads_the_tag(rb, direct_alice):
    p = rb.get_promise(0)
    assert (p["status"], p["repo"], p["tag"], p["feature"], p["answer"], p["maintainer"].lower()) == ("OPEN", "acme/widget", TAG, FEATURE, "none", to_hex(direct_alice).lower())

def test_a_prerelease_can_be_promised_final(rb, direct_vm, direct_bob):
    assert promise(direct_vm, rb, direct_bob, status=200, prerelease=True) == 1

@pytest.mark.parametrize(
    "kw, msg",
    [
        ({"repo": "acme"}, "owner/name"),
        ({"repo": "a/b/c"}, "owner/name"),
        ({"tag": "../x"}, "owner/name"),
        ({"feature": "sync"}, "8-300"),
        ({"days": 0}, "within a year"),
        ({"days": 400}, "within a year"),
        ({"status": 200}, "already released"),
    ],
)
def test_promise_validation(kw, msg, rb, direct_vm, direct_bob):
    with direct_vm.expect_revert(msg):
        promise(direct_vm, rb, direct_bob, **kw)

def test_back_validation(rb, direct_vm, direct_bob):
    with direct_vm.expect_revert("send the backing"):
        back(direct_vm, rb, direct_bob, value=0)
    tick(direct_vm, 30 * DAY)
    with direct_vm.expect_revert("deadline passed"):
        back(direct_vm, rb, direct_bob)

def test_kept_promise_pays_the_maintainer(rb, direct_vm, direct_alice, direct_bob, direct_charlie, ledger):
    funded(direct_vm, rb, direct_bob, direct_charlie)
    with direct_vm.expect_revert("is OPEN"):
        rb.pay_maintainer(0)
    # Before the deadline, anything short of it changes nothing.
    assert check(direct_vm, rb, status=404) == "none"
    assert check(direct_vm, rb, prerelease=True) == "prerelease"
    assert check(direct_vm, rb, answer="not_covered") == "not_covered" and rb.get_promise(0)["status"] == "OPEN"
    assert check(direct_vm, rb) == "covered"
    p = rb.get_promise(0)
    assert (p["status"], p["quote"], p["notes_hash"]) == ("MET", QUOTE, hashlib.sha256(f"Widget {TAG}\n{NOTES}".encode()).hexdigest())
    with direct_vm.expect_revert("is MET"):
        rb.refund(0)
    with direct_vm.expect_revert("is MET"):
        check(direct_vm, rb)
    tick(direct_vm)
    assert rb.pay_maintainer(0) == 2 * AMOUNT and ledger.paid_to(direct_alice) == 2 * AMOUNT
    with direct_vm.expect_revert("nothing to pay"):
        rb.pay_maintainer(0)

def test_missed_refunds_each_backer_what_they_paid(rb, direct_vm, direct_bob, direct_charlie, ledger):
    back(direct_vm, rb, direct_bob, value=AMOUNT)
    back(direct_vm, rb, direct_charlie, value=3 * AMOUNT)
    chain_balance(direct_vm, 4 * AMOUNT)
    tick(direct_vm, 30 * DAY)
    deadline = rb.get_promise(0)["deadline"]
    assert check(direct_vm, rb, answer="not_covered", published=deadline - 60) == "not_covered" and rb.get_promise(0)["status"] == "MISSED"
    tick(direct_vm)
    assert rb.refund(1) == 3 * AMOUNT
    tick(direct_vm)
    assert rb.refund(0) == AMOUNT
    assert ledger.paid_to(direct_bob) == AMOUNT and ledger.paid_to(direct_charlie) == 3 * AMOUNT
    with direct_vm.expect_revert("already refunded"):
        rb.refund(0)
    with direct_vm.expect_revert("is MISSED"):
        rb.pay_maintainer(0)

@pytest.mark.parametrize("kw", [{"status": 404}, {"draft": True}, {"prerelease": True}])
def test_nothing_final_by_the_deadline_is_missed(kw, rb, direct_vm, direct_bob):
    funded(direct_vm, rb, direct_bob)
    tick(direct_vm, 30 * DAY)
    check(direct_vm, rb, **kw)
    assert rb.get_promise(0)["status"] == "MISSED"

def test_a_late_release_is_missed_even_if_it_covers_it(rb, direct_vm, direct_bob):
    funded(direct_vm, rb, direct_bob)
    deadline = rb.get_promise(0)["deadline"]
    tick(direct_vm, 31 * DAY)
    assert check(direct_vm, rb, published=deadline + 1) == "late" and rb.get_promise(0)["status"] == "MISSED"

def test_a_release_on_time_read_after_the_deadline_is_met(rb, direct_vm, direct_bob):
    funded(direct_vm, rb, direct_bob)
    deadline = rb.get_promise(0)["deadline"]
    tick(direct_vm, 31 * DAY)
    assert check(direct_vm, rb, published=deadline - 60) == "covered" and rb.get_promise(0)["status"] == "MET"

@pytest.mark.parametrize("kw, msg", [
    ({"quote": "Offline sync for every client."}, "not in the release notes"),
    ({"quote": "short"}, "not in the release notes"),
    ({"body": "x " * 10_001}, "over 20000"),
    ({"status": 503}, "unavailable"),
    ({"raw": "not json"}, "unavailable"),
])
def test_a_reading_that_does_not_hold_is_refused(kw, msg, rb, direct_vm, direct_bob):
    funded(direct_vm, rb, direct_bob)
    with direct_vm.expect_revert(msg):
        check(direct_vm, rb, **kw)
    assert rb.get_promise(0)["status"] == "OPEN"

def test_validator_checks_the_reading(rb, direct_vm):
    check(direct_vm, rb)
    stored = direct_vm._captured_validators[-1][0]
    assert direct_vm.run_validator() is True
    assert direct_vm.run_validator(leader_result={**stored, "answer": "not_covered", "quote": ""}) is False
    assert direct_vm.run_validator(leader_result={**stored, "hash": "00"}) is False
    assert direct_vm.run_validator(leader_result={**stored, "published": stored["published"] - 1}) is False
    assert direct_vm.run_validator(leader_result={**stored, "quote": "Offline sync for every client."}) is False
    assert direct_vm.run_validator(leader_result={**stored, "quote": QUOTE.upper()}) is True

def kept(vm, c, who):
    funded(vm, c, who)
    check(vm, c)
    tick(vm)
    c.pay_maintainer(0)

def test_delivered_payment_settles(rb, direct_vm, direct_bob, chain):
    kept(direct_vm, rb, direct_bob)
    tx, fin = chain.pay(rb, 0, "pay_maintainer", [0])
    assert rb.settle_payout(0, tx, fin) == "DELIVERED"
    with direct_vm.expect_revert("already settled"):
        rb.settle_payout(0, tx, fin)

def test_refund_settles(rb, direct_vm, direct_bob, chain):
    funded(direct_vm, rb, direct_bob)
    tick(direct_vm, 30 * DAY)
    check(direct_vm, rb, status=404)
    tick(direct_vm)
    rb.refund(0)
    tx, fin = chain.pay(rb, 0, "refund", [0])
    assert rb.settle_payout(0, tx, fin) == "DELIVERED"

def test_failed_payment_is_recoverable_by_the_maintainer(rb, direct_vm, direct_alice, direct_charlie, direct_bob, chain, ledger):
    kept(direct_vm, rb, direct_bob)
    tx, fin = chain.pay(rb, 0, "pay_maintainer", [0], delivered=False)
    assert rb.settle_payout(0, tx, fin) == "FAILED" and rb.get_recoverable(to_hex(direct_alice)) == AMOUNT
    direct_vm.sender = direct_alice
    tick(direct_vm)
    assert rb.recover(to_hex(direct_charlie)) == AMOUNT and ledger.paid_to(direct_charlie) == AMOUNT

@pytest.mark.parametrize("kw", [{"sender": "0x" + "66" * 20}, {"at": 1}, {"status": 5}, {"result": 2}, {"delivered": None}, {"method": "refund"}, {"args": [1]}])
def test_settle_rejects_a_transaction_that_is_not_this_payout(kw, rb, direct_vm, direct_bob, chain):
    kept(direct_vm, rb, direct_bob)
    method, a = kw.pop("method", "pay_maintainer"), kw.pop("args", [0])
    tx, fin = chain.pay(rb, 0, method, a, **{"delivered": False, **kw})
    with direct_vm.expect_revert():
        rb.settle_payout(0, tx, fin)

def test_views_page(rb, direct_vm, direct_bob):
    back(direct_vm, rb, direct_bob)
    assert rb.get_promises(0, 10)["total"] == 1 and rb.get_backings(0, 0, 10)["items"][0]["amount"] == AMOUNT
    assert rb.get_backings(1, 0, 10)["items"] == [] and rb.get_accounting()["expected_balance"] == AMOUNT
