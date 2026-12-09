import { describe, it, expect, beforeEach } from 'vitest';
import { ensureContracts, getContractsState, instrumentTokenFor, exchangeTokenFor, resetContracts, istToday } from './contracts';

const ROWS = [{ t: '52816', i: 13520898, s: 'NIFTY', e: '2026-12-15T14:30:00', st: '25950.00000', p: 'CE' }];
const ok = (day) => async () => ({ ok: true, data: { day, contracts: ROWS } });

describe('contracts store', () => {
    beforeEach(() => resetContracts());

    it('loads the live list and maps tokens both ways', async () => {
        await ensureContracts(ok(istToday()));
        expect(getContractsState().status).toBe('ready');
        expect(getContractsState().contracts).toEqual(ROWS);
        expect(instrumentTokenFor('52816')).toBe(13520898);
        expect(instrumentTokenFor(52816)).toBe(13520898);
        expect(exchangeTokenFor(13520898)).toBe('52816');
    });

    it('does not refetch while the list is for today', async () => {
        let calls = 0;
        const apiFetch = async () => { calls++; return ok(istToday())(); };
        await ensureContracts(apiFetch);
        await ensureContracts(apiFetch);
        expect(calls).toBe(1);
    });

    it('refetches when the list is from an earlier day', async () => {
        let calls = 0;
        const apiFetch = async () => { calls++; return ok('2026-01-01')(); };
        await ensureContracts(apiFetch);
        await ensureContracts(apiFetch);
        expect(calls).toBe(2);
    });

    it('reports an error only when there is nothing to show, and keeps an old list', async () => {
        await ensureContracts(async () => ({ ok: false, message: 'Zerodha down' }));
        expect(getContractsState()).toMatchObject({ status: 'error', error: 'Zerodha down' });

        resetContracts();
        await ensureContracts(ok('2026-01-01'));
        await ensureContracts(async () => ({ ok: false, message: 'Zerodha down' }));
        expect(getContractsState()).toMatchObject({ status: 'ready', contracts: ROWS });
    });
});
