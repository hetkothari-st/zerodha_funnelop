import React from 'react';
import { useAuth } from '../auth/AuthProvider';
import { theme } from '../auth/theme';
import UsersSection from './UsersSection';
import ZerodhaSection from './ZerodhaSection';

export default function AdminPage() {
    const auth = useAuth();
    const c = theme.classes;
    if (auth.profile?.role !== 'admin') {
        return (
            <div className={c.adminPage}>
                <div className="mx-auto flex max-w-md flex-col gap-4">
                    <theme.Wordmark />
                    <p>You don't have access to this page.</p>
                    <a className={c.link} href="/">Back to {theme.productName}</a>
                </div>
            </div>
        );
    }
    return (
        <div className={c.adminPage}>
            <div className="mx-auto flex max-w-4xl flex-col gap-6">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1e293b] pb-5">
                    <div className="flex items-baseline gap-3">
                        <theme.Wordmark />
                        <span className="text-sm font-semibold text-slate-400">Admin</span>
                    </div>
                    <div className="flex items-center gap-5 text-sm">
                        <span className="hidden text-slate-500 sm:inline">{auth.profile?.full_name || auth.profile?.email}</span>
                        <a className={c.link} href="/">Open app</a>
                        <button type="button" className={c.link} onClick={() => auth.signOut()}>Sign out</button>
                    </div>
                </header>
                <ZerodhaSection apiFetch={auth.apiFetch} />
                <UsersSection apiFetch={auth.apiFetch} />
            </div>
        </div>
    );
}
