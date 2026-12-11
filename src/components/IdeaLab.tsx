import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpenText, Building2, Check, Clapperboard, Copy, ExternalLink, Globe2, Lightbulb, ListChecks, Loader2, Radar, RefreshCw, Sparkles, Video, Wand2 } from 'lucide-react';
import { api } from '../services/api';

type Audience = 'creator' | 'blogger' | 'filmmaker' | 'brand';
interface IdeaSource { title: string; url: string; domain: string; snippet: string; publishedAt?: string }
interface Idea { title: string; format: string; hook: string; angle: string; whyNow: string; outline: string[]; keywords: string[]; effort: 'quick' | 'medium' | 'ambitious'; source: IdeaSource | null }

const AUDIENCES: { id: Audience; label: string; blurb: string; icon: React.ElementType; platforms: string[] }[] = [
  { id: 'creator', label: 'Creator', blurb: 'Shorts, Reels, TikTok, YouTube', icon: Video, platforms: ['TikTok', 'Instagram Reels', 'YouTube Shorts', 'YouTube', 'LinkedIn'] },
  { id: 'blogger', label: 'Blogger', blurb: 'Posts, guides, newsletters', icon: BookOpenText, platforms: ['Blog (SEO)', 'Newsletter', 'Medium', 'Substack', 'LinkedIn articles'] },
  { id: 'filmmaker', label: 'Filmmaker', blurb: 'Short films, series, trailers', icon: Clapperboard, platforms: ['YouTube', 'Film festivals', 'TikTok series', 'Instagram', 'Vimeo'] },
  { id: 'brand', label: 'Brand', blurb: 'Ads, launches, social', icon: Building2, platforms: ['Instagram', 'TikTok', 'Facebook', 'LinkedIn', 'YouTube'] },
];
const STORE = 'op-idea-lab-v1';
const EFFORT: Record<Idea['effort'], string> = { quick: 'Quick win', medium: 'Half a day', ambitious: 'Big swing' };

interface Props {
  nicheName: string;
  onMakeVideo: (prompt: string) => void;
  onDraftPost: (title: string, caption: string, hashtags: string[]) => void;
  onOpenTrends: () => void;
  onAutoEdit: () => void;
  onWriteBlog?: (topic: string, keyword: string) => void;
}

export const IdeaLab: React.FC<Props> = ({ nicheName, onMakeVideo, onDraftPost, onOpenTrends, onAutoEdit, onWriteBlog }) => {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; } })();
  const [audience, setAudience] = useState<Audience>(saved?.audience || 'creator');
  const [topic, setTopic] = useState<string>(saved?.topic || nicheName || '');
  const [platform, setPlatform] = useState<string>(saved?.platform || AUDIENCES[0].platforms[0]);
  const [fresh, setFresh] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ideas, setIdeas] = useState<Idea[]>(saved?.ideas || []);
  const [grounded, setGrounded] = useState<boolean>(!!saved?.grounded);
  const [copied, setCopied] = useState<string | null>(null);
  const meta = AUDIENCES.find((a) => a.id === audience)!;

  useEffect(() => { if (!meta.platforms.includes(platform)) setPlatform(meta.platforms[0]); }, [audience]); // eslint-disable-line react-hooks/exhaustive-deps

  const generate = async () => {
    if (topic.trim().length < 2) { setError('Tell us your niche or topic first.'); return; }
    setBusy(true); setError('');
    try {
      const r = await api.post<{ ideas: Idea[]; grounded: boolean }>('/ai/idea-lab', { audience, topic: topic.trim(), platform, fresh, count: 6 });
      setIdeas(r.ideas); setGrounded(r.grounded);
      try { localStorage.setItem(STORE, JSON.stringify({ audience, topic, platform, ideas: r.ideas, grounded: r.grounded })); } catch { /* storage unavailable */ }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not generate ideas.'); }
    finally { setBusy(false); }
  };

  const brief = (i: Idea) => [`${i.title} (${i.format})`, `Hook: ${i.hook}`, `Angle: ${i.angle}`, i.whyNow && `Why now: ${i.whyNow}`, 'Outline:', ...i.outline.map((o, n) => `${n + 1}. ${o}`), i.keywords.length ? `Keywords: ${i.keywords.join(', ')}` : '', i.source ? `Source: ${i.source.url}` : ''].filter(Boolean).join('\n');
  const copy = (i: Idea) => { void navigator.clipboard?.writeText(brief(i)).then(() => { setCopied(i.title); setTimeout(() => setCopied(null), 1600); }); };

  return (
    <div className="space-y-6">
      <section className="ui-hero p-6 sm:p-9 ui-rise">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
          <div>
            <span className="ui-chip ui-chip-violet"><Lightbulb />Idea Lab</span>
            <h1 className="mt-4 text-[32px] sm:text-[46px] font-semibold leading-[1.03] text-white">Never stare at a blank<br /><span className="ui-serif ui-grad-text">“what do I post today?”</span></h1>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-slate-300">Ideas built for how you publish — hooks, angles and outlines grounded in what people are talking about right now, ready to film, write or shoot.</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {AUDIENCES.map((a) => (
              <button key={a.id} type="button" onClick={() => setAudience(a.id)} aria-pressed={audience === a.id}
                className={`flex flex-col items-start rounded-2xl border p-4 text-left transition-colors ${audience === a.id ? 'border-violet-400/50 bg-violet-500/[.12]' : 'border-white/[.08] bg-black/20 hover:border-white/15'}`}>
                <a.icon className={`h-5 w-5 ${audience === a.id ? 'text-violet-200' : 'text-slate-400'}`} />
                <span className="mt-3 block text-[14px] font-semibold text-white">I'm a {a.label.toLowerCase()}</span>
                <span className="block text-[12px] text-slate-400">{a.blurb}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="ui-card p-5 sm:p-6 ui-rise ui-rise-2">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] md:items-end">
          <label className="block text-xs font-medium text-slate-400">Your niche or topic
            <input value={topic} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void generate(); }} maxLength={160} className="ui-input mt-1.5" placeholder="e.g. budget travel in West Africa, AI tools for teachers, horror shorts" />
          </label>
          <label className="block text-xs font-medium text-slate-400">Where you publish
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="ui-input mt-1.5">{meta.platforms.map((p) => <option key={p}>{p}</option>)}</select>
          </label>
          <button type="button" onClick={generate} disabled={busy} className="ui-btn ui-btn-primary ui-btn-lg">{busy ? <Loader2 className="animate-spin" /> : <Sparkles />}{ideas.length ? 'New ideas' : 'Get ideas'}</button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-3 text-[13px] text-slate-300">
            <button type="button" role="switch" aria-checked={fresh} onClick={() => setFresh((v) => !v)} className="ui-switch" aria-label="Use today's web" />
            <span><Globe2 className="mr-1 inline h-3.5 w-3.5 text-violet-300" />Ground ideas in today's web <span className="text-slate-500">(slower, fresher)</span></span>
          </label>
          <button type="button" onClick={onOpenTrends} className="ui-btn ui-btn-ghost ui-btn-sm"><Radar />Need raw trend data? Open Trend Radar</button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
      </section>

      {busy && !ideas.length && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-64 animate-pulse rounded-[20px] bg-white/[.03]" />)}</div>
      )}

      {ideas.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="text-lg font-semibold text-white">{ideas.length} ideas for {topic}</h2><p className="text-sm text-slate-400">{grounded ? 'Grounded in fresh sources from the web — check the linked source before publishing claims.' : 'Evergreen angles (no live sources used).'}</p></div>
            <button type="button" onClick={generate} disabled={busy} className="ui-btn ui-btn-secondary ui-btn-sm">{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}Refresh</button>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {ideas.map((idea, n) => (
              <article key={idea.title} className="ui-card ui-card-interactive flex flex-col p-5 ui-rise" style={{ animationDelay: `${n * 40}ms` }}>
                <div className="flex flex-wrap items-center gap-1.5"><span className="ui-chip ui-chip-violet">{idea.format}</span><span className="ui-chip">{EFFORT[idea.effort]}</span></div>
                <h3 className="mt-3 text-[17px] font-semibold leading-snug text-white">{idea.title}</h3>
                {idea.hook && <p className="mt-2 ui-serif text-[17px] leading-snug text-violet-100">“{idea.hook}”</p>}
                {idea.angle && <p className="mt-2 text-[13px] leading-relaxed text-slate-300">{idea.angle}</p>}
                {idea.whyNow && <p className="mt-2 text-[12.5px] text-slate-400"><span className="font-semibold text-amber-200">Why now · </span>{idea.whyNow}</p>}
                {idea.source && <a href={idea.source.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex max-w-full items-center gap-1.5 text-[12px] text-violet-300 hover:text-violet-200"><ExternalLink className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{idea.source.domain || idea.source.title}</span></a>}
                {idea.outline.length > 0 && (
                  <details className="mt-3 group">
                    <summary className="flex cursor-pointer list-none items-center gap-2 text-[12.5px] font-medium text-slate-300"><ListChecks className="h-4 w-4 text-slate-400" />{audience === 'blogger' ? 'Article outline' : audience === 'filmmaker' ? 'Story beats' : 'Beat sheet'}</summary>
                    <ol className="mt-2 space-y-1 pl-6 text-[12.5px] text-slate-300 list-decimal">{idea.outline.map((o) => <li key={o}>{o}</li>)}</ol>
                  </details>
                )}
                {idea.keywords.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{idea.keywords.map((k) => <span key={k} className="rounded-md bg-white/[.05] px-1.5 py-0.5 text-[11px] text-slate-400">{audience === 'blogger' ? k : `#${k.replace(/\s+/g, '')}`}</span>)}</div>}
                <div className="mt-auto flex flex-wrap gap-1.5 pt-4">
                  {audience === 'blogger' && onWriteBlog && <button type="button" onClick={() => onWriteBlog(idea.title, idea.keywords[0] || '')} className="ui-btn ui-btn-primary ui-btn-sm"><Wand2 />Write this article</button>}
                  {audience !== 'blogger' && <button type="button" onClick={() => onMakeVideo(`${idea.title}. Hook: ${idea.hook}. ${idea.angle} Beats: ${idea.outline.join('; ')}`)} className="ui-btn ui-btn-primary ui-btn-sm"><Wand2 />Make with AI</button>}
                  <button type="button" onClick={() => onDraftPost(idea.title, `${idea.hook}\n\n${idea.angle}`, idea.keywords.slice(0, 5).map((k) => `#${k.replace(/\s+/g, '')}`))} className="ui-btn ui-btn-secondary ui-btn-sm">Save as draft post</button>
                  <button type="button" onClick={() => copy(idea)} className="ui-btn ui-btn-ghost ui-btn-sm">{copied === idea.title ? <Check /> : <Copy />}{copied === idea.title ? 'Copied' : 'Copy brief'}</button>
                </div>
              </article>
            ))}
          </div>
          {audience === 'creator' && (
            <div className="ui-card flex flex-wrap items-center justify-between gap-3 p-5">
              <div><p className="text-[15px] font-semibold text-white">Filmed one of these?</p><p className="text-sm text-slate-400">Drop the raw take into Auto-Edit — it cuts the fumbles and adds the hook, captions and suspense for you.</p></div>
              <button type="button" onClick={onAutoEdit} className="ui-btn ui-btn-signal"><Wand2 />Open Auto-Edit<ArrowRight /></button>
            </div>
          )}
        </section>
      )}

      {!ideas.length && !busy && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[['Specific, not generic', 'Every idea makes one clear promise to your audience.'], ['Ready to make', 'Hooks, beats, outlines and keywords included.'], ['One tap to create', 'Send an idea to the AI studio or your post drafts.']].map(([t, d]) => (
            <div key={t} className="ui-card p-5"><p className="text-[14px] font-semibold text-white">{t}</p><p className="mt-1 text-[13px] text-slate-400">{d}</p></div>
          ))}
        </div>
      )}
    </div>
  );
};
