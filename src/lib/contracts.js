import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider';

// Live option contracts for the strike/expiry pickers, from GET /api/contracts
// (built server-side from Kite's daily instrument dumps, past expiries removed).
// Row shape: { t: exchange_token, i: instrument_token, s: index, e: expiry, st: strike, p: 'CE'|'PE' }.

const RECHECK_MS = 10 * 60 * 1000;   // how often a mounted picker checks for a new day
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 30 * 1000;

const EMPTY = Object.freeze([]);
let state = { contracts: EMPTY, day: null, loadedAt: 0, status: 'idle', error: null };
let failedAt = 0;
let inflight = null;
const listeners = new Set();
const instrumentByExchange = new Map(); // exchange_token (string) -> instrument_token
const exchangeByInstrument = new Map(); // instrument_token -> exchange_token (string)

function setState(next) {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
}

export function istToday(ms = Date.now()) {
    return new Date(ms + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isCurrent(now) {
    return state.status === 'ready' && state.day === istToday(now) && now - state.loadedAt < MAX_AGE_MS;
}

export function setContracts(contracts, day, now = Date.now()) {
    for (const c of contracts) {
        if (!c.i) continue;
        instrumentByExchange.set(String(c.t), c.i);
        exchangeByInstrument.set(c.i, String(c.t));
    }
    setState({ contracts, day, loadedAt: now, status: 'ready', error: null });
}

// `retryNow` skips the post-failure pause (a picker just mounted, e.g. right after sign-in).
export function ensureContracts(apiFetch, { now = Date.now(), retryNow = false } = {}) {
    if (isCurrent(now) || inflight) return inflight;
    if (!retryNow && state.status === 'error' && now - failedAt < RETRY_MS) return null;
    if (state.status !== 'ready') setState({ status: 'loading' });
    inflight = apiFetch('/api/contracts')
        .then((r) => {
            if (r.ok && Array.isArray(r.data?.contracts)) return setContracts(r.data.contracts, r.data.day, Date.now());
            failedAt = Date.now();
            // A stale list beats an empty picker; only surface the error when there is nothing to show.
            setState(state.contracts.length ? {} : { status: 'error', error: r.message || 'Could not load option contracts.', failedAt });
        })
        .finally(() => { inflight = null; });
    return inflight;
}

export function getContractsState() {
    return state;
}

function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

// Zerodha instrument_token for a contract's exchange_token, if the live list has it.
export function instrumentTokenFor(exchangeToken) {
    return instrumentByExchange.get(String(exchangeToken));
}

export function exchangeTokenFor(instrumentToken) {
    return exchangeByInstrument.get(instrumentToken);
}

// Returns the live contract list ([] until loaded) and keeps it fresh while mounted.
export function useContracts() {
    const { apiFetch } = useAuth();
    const snap = useSyncExternalStore(subscribe, getContractsState);
    useEffect(() => {
        ensureContracts(apiFetch, { retryNow: true });
        const id = setInterval(() => ensureContracts(apiFetch), RECHECK_MS);
        return () => clearInterval(id);
    }, [apiFetch]);
    // Nothing to show yet: keep retrying instead of waiting for the next recheck.
    useEffect(() => {
        if (snap.status !== 'error') return undefined;
        const id = setTimeout(() => ensureContracts(apiFetch), RETRY_MS);
        return () => clearTimeout(id);
    }, [apiFetch, snap.status, snap.failedAt]);
    return snap.contracts;
}

// Test hook: forget everything loaded so far.
export function resetContracts() {
    state = { contracts: EMPTY, day: null, loadedAt: 0, status: 'idle', error: null };
    failedAt = 0;
    inflight = null;
    instrumentByExchange.clear();
    exchangeByInstrument.clear();
}
