import React, { useEffect, useState } from 'react';
import { SocialAccount, ScheduledPost, GeneratedVideo, ABTestExperiment } from '../types';
import { Share2, Video, CalendarClock, Send, Check, Circle, ArrowRight, Loader2, Bot, Clapperboard, Sparkles, Wand2, Lightbulb, Film, Megaphone, Radar, Scissors, Captions, Mic } from 'lucide-react';
import { TabId } from './AppShell';
import { MediaAsset, listMedia, prettySize } from '../services/media';
import { ProjectSummary, Series, isActive } from '../services/seriesService';

type Tab = TabId;

interface Props {
  accounts: SocialAccount[];
  posts: ScheduledPost[];
  videos: GeneratedVideo[];
  experiments: ABTestExperiment[];
  hasResearch: boolean;
  onNavigate: (tab: Tab) => void;
  /** Opens Auto-Edit on one library video. */
  onAutoEdit: (assetId: string) => void;
  /** Opens the Series tab on one project, ready to write its next part. */
  onContinueSeries: (projectId: string) => void;
  onSelectVideoForStudio: (id: string) => void;
  onInstantPublishPost: (post: ScheduledPost) => void;
  onConnect: () => void;
  onOpenAutoPilot: () => void;
  isPublishingPostId: string | null;
  usage: { videosUsed: number; videosLimit: number; secondsUsed: number; secondsLimit: number; topupSeconds?: number } | null;
}

/** Lists the latest series so the next part can be started from the dashboard instead of a blank page. */
const SeriesShortcut: React.FC<{ onOpen: (id: string) => void; onAll: () => void }> = ({ onOpen, onAll }) => {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  useEffect(() => { let off = false; Series.list().then((p) => { if (!off) setProjects(p); }).catch(() => { if (!off) setProjects([]); }); return () => { off = true; }; }, []);
  if (projects === null) return null;
  return (
    <div className="ui-card p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-white flex items-center gap-2"><Clapperboard className="w-4 h-4 text-indigo-400" />Your series</h2>
        <button onClick={onAll} className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1">{projects.length ? 'All series' : 'Start a series'}<ArrowRight className="w-3 h-3" /></button>
      </div>
      {projects.length === 0 && <p className="text-xs text-slate-400">Make a story in parts. Each new part remembers the last one.</p>}
      <ul className="space-y-2">
        {projects.slice(0, 3).map((p) => {
          const active = p.episodes.find((e) => isActive(e.status));
          const parts = p.episodes.filter((e) => e.status === 'COMPLETED').length;
          return (
            <li key={p.id} className="flex items-center justify-between gap-3 text-xs">
              <span className="min-w-0 text-slate-200 truncate">{p.title} <span className="text-slate-500">· {parts} {parts === 1 ? 'part' : 'parts'}</span></span>
              <button onClick={() => onOpen(p.id)} className="shrink-0 text-indigo-400 hover:text-indigo-300 flex items-center gap-1">{active ? `Part ${active.partNumber} in progress` : 'Generate Next Part / Continue Script'}<ArrowRight className="w-3 h-3" /></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};


const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

const Stat = ({ icon: Icon, label, value, onClick }: { icon: React.ElementType; label: string; value: number | string; onClick?: () => void }) => (
  <button type="button" onClick={onClick} className="ui-card ui-card-interactive p-4 text-left">
    <div className="flex items-center gap-2 text-[12px] text-slate-400"><Icon className="h-4 w-4 text-violet-300" />{label}</div>
    <p className="mt-3 ui-kpi">{value}</p>
  </button>
);

export const DashboardOverview: React.FC<Props & { userName?: string }> = ({ accounts, posts, videos, experiments, hasResearch, onNavigate, onAutoEdit, onContinueSeries, onSelectVideoForStudio, onInstantPublishPost, onConnect, onOpenAutoPilot, isPublishingPostId, usage, userName }) => {
  const connected = accounts.filter((a) => a.connected).length;
  const scheduled = posts.filter((p) => p.status === 'scheduled');
  const published = posts.filter((p) => p.status === 'published');
  const upcoming = [...scheduled, ...posts.filter((p) => p.status === 'draft')].sort((a, b) => +new Date(a.scheduledTime) - +new Date(b.scheduledTime)).slice(0, 5);
  const [footage, setFootage] = useState<MediaAsset[] | null>(null);
  useEffect(() => { listMedia().then((a) => setFootage(a.filter((x) => x.contentType.startsWith('video/')).slice(0, 4))).catch(() => setFootage([])); }, []);

  const steps = [
    { done: connected > 0, label: 'Connect a social channel', action: onConnect, cta: 'Connect' },
    { done: (footage?.length || 0) > 0, label: 'Upload raw footage to auto-edit', action: () => onNavigate('auto-edit'), cta: 'Auto-Edit' },
    { done: hasResearch, label: 'Find what to post in the Idea Lab or Trend Radar', action: () => onNavigate('ideas'), cta: 'Get ideas' },
    { done: videos.length > 0, label: 'Make an AI video from an idea', action: () => onNavigate('video-studio'), cta: 'Open studio' },
    { done: posts.length > 0, label: 'Schedule your first post', action: () => onNavigate('scheduler'), cta: 'Schedule' },
    { done: experiments.length > 0, label: 'Test two hooks in the A/B Lab', action: () => onNavigate('ab-testing'), cta: 'Start a test' },
  ];
  const remaining = steps.filter((s) => !s.done).length;
  const firstName = (userName || '').split(' ')[0];

  return (
    <div className="space-y-6">
      <section className="ui-hero p-6 sm:p-8 ui-rise">
        <p className="ui-eyebrow">{greeting()}{firstName ? `, ${firstName}` : ''}</p>
        <h1 className="mt-3 text-[30px] sm:text-[42px] font-semibold leading-[1.04] text-white">What are we <span className="ui-serif ui-grad-text">making today?</span></h1>
        <div className="mt-7 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <button type="button" onClick={() => onNavigate('auto-edit')} className="group relative overflow-hidden rounded-[20px] border border-amber-200/25 bg-gradient-to-br from-amber-300/[.14] via-orange-400/[.06] to-transparent p-5 text-left transition-transform hover:-translate-y-0.5">
            <div className="flex items-center justify-between"><span className="grid grid-cols-1 h-11 w-11 place-items-center rounded-xl bg-amber-300 text-black"><Wand2 className="h-5 w-5" /></span><span className="ui-new">NEW</span></div>
            <p className="mt-5 text-[19px] font-semibold text-white">Auto-edit raw footage</p>
            <p className="mt-1 text-[13.5px] leading-relaxed text-slate-300">Cuts stutters and dead air, reads your message, adds hook, suspense and captions, polishes voice, colour and skin.</p>
            <div className="mt-4 flex flex-wrap gap-1.5">{[{ i: Scissors, t: 'Cuts' }, { i: Captions, t: 'Captions' }, { i: Mic, t: 'Voice' }].map((x) => <span key={x.t} className="ui-chip !bg-black/20"><x.i />{x.t}</span>)}</div>
            <ArrowRight className="absolute right-5 bottom-5 h-5 w-5 text-amber-200 transition-transform group-hover:translate-x-1" />
          </button>
          <button type="button" onClick={() => onNavigate('video-studio')} className="group relative rounded-[20px] border border-white/[.08] bg-black/20 p-5 text-left transition-transform hover:-translate-y-0.5">
            <span className="grid grid-cols-1 h-11 w-11 place-items-center rounded-xl border border-violet-300/25 bg-violet-500/15 text-violet-200"><Clapperboard className="h-5 w-5" /></span>
            <p className="mt-5 text-[17px] font-semibold text-white">AI video from an idea</p>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-400">Script, scenes, characters and voices — directed for you.</p>
            <ArrowRight className="absolute right-5 bottom-5 h-5 w-5 text-slate-400 transition-transform group-hover:translate-x-1" />
          </button>
          <button type="button" onClick={() => onNavigate('ideas')} className="group relative rounded-[20px] border border-white/[.08] bg-black/20 p-5 text-left transition-transform hover:-translate-y-0.5">
            <span className="grid grid-cols-1 h-11 w-11 place-items-center rounded-xl border border-violet-300/25 bg-violet-500/15 text-violet-200"><Lightbulb className="h-5 w-5" /></span>
            <p className="mt-5 text-[17px] font-semibold text-white">What should I post?</p>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-400">Fresh, specific ideas for creators, bloggers and filmmakers.</p>
            <ArrowRight className="absolute right-5 bottom-5 h-5 w-5 text-slate-400 transition-transform group-hover:translate-x-1" />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {[{ id: 'series' as Tab, l: 'Series & Films', i: Film }, { id: 'ad-studio' as Tab, l: 'Ad Studio', i: Megaphone }, { id: 'trends-hashtags' as Tab, l: 'Trend Radar', i: Radar }, { id: 'scheduler' as Tab, l: 'Scheduler', i: CalendarClock }].map((x) => (
            <button key={x.id} type="button" onClick={() => onNavigate(x.id)} className="ui-btn ui-btn-secondary ui-btn-sm"><x.i />{x.l}</button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Share2} label="Channels connected" value={`${connected} / ${accounts.length}`} onClick={() => onNavigate('accounts')} />
        <Stat icon={Video} label="AI videos made" value={videos.length} onClick={() => onNavigate('video-studio')} />
        <Stat icon={CalendarClock} label="Posts scheduled" value={scheduled.length} onClick={() => onNavigate('scheduler')} />
        <Stat icon={Send} label="Posts published" value={published.length} onClick={() => onNavigate('analytics')} />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)]">
        <div className="ui-card p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div><h2 className="text-[15px] font-semibold text-white">Your latest footage</h2><p className="text-[12.5px] text-slate-500">One tap to a finished edit.</p></div>
            <button type="button" onClick={() => onNavigate('library')} className="ui-btn ui-btn-ghost ui-btn-sm">Media Library<ArrowRight /></button>
          </div>
          {footage === null ? <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-white/[.03]" />)}</div> : footage.length ? (
            <ul className="space-y-2">
              {footage.map((a) => (
                <li key={a.id} className="flex items-center gap-3 ui-well p-3">
                  <span className="grid grid-cols-1 h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-500/10 text-violet-200"><Film className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium text-white">{a.name}</span><span className="text-[11.5px] text-slate-500">{prettySize(a.size)} · {new Date(a.createdAt).toLocaleDateString()}</span></span>
                  <button type="button" onClick={() => onAutoEdit(a.id)} className="ui-btn ui-btn-signal ui-btn-sm shrink-0"><Wand2 />Auto-Edit</button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center"><p className="text-sm text-slate-300">No footage yet.</p><button type="button" onClick={() => onNavigate('auto-edit')} className="mt-3 ui-btn ui-btn-signal ui-btn-sm"><Wand2 />Upload & auto-edit</button></div>
          )}
        </div>

        <div className="space-y-6">
          {usage && (
            <div className="ui-card p-5">
              <div className="flex items-center justify-between text-[13px]"><span className="font-semibold text-white">AI video seconds</span><span className="text-slate-400 ui-tabular">{usage.secondsLimit >= 1_000_000 ? `${usage.secondsUsed}s · unlimited` : `${usage.secondsUsed} / ${usage.secondsLimit}s`}{usage.topupSeconds ? ` (+${usage.topupSeconds}s)` : ''}</span></div>
              <div className="mt-3 ui-meter"><span style={{ width: `${usage.secondsLimit >= 1_000_000 ? 100 : Math.min(100, (usage.secondsUsed / Math.max(1, usage.secondsLimit)) * 100)}%` }} /></div>
              <p className="mt-2 text-[12px] text-slate-500">Auto-Edit of your own footage doesn't use AI video seconds.</p>
            </div>
          )}
          {remaining > 0 && (
            <div className="ui-card p-5">
              <div className="flex items-center justify-between"><h2 className="text-[15px] font-semibold text-white">Get set up</h2><span className="text-[12px] text-slate-500 ui-tabular">{steps.length - remaining}/{steps.length}</span></div>
              <div className="mt-3 ui-meter"><span style={{ width: `${((steps.length - remaining) / steps.length) * 100}%` }} /></div>
              <ul className="mt-3 space-y-1">
                {steps.map((s) => (
                  <li key={s.label}>
                    <button type="button" disabled={s.done} onClick={s.action} className="flex w-full items-center justify-between gap-3 rounded-lg px-1.5 py-1.5 text-left text-[13px] hover:bg-white/[.03] disabled:hover:bg-transparent">
                      <span className={`flex items-center gap-2 ${s.done ? 'text-slate-500 line-through' : 'text-slate-200'}`}>{s.done ? <Check className="h-4 w-4 text-emerald-400" /> : <Circle className="h-4 w-4 text-slate-600" />}{s.label}</span>
                      {!s.done && <span className="flex shrink-0 items-center gap-1 text-[12px] text-violet-300">{s.cta}<ArrowRight className="h-3 w-3" /></span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <SeriesShortcut onOpen={onContinueSeries} onAll={() => onNavigate('series')} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="ui-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-white">Up next</h2>
            <button onClick={() => onNavigate('scheduler')} className="ui-btn ui-btn-ghost ui-btn-sm">Scheduler<ArrowRight /></button>
          </div>
          {upcoming.length === 0 ? <p className="py-6 text-center text-[13px] text-slate-500">Nothing scheduled yet.</p> : (
            <ul className="divide-y divide-white/[.06]">
              {upcoming.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-slate-100">{p.title}</p>
                    <p className="text-[11.5px] text-slate-500">{p.platforms.join(', ') || 'No channel'} · {new Date(p.scheduledTime).toLocaleString()} · <span className={p.status === 'draft' ? 'text-amber-300' : 'text-emerald-400'}>{p.status}</span></p>
                  </div>
                  <button disabled={isPublishingPostId === p.id} onClick={() => onInstantPublishPost(p)} className="ui-btn ui-btn-secondary ui-btn-sm shrink-0">
                    {isPublishingPostId === p.id && <Loader2 className="animate-spin" />}Publish now
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="ui-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-white">Recent AI videos</h2>
            <button onClick={onOpenAutoPilot} className="ui-btn ui-btn-ghost ui-btn-sm"><Bot />Auto-Pilot batch</button>
          </div>
          {videos.length === 0 ? <p className="py-6 text-center text-[13px] text-slate-500">No AI videos yet.</p> : (
            <ul className="divide-y divide-white/[.06]">
              {videos.slice(0, 5).map((v) => (
                <li key={v.id}>
                  <button onClick={() => onSelectVideoForStudio(v.id)} className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-2.5 text-left hover:bg-white/[.03]">
                    <span className="min-w-0"><span className="block truncate text-[13px] font-medium text-slate-100">{v.title}</span><span className="text-[11.5px] text-slate-500">{v.aspectRatio} · {v.estimatedDuration}s · {new Date(v.createdAt).toLocaleDateString()}</span></span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
