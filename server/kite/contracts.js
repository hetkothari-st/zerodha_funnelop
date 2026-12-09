import zlib from 'zlib';

// Live option contracts for the strike/expiry pickers, built from Kite's public
// instrument dumps (no access token needed). Kite rebuilds the dumps each morning,
// so the list is refreshed every few hours and on the first request of a new IST day.
// Shape matches the old bundled contracts_nsefo.json, plus `i` (Kite instrument_token):
//   { t: exchange_token, i: instrument_token, s: 'NIFTY'|'BSX'|…, e: 'YYYY-MM-DDTHH:MM:SS', st: '25950.00000', p: 'CE'|'PE' }

const DUMP_URL = (exchange) => `https://api.kite.trade/instruments/${exchange}`;

// Kite underlying name -> the app's index code. The time suffix keeps the old expiry
// string format (saved layouts and pickers compare these strings exactly).
const UNDERLYINGS = {
    NFO: { names: { NIFTY: 'NIFTY', BANKNIFTY: 'BANKNIFTY', FINNIFTY: 'FINNIFTY' }, time: '14:30:00' },
    BFO: { names: { SENSEX: 'BSX', BANKEX: 'BKX' }, time: '00:00:00' },
};

const REFRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 30 * 1000;

export function istDate(ms) {
    return new Date(ms + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const unquote = (v) => (v && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v);

// Parses one exchange's CSV dump into contracts that expire today (IST) or later.
export function parseInstrumentDump(csv, exchange, today) {
    const spec = UNDERLYINGS[exchange];
    const lines = csv.split('\n');
    const header = lines[0].trim().split(',');
    const col = (name) => header.indexOf(name);
    const iIT = col('instrument_token'), iET = col('exchange_token'), iName = col('name'),
        iExp = col('expiry'), iStrike = col('strike'), iType = col('instrument_type');
    if ([iIT, iET, iName, iExp, iStrike, iType].includes(-1)) {
        throw new Error(`${exchange} instrument dump has unexpected columns: ${header.join(',')}`);
    }

    const out = [];
    for (let n = 1; n < lines.length; n++) {
        const c = lines[n].trim().split(',');
        if (c.length < header.length) continue;
        const index = spec.names[unquote(c[iName])];
        const type = c[iType];
        if (!index || (type !== 'CE' && type !== 'PE')) continue;
        const expiry = c[iExp];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) || expiry < today) continue;
        out.push({
            t: c[iET],
            i: Number(c[iIT]),
            s: index,
            e: `${expiry}T${spec.time}`,
            st: Number(c[iStrike]).toFixed(5),
            p: type,
        });
    }
    return out;
}

export function createContractsStore({ fetchImpl = fetch, now = Date.now, log = console } = {}) {
    let snapshot = null; // { day, fetchedAt, contracts, json, gzip }
    let inflight = null;
    let lastFailure = 0;

    async function download(exchange) {
        const res = await fetchImpl(DUMP_URL(exchange), {
            headers: { 'X-Kite-Version': '3' },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`${exchange} instrument dump: HTTP ${res.status}`);
        return res.text();
    }

    async function refresh() {
        const today = istDate(now());
        const dumps = await Promise.all(Object.keys(UNDERLYINGS).map(async (ex) => parseInstrumentDump(await download(ex), ex, today)));
        const contracts = dumps.flat();
        if (contracts.length === 0) throw new Error('instrument dumps held no index options');
        const json = Buffer.from(JSON.stringify({ day: today, contracts }));
        snapshot = { day: today, fetchedAt: now(), contracts, json, gzip: zlib.gzipSync(json) };
        log.log?.(`[contracts] loaded ${contracts.length} option contracts for ${today}`);
        return snapshot;
    }

    function isFresh(s) {
        return s && s.day === istDate(now()) && now() - s.fetchedAt < REFRESH_MS;
    }

    // Returns the current snapshot, refreshing when stale. A failed refresh keeps
    // serving the last good list (dropping contracts that have since expired is
    // left to the next successful refresh) and is retried at most once a minute.
    async function get() {
        if (isFresh(snapshot)) return snapshot;
        if (now() - lastFailure < RETRY_MS) {
            if (snapshot) return snapshot;
            throw new Error('instrument dumps unavailable; retrying shortly');
        }
        if (!inflight) {
            inflight = refresh()
                .catch((err) => {
                    lastFailure = now();
                    log.error?.('[contracts] refresh failed:', err.message);
                    if (!snapshot) throw err;
                    return snapshot;
                })
                .finally(() => { inflight = null; });
        }
        return inflight;
    }

    return { get };
}
