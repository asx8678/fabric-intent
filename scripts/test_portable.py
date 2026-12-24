"""Execute the shipped Python example, not a test-only translation."""
import asyncio
import json
from pathlib import Path
import unittest


class PythonGuard(unittest.IsolatedAsyncioTestCase):
    async def test_live_boundaries(self):
        source = (Path(__file__).resolve().parents[1] / 'references/adapters/guard.md').read_text()
        self.assertIn('<!-- example:python-guard -->', source)
        block = source.split('<!-- example:python-guard -->')[1].split('```python\n')[1].split('```')[0]
        scope = {}
        exec(compile(block, 'portable-python', 'exec'), scope)
        for mode, steps in [('local', ['dispatch']), ('shared', ['get', 'put', 'get', 'submit'])]:
            contract = dict(operation='op', contract='c', revision='rev')
            check = dict(rid='R1', id='one', source='trusted', expected='ok')
            pin = json.dumps(dict(contract, mode=mode, checks=[check], requirements=['R1']))
            rows = [dict(contract, **check, actual='ok', ref='r', status='observed')]
            for revoke in range(len(steps)+1):
                trace = []
                row = dict(key='fi/operations/op', version=2, value=dict(contract, state='open'))
                live = dict(pin=pin, rows=rows, authorized=True, prior='clear', coordinate=True)
                async def inspect():
                    snap = live.copy()
                    if revoke == len(trace)+1:
                        asyncio.get_running_loop().call_soon(live.update, {'authorized': False})
                        await asyncio.sleep(0)
                    return snap
                async def get(args):
                    trace.append('get')
                    return row.copy()
                async def put(args):
                    self.assertEqual(args['ifVersion'], row['version'])
                    trace.append('put')
                    row.update(version=3, value=args['value'])
                    return row.copy()
                async def dispatch(*args):
                    trace.append('dispatch')
                    return True
                async def submit(ticket):
                    self.assertEqual(ticket['version'], row['version'])
                    trace.append('submit')
                    return {'admitted': True, 'result': True}
                io = dict(inspect=inspect, current=lambda: live, attempt='id', store=dict(get=get, put=put),
                          dispatch=dispatch, dispatchIfCurrent=submit)
                result = await scope['guarded'](pin, io)
                self.assertEqual(result['admission'], 'HOLD' if revoke else 'ACCEPT')
                self.assertEqual(trace, steps[:revoke-1] if revoke else steps)
                self.assertEqual(scope['evaluate'](json.loads(pin), [dict(rows[0], actual='wrong')]), 'REVISE')
                self.assertEqual(scope['evaluate'](json.loads(pin), []), 'HOLD')
                self.assertEqual((await scope['guarded'](pin, dict(io, current=None)))['admission'], 'HOLD')

    async def test_shared_recovery_and_precondition_parity(self):
        source = (Path(__file__).resolve().parents[1] / 'references/adapters/guard.md').read_text()
        block = source.split('<!-- example:python-guard -->')[1].split('```python\n')[1].split('```')[0]
        scope = {}
        exec(compile(block, 'portable-python', 'exec'), scope)
        guarded = scope['guarded']
        contract = dict(operation='op', contract='c', revision='rev')
        check = dict(rid='R1', id='one', source='trusted', expected='ok')
        pin = json.dumps(dict(contract, mode='shared', checks=[check], requirements=['R1']))
        rows = [dict(contract, **check, actual='ok', ref='r', status='observed')]
        def make_live():
            return dict(pin=pin, rows=rows, authorized=True, prior='clear', coordinate=True)
        def open_row():
            return dict(key='fi/operations/op', version=1, value=dict(contract, state='open'))

        # Store omitted fails with coordination and zero inspect calls.
        inspect_calls = 0
        async def inspect_count():
            nonlocal inspect_calls
            inspect_calls += 1
            return make_live()
        res_no_store = await guarded(pin, dict(inspect=inspect_count, current=make_live, attempt='a1',
                                               dispatchIfCurrent=lambda c: {'admitted': True}))
        self.assertEqual(res_no_store, {'admission': 'HOLD', 'reason': 'coordination'})
        self.assertEqual(inspect_calls, 0)

        # Missing store entry returns not claimable without throwing.
        async def inspect_ok():
            return make_live()
        async def get_none(_):
            return None
        async def put_unused(a):
            return open_row()
        async def submit_ok(_):
            return {'admitted': True, 'result': True}
        res_missing = await guarded(pin, dict(inspect=inspect_ok, current=make_live, attempt='a1',
                                              store=dict(get=get_none, put=put_unused), dispatchIfCurrent=submit_ok))
        self.assertEqual(res_missing, {'admission': 'HOLD', 'reason': 'not claimable'})

        # Stale put response returns claim uncertain; reconcile.
        async def get_open(_):
            return open_row()
        async def put_stale(a):
            return dict(key=a['key'], version=1, value=a['value'])
        res_stale = await guarded(pin, dict(inspect=inspect_ok, current=make_live, attempt='a1',
                                            store=dict(get=get_open, put=put_stale), dispatchIfCurrent=submit_ok))
        self.assertEqual(res_stale, {'admission': 'HOLD', 'reason': 'claim uncertain; reconcile'})

        # Revoke after put returns claim written; reconcile.
        row = open_row()
        live = make_live()
        n = 0
        async def inspect_revoke():
            nonlocal n
            n += 1
            if n == 3:
                live['authorized'] = False
            return live.copy()
        async def get_row(_):
            return row.copy()
        async def put_row(a):
            row.update(version=2, value=a['value'])
            return row.copy()
        res_rev = await guarded(pin, dict(inspect=inspect_revoke, current=lambda: live, attempt='a1',
                                          store=dict(get=get_row, put=put_row), dispatchIfCurrent=submit_ok))
        self.assertEqual(res_rev, {'admission': 'HOLD', 'reason': 'claim written; reconcile'})

        # Shared dispatch admitted: False returns shared dispatch not confirmed; reconcile.
        row = open_row()
        async def submit_false(_):
            return {'admitted': False}
        res_not_adm = await guarded(pin, dict(inspect=inspect_ok, current=make_live, attempt='a1',
                                              store=dict(get=get_row, put=put_row), dispatchIfCurrent=submit_false))
        self.assertEqual(res_not_adm, {'admission': 'HOLD', 'reason': 'shared dispatch not confirmed; reconcile'})
