import crypto from 'crypto';

// Fixed "master" logins that work without Supabase. Credentials come from env:
// MASTER_USERNAME / MASTER_PASSWORD, plus any extra accounts in MASTER_USERS
// ("name:password,name2:password2"). Disabled when no account is configured.
// Every account is an admin; the token carries the account name for display.
// Tokens are HMAC-signed with a key derived from HUB_SHARED_SECRET so the ws-hub
// (which holds the same secret) can verify them too. Format:
//   master.<base64url JSON {sub, session_id, exp, name}>.<base64url HMAC-SHA256>
// Keep this format in sync with ws-hub/auth.cjs.

export const MASTER_PREFIX = 'master.';
export const MASTER_USER_ID = 'master';
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest();

export function masterSigningKey(hubSharedSecret) {
    return sha256(`funnel-master-token:${hubSharedSecret}`);
}

function sameText(a, b) {
    // Hash first so lengths always match and the compare is constant-time.
    return crypto.timingSafeEqual(sha256(a), sha256(b));
}

// "siddhu1:pass,other:pass2" -> [{ username, password }]. Splits on the first ':' so
// passwords may contain ":" but not ","; spaces around entries are dropped.
export function parseMasterUsers(value) {
    return String(value || '').split(',').map((entry) => {
        entry = entry.trim();
        const i = entry.indexOf(':');
        return i < 0 ? null : { username: entry.slice(0, i).trim(), password: entry.slice(i + 1) };
    }).filter((a) => a && a.username && a.password);
}

export function createMasterLogin({ username, password, users = [], hubSharedSecret, now = Date.now }) {
    const accounts = [...(username && password ? [{ username, password }] : []), ...users];
    const enabled = Boolean(accounts.length && hubSharedSecret);
    const key = enabled ? masterSigningKey(hubSharedSecret) : null;
    const sign = (body) => b64url(crypto.createHmac('sha256', key).update(body).digest());

    return {
        enabled,
        usernames: enabled ? accounts.map((a) => a.username) : [],

        // Returns the matching account name, or null.
        checkCredentials(u, p) {
            if (!enabled || typeof u !== 'string' || typeof p !== 'string') return null;
            let match = null;
            // Check every account and both fields so timing doesn't reveal what was wrong.
            for (const a of accounts) {
                // Usernames ignore case (phone keyboards capitalise the first letter).
                const userOk = sameText(u.trim().toLowerCase(), a.username.toLowerCase());
                const passOk = sameText(p, a.password);
                if (userOk && passOk && !match) match = a.username;
            }
            return match;
        },

        issue(name = accounts[0]?.username) {
            const payload = { sub: MASTER_USER_ID, session_id: `master-${crypto.randomUUID()}`, exp: now() + TTL_MS, name };
            const body = b64url(JSON.stringify(payload));
            return { token: `${MASTER_PREFIX}${body}.${sign(body)}`, sessionId: payload.session_id, expiresAt: payload.exp };
        },

        isMasterToken: (token) => typeof token === 'string' && token.startsWith(MASTER_PREFIX),

        // Returns { userId, sessionId, name } or null when the token is not valid.
        verify(token) {
            if (!enabled || typeof token !== 'string' || !token.startsWith(MASTER_PREFIX)) return null;
            const [body, sig] = token.slice(MASTER_PREFIX.length).split('.');
            if (!body || !sig) return null;
            const expected = Buffer.from(sign(body));
            const given = Buffer.from(sig);
            if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
            let payload;
            try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
            if (payload?.sub !== MASTER_USER_ID || !payload.session_id || !(payload.exp > now())) return null;
            // Tokens issued before names were added belong to the first account.
            const name = typeof payload.name === 'string' ? payload.name : accounts[0].username;
            // An account removed from env loses its sessions right away.
            if (!accounts.some((acc) => acc.username === name)) return null;
            return { userId: MASTER_USER_ID, sessionId: payload.session_id, name };
        },

        profile(sessionId, name = accounts[0]?.username) {
            return { id: MASTER_USER_ID, status: 'approved', role: 'admin', current_session_id: sessionId,
                full_name: name, email: null, phone: null };
        },
    };
}
