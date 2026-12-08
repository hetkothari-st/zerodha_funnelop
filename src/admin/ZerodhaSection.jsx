import React, { useCallback, useEffect, useState } from 'react';
import { theme } from '../auth/theme';
import { admin as a } from './adminStyles';

// Indirection so tests can observe navigation (jsdom's location.assign cannot be spied on).
export const nav = { go: (url) => window.location.assign(url) };

const BANNERS = {
    connected: ['info', 'Zerodha connected. Live data is on its way to Funnel Op and Funnel Eq.'],
    failed: ['error', 'Zerodha login failed. Try again.'],
    expired: ['error', 'That Zerodha login link expired. Start again.'],
};

const KEY_REJECTED = 'Zerodha rejected the API key. Put the current Kite Connect API key and secret in '
    + 'ZERODHA_API_KEY, ZERODHA_API_SECRET and VITE_ZERODHA_API_KEY on Railway (funnel-op and ws-hub), then redeploy both.';

function StatusPill({ configured }) {
    if (configured === null) return <span className={a.pill}><span className={`${a.dot} bg-slate-500`} />Checking</span>;
    return configured
        ? <span className={`${a.pill} border-emerald-400/30 text-emerald-300`}><span className={`${a.dot} bg-emerald-400`} />Connected</span>
        : <span className={`${a.pill} border-amber-400/30 text-amber-200`}><span className={`${a.dot} bg-amber-400`} />Not connected</span>;
}

function TokenForm({ id, label, hint, button, value, onChange, onSubmit, busy }) {
    return (
        <form className="flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSubmit(value.trim()); }}>
            <label htmlFor={id} className={theme.classes.label}>{label}</label>
            <div className="flex flex-col gap-2 sm:flex-row">
                <input id={id} className={`${theme.classes.input} font-mono sm:flex-1`} value={value} autoComplete="off" spellCheck={false}
                    onChange={(e) => onChange(e.target.value)} />
                <button type="submit" className={a.secondary} disabled={busy}>{button}</button>
            </div>
            <span className={a.hint}>{hint}</span>
        </form>
    );
}

export default function ZerodhaSection({ apiFetch }) {
    const c = theme.classes;
    const [configured, setConfigured] = useState(null);
    const [message, setMessage] = useState(() => {
        const kite = new URLSearchParams(window.location.search).get('kite');
        return BANNERS[kite] || null;
    });
    const [accessToken, setAccessToken] = useState('');
    const [requestToken, setRequestToken] = useState('');
    const [busy, setBusy] = useState(false);

    const fail = (r) => setMessage(['error', r.code === 'kite_key_rejected' ? KEY_REJECTED : r.message]);

    const refresh = useCallback(async () => {
        const r = await apiFetch('/api/kite-config');
        if (r.ok) setConfigured(Boolean(r.data.configured)); else setMessage(['error', r.message]);
    }, [apiFetch]);

    useEffect(() => { refresh(); }, [refresh]);

    async function connect() {
        if (busy) return;
        setBusy(true);
        const r = await apiFetch('/api/admin/kite/login-url', { method: 'POST' });
        setBusy(false);
        if (r.ok && r.data.url) nav.go(r.data.url); else fail(r);
    }

    async function submit(path, body, clear) {
        if (busy) return;
        setBusy(true);
        const r = await apiFetch(path, { method: 'POST', body });
        setBusy(false);
        if (r.ok) { clear(''); setMessage(BANNERS.connected); refresh(); } else fail(r);
    }

    return (
        <section className={a.section} aria-labelledby="zerodha-heading">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex max-w-prose flex-col gap-1">
                    <h2 id="zerodha-heading" className={a.heading}>Zerodha</h2>
                    <p className={a.body}>
                        Log in once each trading day. The token goes to the market-data hub, which feeds Funnel Op and Funnel Eq.
                    </p>
                </div>
                <StatusPill configured={configured} />
            </div>

            {message && <div role={message[0] === 'error' ? 'alert' : 'status'} className={message[0] === 'error' ? c.error : c.info}>{message[1]}</div>}

            <div>
                <button type="button" className={a.primary} onClick={connect} disabled={busy}>Connect Zerodha</button>
            </div>

            <details className="group border-t border-[#1e293b] pt-4">
                <summary className={a.summary}>
                    <span className="transition-transform group-open:rotate-90" aria-hidden="true">›</span>
                    Paste a token instead
                </summary>
                <div className="mt-4 flex flex-col gap-5">
                    <TokenForm id="kite-rt" label="Request token" button="Exchange" busy={busy}
                        hint="From the redirect URL after a Zerodha login (request_token=…)."
                        value={requestToken} onChange={setRequestToken}
                        onSubmit={(v) => submit('/api/exchange-token', { request_token: v }, setRequestToken)} />
                    <TokenForm id="kite-at" label="Access token" button="Set token" busy={busy}
                        hint="An access token you already generated today."
                        value={accessToken} onChange={setAccessToken}
                        onSubmit={(v) => submit('/api/set-access-token', { access_token: v }, setAccessToken)} />
                </div>
            </details>
        </section>
    );
}
