import crypto from 'crypto';

// Fixed "master" login that works without Supabase. Credentials come from env
// (MASTER_USERNAME / MASTER_PASSWORD); it is disabled when either is unset.
// Tokens are HMAC-signed with a key derived from HUB_SHARED_SECRET so the ws-hub
// (which holds the same secret) can verify them too. Format:
//   master.<base64url JSON {sub, session_id, exp}>.<base64url HMAC-SHA256>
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

export function createMasterLogin({ username, password, hubSharedSecret, now = Date.now }) {
    const enabled = Boolean(username && password && hubSharedSecret);
    const key = enabled ? masterSigningKey(hubSharedSecret) : null;
    const sign = (body) => b64url(crypto.createHmac('sha256', key).update(body).digest());

    return {
        enabled,
        username: enabled ? username : null,

        checkCredentials(u, p) {
            if (!enabled || typeof u !== 'string' || typeof p !== 'string') return false;
            // Evaluate both so timing doesn't reveal which one was wrong.
            const userOk = sameText(u.trim(), username);
            const passOk = sameText(p, password);
            return userOk && passOk;
        },

        issue() {
            const payload = { sub: MASTER_USER_ID, session_id: `master-${crypto.randomUUID()}`, exp: now() + TTL_MS };
            const body = b64url(JSON.stringify(payload));
            return { token: `${MASTER_PREFIX}${body}.${sign(body)}`, sessionId: payload.session_id, expiresAt: payload.exp };
        },

        isMasterToken: (token) => typeof token === 'string' && token.startsWith(MASTER_PREFIX),

        // Returns { userId, sessionId } or null when the token is not valid.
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
            return { userId: MASTER_USER_ID, sessionId: payload.session_id };
        },

        profile(sessionId) {
            return { id: MASTER_USER_ID, status: 'approved', role: 'admin', current_session_id: sessionId,
                full_name: username, email: null, phone: null };
        },
    };
}
