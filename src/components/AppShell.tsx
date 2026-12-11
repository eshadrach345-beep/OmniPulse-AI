import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3, CalendarClock, ChevronDown, Clapperboard, CreditCard, Crown, Film, FolderOpen, Home, LayoutGrid, LifeBuoy, Lightbulb,
  LogOut, Megaphone, PenLine, Plus, Radar, Radio, Scissors, Send, Settings, Share2, ShieldCheck, SlidersHorizontal, Sparkles, Split, TrendingUp, Wand2, X, Activity,
} from 'lucide-react';
import { AppUser } from '../types/auth';

export type TabId =
  | 'dashboard'
  | 'video-studio' | 'series' | 'ad-studio' | 'blog-writer'
  | 'auto-edit' | 'creator-studio' | 'library'
  | 'ideas' | 'trends-hashtags' | 'ab-testing'
  | 'scheduler' | 'accounts' | 'analytics'
  | 'support' | 'owner';

export interface NavItem { id: TabId; label: string; icon: React.ElementType; blurb: string; badge?: string }
export interface NavGroup { id: 'home' | 'create' | 'edit' | 'grow' | 'publish'; label: string; icon: React.ElementType; items: NavItem[] }

/** Every tool lives in exactly one group, so nothing is duplicated across the workspace. */
export const NAV_GROUPS: NavGroup[] = [
  { id: 'home', label: 'Home', icon: Home, items: [
    { id: 'dashboard', label: 'Command Center', icon: LayoutGrid, blurb: 'Your studio at a glance' },
  ] },
  { id: 'create', label: 'Create', icon: Sparkles, items: [
    { id: 'video-studio', label: 'Drama Studio', icon: Clapperboard, blurb: 'AI drama series and short films', badge: 'NEW' },
    { id: 'series', label: 'Series & Films', icon: Film, blurb: 'Multi-part stories that remember' },
    { id: 'ad-studio', label: 'Ad Studio', icon: Megaphone, blurb: 'Product photos into campaign ads' },
    { id: 'blog-writer', label: 'Blog Writer', icon: PenLine, blurb: 'Full SEO articles for your blog', badge: 'NEW' },
  ] },
  { id: 'edit', label: 'Edit', icon: Scissors, items: [
    { id: 'auto-edit', label: 'Auto-Edit', icon: Wand2, blurb: 'Raw footage in, finished edit out', badge: 'NEW' },
    { id: 'creator-studio', label: 'Timeline Editor', icon: SlidersHorizontal, blurb: 'Hands-on, frame-level control' },
    { id: 'library', label: 'Media Library', icon: FolderOpen, blurb: 'Your private uploads and renders' },
  ] },
  { id: 'grow', label: 'Grow', icon: TrendingUp, items: [
    { id: 'ideas', label: 'Idea Lab', icon: Lightbulb, blurb: 'What to make and post next', badge: 'NEW' },
    { id: 'trends-hashtags', label: 'Trend Radar', icon: Radar, blurb: 'Live trends, hashtags and rivals' },
    { id: 'ab-testing', label: 'A/B Lab', icon: Split, blurb: 'Test hooks against each other' },
  ] },
  { id: 'publish', label: 'Publish', icon: Send, items: [
    { id: 'scheduler', label: 'Scheduler', icon: CalendarClock, blurb: 'Plan and publish posts' },
    { id: 'accounts', label: 'Channels', icon: Share2, blurb: 'Connect your social accounts' },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, blurb: 'How your posts perform' },
  ] },
];

const FOOTER_ITEMS: NavItem[] = [
  { id: 'support', label: 'Support', icon: LifeBuoy, blurb: 'Message the OmniPulse team' },
  { id: 'owner', label: 'Owner Console', icon: ShieldCheck, blurb: 'Operations' },
];

export const findNav = (id: TabId) => {
  for (const g of NAV_GROUPS) { const item = g.items.find((i) => i.id === id); if (item) return { group: g, item }; }
  const item = FOOTER_ITEMS.find((i) => i.id === id);
  return item ? { group: null, item } : null;
};

interface ShellProps {
  activeTab: TabId;
  onNavigate: (tab: TabId) => void;
  currentUser: AppUser;
  usage: { secondsUsed: number; secondsLimit: number; topupSeconds?: number } | null;
  autoPilotActive: boolean;
  onOpenAutoPilot: () => void;
  onCreateVideo: () => void;
  onOpenSettings: () => void;
  onOpenSystemCheck: () => void;
  onOpenPricing: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

function useDismiss(open: boolean, close: () => void, extra?: React.RefObject<HTMLDivElement | null>) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const inside = (n: Node) => !!(ref.current?.contains(n) || extra?.current?.contains(n));
    const onClick = (e: MouseEvent) => { if (!inside(e.target as Node)) close(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onClick); };
  }, [open, close]);
  return ref;
}

const Logo: React.FC<{ compact?: boolean }> = ({ compact }) => (
  <div className="flex items-center gap-2.5 min-w-0">
    <img src="/omnipulse-mark.svg" alt="" className="h-8 w-8 shrink-0 rounded-[10px] shadow-lg shadow-violet-500/20" />
    {!compact && <span className="truncate text-[15px] font-semibold tracking-tight text-white">OmniPulse <span className="ui-grad-text">AI</span></span>}
  </div>
);

export const AppShell: React.FC<ShellProps> = ({
  activeTab, onNavigate, currentUser, usage, autoPilotActive, onOpenAutoPilot, onCreateVideo, onOpenSettings, onOpenSystemCheck, onOpenPricing, onLogout, children,
}) => {
  const [createOpen, setCreateOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [sheet, setSheet] = useState<NavGroup | null>(null);
  const createRefMobile = useRef<HTMLDivElement | null>(null);
  const createRef = useDismiss(createOpen, () => setCreateOpen(false), createRefMobile);
  const accountRef = useDismiss(accountOpen, () => setAccountOpen(false));
  const current = findNav(activeTab);
  const initials = currentUser.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase() || 'U';
  const planLabel = currentUser.isOwner ? 'Owner access' : currentUser.isTrial ? 'Trial' : `${currentUser.tier[0].toUpperCase()}${currentUser.tier.slice(1)} plan`;
  const unlimited = !usage || usage.secondsLimit >= 1_000_000;
  const usedPct = usage && !unlimited ? Math.min(100, (usage.secondsUsed / Math.max(1, usage.secondsLimit)) * 100) : 0;

  useEffect(() => { setSheet(null); }, [activeTab]);

  const go = (id: TabId) => { onNavigate(id); setCreateOpen(false); setAccountOpen(false); setSheet(null); };

  const createActions = [
    { label: 'Auto-edit my footage', hint: 'Upload a raw video', icon: Wand2, run: () => go('auto-edit'), signal: true },
    { label: 'AI video from an idea', hint: 'Script, scenes, voice', icon: Clapperboard, run: () => { setCreateOpen(false); onCreateVideo(); } },
    { label: 'Series or short film', hint: 'Story in parts', icon: Film, run: () => go('series') },
    { label: 'Product ad', hint: 'From product photos', icon: Megaphone, run: () => go('ad-studio') },
    { label: 'Get post ideas', hint: 'For creators, bloggers, filmmakers', icon: Lightbulb, run: () => go('ideas') },
  ];

  const navButton = (item: NavItem) => (
    <button key={item.id} type="button" onClick={() => go(item.id)} aria-current={activeTab === item.id ? 'page' : undefined} className="ui-nav-item" title={item.blurb}>
      <item.icon /><span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.badge && <span className="ui-new">{item.badge}</span>}
    </button>
  );

  return (
    <div className="min-h-full lg:grid lg:grid-cols-[256px_minmax(0,1fr)]">
      {/* Desktop sidebar */}
      <aside className="ui-sidebar hidden lg:flex lg:flex-col sticky top-0 h-screen" aria-label="Workspace">
        <div className="flex h-16 items-center px-5"><Logo /></div>
        <div className="px-3">
          <div className="relative" ref={createRef}>
            <button type="button" onClick={() => setCreateOpen((v) => !v)} aria-expanded={createOpen} aria-haspopup="menu" className="ui-btn ui-btn-primary w-full justify-between">
              <span className="flex items-center gap-2"><Plus />Create</span><ChevronDown className={`transition-transform ${createOpen ? 'rotate-180' : ''}`} />
            </button>
            {createOpen && <CreateMenu actions={createActions} className="left-0 right-0 top-12" />}
          </div>
        </div>
        <nav className="mt-5 flex-1 space-y-5 overflow-y-auto px-3 pb-4" aria-label="Main">
          {NAV_GROUPS.map((group) => (
            <div key={group.id}>
              {group.id !== 'home' && <p className="ui-nav-label mb-2 px-2.5">{group.label}</p>}
              <div className="space-y-0.5">{group.items.map(navButton)}</div>
            </div>
          ))}
          <div className="ui-divider" />
          <div className="space-y-0.5">{FOOTER_ITEMS.filter((i) => i.id !== 'owner' || currentUser.isOwner).map(navButton)}</div>
        </nav>
        <div className="space-y-2 border-t border-white/[.06] p-3">
          <button type="button" onClick={onOpenAutoPilot} className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-[12.5px] text-slate-300 hover:bg-white/[.04]">
            <span className="flex items-center gap-2"><Radio className={`h-4 w-4 ${autoPilotActive ? 'text-emerald-400' : 'text-slate-500'}`} />Auto-Pilot</span>
            <span className={`ui-chip ${autoPilotActive ? 'ui-chip-mint' : ''}`}>{autoPilotActive ? 'On' : 'Off'}</span>
          </button>
          <button type="button" onClick={onOpenPricing} className="ui-well block w-full p-3 text-left hover:border-white/15">
            <span className="flex items-center justify-between text-[12px] font-semibold text-white"><span className="flex items-center gap-1.5"><Crown className="h-3.5 w-3.5 text-amber-300" />{planLabel}</span><span className="text-[11px] font-medium text-slate-400">Manage</span></span>
            {usage && (
              <>
                <span className="mt-2.5 block ui-meter"><span style={{ width: `${unlimited ? 100 : usedPct}%` }} /></span>
                <span className="mt-1.5 block text-[11px] text-slate-400 ui-tabular">{unlimited ? `${usage.secondsUsed}s of AI video used · unlimited` : `${usage.secondsUsed}s / ${usage.secondsLimit}s AI video${usage.topupSeconds ? ` · +${usage.topupSeconds}s` : ''}`}</span>
              </>
            )}
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex flex-col min-h-screen">
        {/* Top bar */}
        <header className="ui-topbar sticky top-0 z-40">
          <div className="mx-auto flex h-16 max-w-[1480px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <div className="lg:hidden"><Logo compact /></div>
              {current && (
                <div className="min-w-0">
                  <p className="hidden sm:block ui-nav-label !text-[9.5px]">{current.group ? current.group.label : 'Workspace'}</p>
                  <p className="truncate text-[15px] font-semibold tracking-tight text-white">{current.item.label}</p>
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={onOpenAutoPilot} className={`hidden md:inline-flex lg:hidden ui-chip ${autoPilotActive ? 'ui-chip-mint' : ''}`}><Radio />Auto-Pilot</button>
              <div className="relative lg:hidden" ref={createRefMobile}>
                <button type="button" onClick={() => setCreateOpen((v) => !v)} aria-expanded={createOpen} aria-haspopup="menu" className="ui-btn ui-btn-primary ui-btn-sm"><Plus />Create</button>
                {createOpen && <CreateMenu actions={createActions} className="right-0 top-11 w-[300px]" />}
              </div>
              {activeTab !== 'auto-edit' && <button type="button" onClick={() => go('auto-edit')} className="hidden lg:inline-flex ui-btn ui-btn-signal ui-btn-sm"><Wand2 />Auto-Edit a video</button>}
              <div className="relative" ref={accountRef}>
                <button type="button" onClick={() => setAccountOpen((v) => !v)} aria-haspopup="menu" aria-expanded={accountOpen} aria-label="Account menu" title={`${currentUser.name} (${currentUser.email})`}
                  className="grid grid-cols-1 h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-violet-500/40 to-orange-400/30 text-[12px] font-bold text-white ring-1 ring-white/15 hover:ring-white/30">{initials}</button>
                {accountOpen && (
                  <div role="menu" className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-2xl border border-white/10 bg-[#141418] p-1.5 shadow-2xl shadow-black/60">
                    <div className="px-3 py-2.5">
                      <p className="truncate text-sm font-semibold text-white">{currentUser.name}</p>
                      <p className="truncate text-xs text-slate-400">{currentUser.email}</p>
                      <span className="mt-2 ui-chip ui-chip-violet"><Crown />{planLabel}</span>
                    </div>
                    <div className="ui-divider my-1" />
                    <MenuItem icon={Settings} label="Account settings" onClick={() => { setAccountOpen(false); onOpenSettings(); }} />
                    <MenuItem icon={CreditCard} label="Plans & billing" onClick={() => { setAccountOpen(false); onOpenPricing(); }} />
                    <MenuItem icon={Radio} label={`Auto-Pilot · ${autoPilotActive ? 'on' : 'off'}`} onClick={() => { setAccountOpen(false); onOpenAutoPilot(); }} />
                    <MenuItem icon={LifeBuoy} label="Support" onClick={() => go('support')} />
                    {currentUser.isOwner && <MenuItem icon={Activity} label="System status" onClick={() => { setAccountOpen(false); onOpenSystemCheck(); }} />}
                    {currentUser.isOwner && <MenuItem icon={ShieldCheck} label="Owner Console" onClick={() => go('owner')} />}
                    <div className="ui-divider my-1" />
                    <MenuItem icon={LogOut} label="Sign out" danger onClick={() => { setAccountOpen(false); onLogout(); }} />
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1480px] flex-1 px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:px-8 lg:pb-12">{children}</main>
      </div>

      {/* Mobile: five groups at the bottom, each opens its tools. */}
      <nav aria-label="Main" className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-white/[.08] bg-[#0b0b0e]/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {NAV_GROUPS.map((group) => {
            const active = group.items.some((i) => i.id === activeTab);
            return (
              <button key={group.id} type="button" aria-current={active ? 'page' : undefined}
                onClick={() => (group.items.length === 1 ? go(group.items[0].id) : setSheet(sheet?.id === group.id ? null : group))}
                className={`flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold transition-colors ${active ? 'text-white' : 'text-slate-500'}`}>
                <span className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${active ? 'bg-violet-500/20 text-violet-200' : ''}`}><group.icon className="h-[18px] w-[18px]" /></span>
                {group.label}
              </button>
            );
          })}
        </div>
      </nav>
      {sheet && (
        <>
          <button type="button" aria-label="Close menu" onClick={() => setSheet(null)} className="lg:hidden fixed inset-0 z-[45] bg-black/55 backdrop-blur-[2px]" />
          <section role="menu" aria-label={`${sheet.label} tools`} className="lg:hidden fixed inset-x-3 bottom-[calc(4.6rem+env(safe-area-inset-bottom))] z-[46] rounded-3xl border border-white/10 bg-[#141418] p-3 shadow-2xl shadow-black/70 ui-rise">
            <div className="mb-2 flex items-center justify-between px-2 pt-1">
              <p className="ui-eyebrow">{sheet.label}</p>
              <button type="button" onClick={() => setSheet(null)} className="ui-icon-btn !h-8 !w-8" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-1">
              {sheet.items.map((item) => (
                <button key={item.id} type="button" role="menuitem" onClick={() => go(item.id)} aria-current={activeTab === item.id ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors ${activeTab === item.id ? 'bg-violet-500/15' : 'hover:bg-white/[.04]'}`}>
                  <span className="grid grid-cols-1 h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[.04]"><item.icon className="h-5 w-5 text-violet-200" /></span>
                  <span className="min-w-0 flex-1"><span className="flex items-center gap-2 text-sm font-semibold text-white">{item.label}{item.badge && <span className="ui-new">{item.badge}</span>}</span><span className="block truncate text-xs text-slate-400">{item.blurb}</span></span>
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
};

const MenuItem: React.FC<{ icon: React.ElementType; label: string; onClick: () => void; danger?: boolean }> = ({ icon: Icon, label, onClick, danger }) => (
  <button type="button" role="menuitem" onClick={onClick} className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] ${danger ? 'text-rose-300 hover:bg-rose-500/10' : 'text-slate-200 hover:bg-white/[.05]'}`}>
    <Icon className="h-4 w-4 opacity-80" />{label}
  </button>
);

const CreateMenu: React.FC<{ actions: { label: string; hint: string; icon: React.ElementType; run: () => void; signal?: boolean }[]; className?: string }> = ({ actions, className }) => (
  <div role="menu" className={`absolute z-50 rounded-2xl border border-white/10 bg-[#141418] p-1.5 shadow-2xl shadow-black/60 ui-rise ${className || ''}`}>
    {actions.map((a) => (
      <button key={a.label} type="button" role="menuitem" onClick={a.run} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[.05]">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border ${a.signal ? 'border-amber-300/30 bg-amber-300/10 text-amber-200' : 'border-white/10 bg-white/[.04] text-violet-200'}`}><a.icon className="h-[18px] w-[18px]" /></span>
        <span className="min-w-0"><span className="block text-[13px] font-semibold text-white">{a.label}</span><span className="block truncate text-[11.5px] text-slate-400">{a.hint}</span></span>
      </button>
    ))}
  </div>
);
