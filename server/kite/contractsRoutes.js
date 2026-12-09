import express from 'express';
import { sendError } from '../auth/errors.js';
import { wrap } from '../auth/middleware.js';

// GET /api/contracts: today's live option contracts for the strike/expiry pickers.
export function createContractsRouter({ auth, contracts }) {
    const router = express.Router();

    router.get('/api/contracts', ...auth.requireUser, wrap(async (req, res) => {
        let snap;
        try {
            snap = await contracts.get();
        } catch (err) {
            return sendError(res, 'kite_error', 'Could not load option contracts from Zerodha. Try again in a minute.');
        }
        res.set('Cache-Control', 'private, max-age=300');
        res.set('Vary', 'Accept-Encoding');
        res.type('application/json');
        if (/\bgzip\b/.test(req.get('accept-encoding') || '')) {
            res.set('Content-Encoding', 'gzip');
            return res.send(snap.gzip);
        }
        res.send(snap.json);
    }));

    return router;
}
