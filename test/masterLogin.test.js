import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createMasterLogin } from '../server/auth/masterLogin.js';
import { createMasterRouter } from '../server/auth/masterRoutes.js';
import { createAuthMiddleware } from '../server/auth/middleware.js';
import { listen } from './helpers/http.js';

const SECRET = 'hub-secret-for-tests';
const master = createMasterLogin({ username: 'siddhu', password: 'siddhu123', hubSharedSecret: SECRET });
// Supabase path must never be reached for master tokens.
const verify = async () => { throw new Error('supabase verify should not be called'); };
const profiles = { get: async () => { throw new Error('profile lookup should not be called'); }, bust() {} };

async function serve(m = master) {
    const app = express();
    app.use(express.json());
    app.use(createMasterRouter({ master: m }));
    const auth = createAuthMiddleware({ verify, profiles, master: m });
    app.get('/a', ...auth.requireAdmin, (req, res) => res.json({ ok: true, userId: req.auth.userId }));
    return listen(app);
}
const login = (url, body) => fetch(`${url}/api/master-login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

test('right credentials → token that passes requireAdmin without Supabase', async () => {
    const srv = await serve();
    try {
        const res = await login(srv.url, { username: 'siddhu', password: 'siddhu123' });
        assert.equal(res.status, 200);
        const { token, user } = await res.json();
        assert.equal(user.name, 'siddhu');
        assert.ok(token.startsWith('master.'));
        const a = await fetch(`${srv.url}/a`, { headers: { Authorization: `Bearer ${token}` } });
        assert.equal(a.status, 200);
        assert.equal((await a.json()).userId, 'master');
    } finally { await srv.close(); }
});

test('wrong password or username → 401', async () => {
    const srv = await serve();
    try {
        assert.equal((await login(srv.url, { username: 'siddhu', password: 'nope' })).status, 401);
        assert.equal((await login(srv.url, { username: 'other', password: 'siddhu123' })).status, 401);
        assert.equal((await login(srv.url, {})).status, 401);
    } finally { await srv.close(); }
});

test('tampered or foreign-secret token → 401', async () => {
    const srv = await serve();
    try {
        const { token } = master.issue();
        const tampered = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
        const other = createMasterLogin({ username: 'siddhu', password: 'siddhu123', hubSharedSecret: 'different' }).issue().token;
        for (const t of [tampered, other, 'master.x.y', 'master.']) {
            const a = await fetch(`${srv.url}/a`, { headers: { Authorization: `Bearer ${t}` } });
            assert.equal(a.status, 401, t);
        }
    } finally { await srv.close(); }
});

test('expired token → rejected', () => {
    let t = 1_000;
    const m = createMasterLogin({ username: 'siddhu', password: 'siddhu123', hubSharedSecret: SECRET, now: () => t });
    const { token } = m.issue();
    assert.ok(m.verify(token));
    t += 31 * 24 * 60 * 60 * 1000;
    assert.equal(m.verify(token), null);
});

test('not configured → login 404, master tokens rejected', async () => {
    const off = createMasterLogin({ username: '', password: '', hubSharedSecret: SECRET });
    assert.equal(off.enabled, false);
    const srv = await serve(off);
    try {
        assert.equal((await login(srv.url, { username: 'siddhu', password: 'siddhu123' })).status, 404);
        const a = await fetch(`${srv.url}/a`, { headers: { Authorization: `Bearer ${master.issue().token}` } });
        assert.equal(a.status, 401);
    } finally { await srv.close(); }
});

test('parseMasterUsers reads name:password pairs', async () => {
    const { parseMasterUsers } = await import('../server/auth/masterLogin.js');
    assert.deepEqual(parseMasterUsers(' siddhu1:second-pass , b:p:q,bad,:x,y:'), [
        { username: 'siddhu1', password: 'second-pass' },
        { username: 'b', password: 'p:q' },
    ]);
    assert.deepEqual(parseMasterUsers(''), []);
});

test('extra accounts from MASTER_USERS sign in under their own name', async () => {
    const { parseMasterUsers } = await import('../server/auth/masterLogin.js');
    const multi = createMasterLogin({
        username: 'siddhu', password: 'siddhu123',
        users: parseMasterUsers('siddhu1:second-pass'), hubSharedSecret: SECRET,
    });
    const srv = await serve(multi);
    try {
        const res = await login(srv.url, { username: 'siddhu1', password: 'second-pass' });
        assert.equal(res.status, 200);
        const { token, user } = await res.json();
        assert.equal(user.name, 'siddhu1');
        assert.equal(multi.verify(token).name, 'siddhu1');
        assert.equal(multi.profile('s', 'siddhu1').full_name, 'siddhu1');
        assert.equal((await fetch(`${srv.url}/a`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
        // Passwords are not interchangeable between accounts.
        assert.equal((await login(srv.url, { username: 'siddhu1', password: 'siddhu123' })).status, 401);
        assert.equal((await login(srv.url, { username: 'siddhu', password: 'second-pass' })).status, 401);
        assert.equal((await login(srv.url, { username: 'siddhu', password: 'siddhu123' })).status, 200);
        // Username case does not matter; the account's own spelling is used.
        const caps = await login(srv.url, { username: 'Siddhu1', password: 'second-pass' });
        assert.equal(caps.status, 200);
        assert.equal((await caps.json()).user.name, 'siddhu1');
    } finally { await srv.close(); }
});

test('removing an account from env revokes its tokens; old unnamed tokens map to the first account', () => {
    const both = createMasterLogin({ username: 'siddhu', password: 'siddhu123', users: [{ username: 'siddhu1', password: 'x' }], hubSharedSecret: SECRET });
    const token = both.issue('siddhu1').token;
    const onlyFirst = createMasterLogin({ username: 'siddhu', password: 'siddhu123', hubSharedSecret: SECRET });
    assert.equal(onlyFirst.verify(token), null);
    const legacy = both.issue(); // no name given: the first account
    assert.equal(onlyFirst.verify(legacy.token).name, 'siddhu');
});

test('MASTER_USERS alone enables master login', () => {
    const m = createMasterLogin({ users: [{ username: 'siddhu1', password: 'x' }], hubSharedSecret: SECRET });
    assert.equal(m.enabled, true);
    assert.equal(m.checkCredentials('siddhu1', 'x'), 'siddhu1');
});
