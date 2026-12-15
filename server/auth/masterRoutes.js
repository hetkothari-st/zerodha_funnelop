import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { sendError } from './errors.js';

// POST /api/master-login { username, password } -> { ok, token, expiresAt, user }
// 404 when no master account is configured (MASTER_USERNAME/MASTER_PASSWORD or MASTER_USERS).
export function createMasterRouter({ master }) {
    const router = express.Router();
    const limiter = rateLimit({
        windowMs: 15 * 60_000,
        limit: 10,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (req, res) => sendError(res, 'rate_limited', 'Too many sign-in attempts. Try again in 15 minutes.'),
    });

    router.post('/api/master-login', limiter, (req, res) => {
        if (!master.enabled) return sendError(res, 'not_found');
        const { username, password } = req.body || {};
        const name = master.checkCredentials(username, password);
        if (!name) {
            const tried = typeof username === 'string' ? username.trim().slice(0, 40) : '';
            console.warn(`[auth] master login rejected for username "${tried}"`);
            return res.status(401).json({ code: 'invalid_credentials', message: 'Wrong username or password.' });
        }
        const { token, expiresAt } = master.issue(name);
        console.log(`[auth] master login: ${name}`);
        res.json({ ok: true, token, expiresAt, user: { name } });
    });

    return router;
}
