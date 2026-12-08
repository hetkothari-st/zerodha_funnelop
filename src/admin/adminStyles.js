// Admin-only classes. Same palette as the sign-in theme, but sized for a working page:
// buttons size to their label instead of stretching, and sections breathe.
export const admin = {
    section: 'flex flex-col gap-5 rounded-2xl border border-[#1e293b] bg-[#0b1220] p-5 sm:p-6',
    heading: "font-['Space_Grotesk',sans-serif] text-xl font-bold tracking-tight text-slate-100",
    body: 'text-sm leading-relaxed text-slate-400',
    hint: 'text-xs text-slate-500',
    primary: 'inline-flex items-center justify-center rounded-[10px] bg-[#38bdf8] px-5 py-2.5 text-sm font-bold text-[#04060a] hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38bdf8] disabled:opacity-50',
    secondary: 'inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] border border-[#1e293b] px-4 py-2.5 text-sm font-semibold text-slate-200 hover:border-[#38bdf8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38bdf8] disabled:opacity-50',
    small: 'inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border border-[#1e293b] px-2.5 py-1 text-xs font-semibold text-slate-200 hover:border-[#38bdf8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#38bdf8] disabled:opacity-50',
    pill: 'inline-flex items-center gap-2 rounded-full border border-[#1e293b] px-3 py-1 text-xs font-semibold text-slate-300',
    dot: 'h-2 w-2 rounded-full',
    summary: 'flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-slate-300 hover:text-slate-100 [&::-webkit-details-marker]:hidden',
    tabs: 'inline-flex rounded-[10px] border border-[#1e293b] bg-[#070a10] p-1 text-xs font-semibold',
    tabOn: 'whitespace-nowrap rounded-lg bg-[#38bdf8] px-3 py-1.5 text-[#04060a]',
    tabOff: 'whitespace-nowrap rounded-lg px-3 py-1.5 text-slate-400 hover:text-slate-200',
};
