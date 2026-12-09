import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';
import express from 'express';
import { parseInstrumentDump, createContractsStore, istDate } from '../server/kite/contracts.js';
import { createContractsRouter } from '../server/kite/contractsRoutes.js';
import { fakeAuth, approvedUser } from './helpers/fakeAuth.js';
import { listen } from './helpers/http.js';

const HEADER = 'instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange';
const NFO = [
    HEADER,
    '13520898,52816,NIFTY26D1525950CE,"NIFTY",0,2026-12-15,25950,0.05,65,CE,NFO-OPT,NFO',
    '13521154,52817,NIFTY26D1525950PE,"NIFTY",0,2026-12-15,25950,0.05,65,PE,NFO-OPT,NFO',
    '13000002,50781,NIFTY26D0825950CE,"NIFTY",0,2026-12-08,25950,0.05,65,CE,NFO-OPT,NFO', // expired
    '13000258,50782,NIFTY26DECFUT,"NIFTY",0,2026-12-29,0,0.1,65,FUT,NFO-FUT,NFO', // future, not an option
    '13000514,50783,MIDCPNIFTY26D1513000CE,"MIDCPNIFTY",0,2026-12-15,13000,0.05,120,CE,NFO-OPT,NFO', // not tracked
    '13000770,50784,BANKNIFTY26DEC57000CE,"BANKNIFTY",0,2026-12-29,57000,0.05,30,CE,NFO-OPT,NFO',
    '',
].join('\n');
const BFO = [
    HEADER,
    '211073797,824507,SENSEX26D1084400CE,"SENSEX",0,2026-12-10,84400,0.05,20,CE,BFO-OPT,BFO',
    '211000005,824000,BANKEX26DEC60000PE,"BANKEX",0,2026-12-30,60000,0.05,30,PE,BFO-OPT,BFO',
].join('\n');

// 2026-12-09 10:00 IST
const NOW = Date.parse('2026-12-09T04:30:00Z');

function fakeKite({ fail = false } = {}) {
    const calls = [];
    const fetchImpl = async (url) => {
        calls.push(String(url));
        if (fail) return new Response('nope', { status: 503 });
        if (String(url).endsWith('/NFO')) return new Response(NFO);
        if (String(url).endsWith('/BFO')) return new Response(BFO);
        throw new Error(`unexpected fetch ${url}`);
    };
    return { fetchImpl, calls };
}

const quiet = { log() {}, error() {} };

test('istDate uses India time', () => {
    assert.equal(istDate(Date.parse('2026-12-09T18:29:00Z')), '2026-12-09');
    assert.equal(istDate(Date.parse('2026-12-09T18:31:00Z')), '2026-12-10');
});

test('parseInstrumentDump keeps live index options only, in the app format', () => {
    const rows = parseInstrumentDump(NFO, 'NFO', '2026-12-09');
    assert.deepEqual(rows, [
        { t: '52816', i: 13520898, s: 'NIFTY', e: '2026-12-15T14:30:00', st: '25950.00000', p: 'CE' },
        { t: '52817', i: 13521154, s: 'NIFTY', e: '2026-12-15T14:30:00', st: '25950.00000', p: 'PE' },
        { t: '50784', i: 13000770, s: 'BANKNIFTY', e: '2026-12-29T14:30:00', st: '57000.00000', p: 'CE' },
    ]);
    const bse = parseInstrumentDump(BFO, 'BFO', '2026-12-09');
    assert.deepEqual(bse.map((r) => [r.s, r.e]), [['BSX', '2026-12-10T00:00:00'], ['BKX', '2026-12-30T00:00:00']]);
});

test('parseInstrumentDump rejects an unexpected header', () => {
    assert.throws(() => parseInstrumentDump('a,b,c\n1,2,3', 'NFO', '2026-12-09'), /unexpected columns/);
});

test('store caches within a day and refetches on a new IST day', async () => {
    let t = NOW;
    const kite = fakeKite();
    const store = createContractsStore({ fetchImpl: kite.fetchImpl, now: () => t, log: quiet });
    const a = await store.get();
    assert.equal(a.contracts.length, 5);
    assert.equal(kite.calls.length, 2);
    t += 60 * 60 * 1000;
    await store.get();
    assert.equal(kite.calls.length, 2, 'served from cache');
    t = Date.parse('2026-12-10T03:00:00Z'); // next morning IST
    const b = await store.get();
    assert.equal(kite.calls.length, 4);
    assert.equal(b.day, '2026-12-10');
    assert.ok(!b.contracts.some((c) => c.e.startsWith('2026-12-09')));
});

test('store keeps the last good list when a refresh fails, and throttles retries', async () => {
    let t = NOW;
    let fail = false;
    const kite = fakeKite();
    const fetchImpl = (url) => (fail ? fakeKite({ fail: true }).fetchImpl(url) : kite.fetchImpl(url));
    const store = createContractsStore({ fetchImpl, now: () => t, log: quiet });
    const good = await store.get();
    fail = true;
    t += 7 * 60 * 60 * 1000; // past the refresh interval
    assert.equal(await store.get(), good);
    assert.equal(await store.get(), good);
});

test('store with nothing loaded reports the failure', async () => {
    const store = createContractsStore({ fetchImpl: fakeKite({ fail: true }).fetchImpl, now: () => NOW, log: quiet });
    await assert.rejects(store.get(), /HTTP 503/);
    await assert.rejects(store.get(), /retrying shortly/);
});

async function serve(contracts) {
    const { auth } = fakeAuth({ user: approvedUser });
    const app = express();
    app.use(createContractsRouter({ auth, contracts }));
    return listen(app);
}

test('GET /api/contracts requires sign-in and serves gzip JSON', async () => {
    const store = createContractsStore({ fetchImpl: fakeKite().fetchImpl, now: () => NOW, log: quiet });
    const srv = await serve(store);
    try {
        const anon = await fetch(`${srv.url}/api/contracts`);
        assert.equal(anon.status, 401);

        const res = await fetch(`${srv.url}/api/contracts`, { headers: { Authorization: 'Bearer test:user:s1' } });
        assert.equal(res.status, 200);
        const body = await res.json(); // fetch decodes gzip
        assert.equal(body.day, '2026-12-09');
        assert.equal(body.contracts.length, 5);

        const snap = await store.get();
        assert.deepEqual(JSON.parse(zlib.gunzipSync(snap.gzip)), body);
    } finally {
        await srv.close();
    }
});

test('GET /api/contracts reports a Zerodha failure', async () => {
    const store = createContractsStore({ fetchImpl: fakeKite({ fail: true }).fetchImpl, now: () => NOW, log: quiet });
    const srv = await serve(store);
    try {
        const res = await fetch(`${srv.url}/api/contracts`, { headers: { Authorization: 'Bearer test:user:s1' } });
        assert.equal(res.status, 502);
        assert.equal((await res.json()).code, 'kite_error');
    } finally {
        await srv.close();
    }
});
