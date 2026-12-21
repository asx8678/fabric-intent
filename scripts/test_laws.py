"""Independent offline models; no solver, service, or production effects."""
from itertools import accumulate, product
import unittest


INPUTS = tuple(product((0, 1), (False, True)))


def worker_laws(table):
    return (all(starts <= 1 for starts in table.values()),
            all(table[n, True] == 1 for n in (0, 1)),
            all(table[n, False] == n for n in (0, 1)))


def deliver(starts, delivered, create):
    if delivered and starts == 0:
        create()
        return starts + 1
    return starts


class WorkerTests(unittest.TestCase):
    def test_all_boolean_transitions(self):
        tables = [dict(zip(INPUTS, outputs)) for outputs in product((0, 1), repeat=4)]
        weak = [table for table in tables if all(worker_laws(table)[:2])]
        strong = [table for table in weak if all(worker_laws(table))]
        self.assertEqual((len(tables), len(weak), len(strong)), (16, 4, 1))
        guarded = {key: deliver(*key, lambda: None) for key in INPUTS}
        self.assertEqual(strong, [guarded])
        forget_on_loss = {key: int(key[1]) for key in INPUTS}
        always_one = dict.fromkeys(INPUTS, 1)
        for broken in (forget_on_loss, always_one):
            self.assertIn(broken, weak)
            self.assertNotIn(broken, strong)
        # Increment-on-retry is outside the Boolean output space.
        duplicate = {(n, delivered): n + delivered for n, delivered in INPUTS}
        self.assertFalse(worker_laws(duplicate)[0])

    def test_delivery_loss_retry_and_separate_creation_log(self):
        def replay(step):
            counts, created = [0], []
            for attempt, received in enumerate((True, False, True), 1):
                counts.append(step(counts[-1], received, lambda: created.append(attempt)))
            return counts, created

        def forget(n, received, create):
            return deliver(n, received, create) if received else 0

        def create_again(n, received, create):
            return deliver(0, received, create) if received else n

        self.assertEqual(replay(deliver), ([0, 1, 1, 1], [1]))
        self.assertEqual(replay(forget), ([0, 1, 0, 1], [1, 3]))
        # Same stored counts as the correct model, different simulated effects.
        self.assertEqual(replay(create_again), ([0, 1, 1, 1], [1, 3]))


class GrantTests(unittest.TestCase):
    def test_every_event_has_one_authorized_outcome(self):
        # Independent event table: (next live, write increment) for the Boolean model.
        bits = (False, True)
        for live, cancel, request in product(bits, repeat=3):
            with self.subTest(live=live, cancel=cancel, request=request):
                if cancel or not live:
                    expected = (False, 0)
                elif request:
                    expected = (True, 1)
                else:
                    expected = (True, 0)
                # The old implications also allow an idle write or a lost grant.
                weak = {(keep, delta) for keep, delta in product(bits, (0, 1))
                        if ((live and not cancel) or (not keep and delta == 0))
                        and (not live or cancel or not request or delta == 1)}
                strong = {out for out in weak if out[0] == (live and not cancel)
                          and out[1] == int(live and request and not cancel)}
                self.assertEqual(strong, {expected})
                if live and not cancel and not request:
                    self.assertIn((True, 1), weak)
                    self.assertIn((False, 0), weak)


def charge(cap, spent, cost, *, reject_zero=False):
    admitted = cost <= cap - spent and not (reject_zero and cost == 0)
    return admitted, spent + cost if admitted else spent


class ChargeTests(unittest.TestCase):
    def test_balances_cannot_detect_zero_cost_refusals(self):
        # For 0 <= spent <= cap, cost <= cap - spent iff spent + cost <= cap.
        # The mutant refuses only additional zero-cost charges; balances cannot differ.
        # Execution coverage is exhaustive only on this grid.
        refusals = []
        for cap in range(4):
            for spent, cost in product(range(cap + 1), range(5)):
                total = spent + cost
                expected = (True, total) if total <= cap else (False, spent)
                self.assertEqual(charge(cap, spent, cost), expected)
                decision, balance = charge(cap, spent, cost, reject_zero=True)
                self.assertEqual(balance, expected[1])
                if decision != expected[0]:
                    refusals.append((cap, spent, cost))
        self.assertEqual(refusals, [(cap, n, 0) for cap in range(4) for n in range(cap + 1)])

    def test_cap_only_clamping_and_rejection_are_different(self):
        # Exact naturals: zero is legal and min(cap, ...) never exceeds cap.
        # Doing nothing also preserves the bound, but misses a positive charge.
        cap = 5

        def replay(step):
            return list(accumulate((2, 4), step, initial=0))

        self.assertEqual(replay(lambda n, c: min(cap, n + c)), [0, 2, 5])
        self.assertEqual(replay(lambda n, c: n), [0, 0, 0])
        self.assertEqual(replay(lambda n, c: n + min(cap, c)), [0, 2, 6])
        self.assertEqual(replay(lambda n, c: charge(cap, n, c)[1]), [0, 2, 2])
