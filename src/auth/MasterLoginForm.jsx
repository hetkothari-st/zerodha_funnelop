import React, { useState } from 'react';
import { useAuth } from './AuthProvider';
import { Field, PrimaryButton, Notice } from './ui';

// Username + password sign-in for the fixed master account (works without Supabase).
export default function MasterLoginForm({ idPrefix = 'master' }) {
    const auth = useAuth();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);

    async function onSubmit(e) {
        e.preventDefault();
        if (!username.trim() || !password) { setError('Enter your username and password.'); return; }
        setBusy(true); setError(null);
        try {
            const r = await auth.signInWithMaster(username.trim(), password);
            if (r.error) setError(r.error);
        } catch {
            setError('Something went wrong. Please try again.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
            <Field id={`${idPrefix}-username`} label="Username" type="text" autoComplete="username" autoCapitalize="none"
                value={username} onChange={(e) => setUsername(e.target.value)} />
            <Field id={`${idPrefix}-password`} label="Password" type="password" autoComplete="current-password"
                value={password} onChange={(e) => setPassword(e.target.value)} />
            <Notice>{error}</Notice>
            <PrimaryButton busy={busy}>Sign in</PrimaryButton>
        </form>
    );
}
