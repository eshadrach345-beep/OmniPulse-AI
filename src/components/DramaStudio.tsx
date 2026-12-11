import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ChevronDown, Clapperboard, Dices, Film, History, Loader2, Play, Plus, Settings2, Sparkles, Wand2 } from 'lucide-react';
import type { AspectRatioType, CameraProfileId, CastId, DialogueId, EndingId, GenreId, PresentationId, StoryMoodId, TropeId } from '../types';
import type { StoryFormat } from '../services/aiService';
import { Series, isOpen, type ProjectDetail, type ProjectSummary } from '../services/seriesService';
import { api } from '../services/api';
import { SeriesStudio } from './SeriesStudio';
import {
  CAMERA_OPTIONS, CAST_OPTIONS, DIALOGUE_OPTIONS, ENDING_OPTIONS, GENRE_OPTIONS, IDEA_STARTERS, MOOD_OPTIONS, TROPE_OPTIONS, TROPE_STARTERS,
  buildBrief, formatSeconds,
} from '../data/storyOptions';

type Mode = 'series' | 'film';
type Engine = 'deapi' | 'fal' | 'veo' | 'auto';
interface Props {
  nicheName: string;
  secondsLeft?: number | null;
  onUsageChanged?: () => void;
  /** An idea sent from elsewhere in the app (trends, Idea Lab, Blog Writer). */
  seed?: { prompt: string; at: number } | null;
  /** Opens the previous studio, for videos made before the Drama Studio. */
  onOpenClassic?: () => void;
}

const LOOKS: { id: string; label: string; format: StoryFormat; look: string }[] = [
  { id: 'live', label: 'Live action', format: 'drama', look: 'Cinematic live-action look, premium vertical short-drama production, real actors, natural skin tones, shallow depth of field' },
  { id: '3d', label: '3D animation', format: 'animation', look: '3D animated movie look' },
  { id: 'anime', label: 'Anime', format: 'animation', look: 'Cinematic anime look, clean line art, expressive faces, painted backgrounds' },
];
const FILM_STYLES: { id: PresentationId; label: string }[] = [
  { id: 'dialogue', label: 'Character drama' },
  { id: 'movie', label: 'Action movie' },
  { id: 'narrated', label: 'Narrated story' },
];
const LENGTHS = [{ s: 30, label: '30 sec' }, { s: 60, label: '1 min' }, { s: 90, label: '1.5 min' }, { s: 120, label: '2 min' }];
const EPISODES = [1, 3, 5, 8, 10];
const ENGINE_LABEL: Record<Engine, string> = { deapi: 'deAPI · LTX', fal: 'fal.ai · MiniMax', veo: 'Google Veo 3.1', auto: 'Auto (best available)' };
const STORE = 'op-drama-studio-v1';

const field = 'h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm text-white focus:border-violet-400/60 focus:outline-none';
const pick = <T extends string>(arr: { id: T }[], v: unknown, d: T): T => (arr.some((o) => o.id === v) ? (v as T) : d);

function Select<T extends string | number>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string; disabled?: boolean }[] }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</span>
      <span className="relative block">
        <select
          value={String(value)}
          onChange={(e) => { const o = options.find((x) => String(x.value) === e.target.value); if (o) onChange(o.value); }}
          className={`${field} appearance-none pr-8`}
        >
          {options.map((o) => <option key={String(o.value)} value={String(o.value)} disabled={o.disabled}>{o.label}</option>)}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      </span>
    </label>
  );
}

export const DramaStudio: React.FC<Props> = ({ nicheName, secondsLeft, onUsageChanged, seed, onOpenClassic }) => {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } })();
  const [mode, setMode] = useState<Mode>(saved.mode === 'film' ? 'film' : 'series');
  const [prompt, setPrompt] = useState('');
  const [trope, setTrope] = useState<TropeId>(pick(TROPE_OPTIONS, saved.trope, 'none'));
  const [genre, setGenre] = useState<GenreId>(pick(GENRE_OPTIONS, saved.genre, 'auto'));
  const [filmStyle, setFilmStyle] = useState<PresentationId>(pick(FILM_STYLES, saved.filmStyle, 'dialogue'));
  const [episodes, setEpisodes] = useState<number>(EPISODES.includes(saved.episodes) ? saved.episodes : 5);
  const [seconds, setSeconds] = useState<number>(LENGTHS.some((l) => l.s === saved.seconds) ? saved.seconds : 60);
  const [aspect, setAspect] = useState<AspectRatioType>(['9:16', '16:9', '1:1'].includes(saved.aspect) ? saved.aspect : '9:16');
  const [lookId, setLookId] = useState<string>(LOOKS.some((l) => l.id === saved.lookId) ? saved.lookId : 'live');
  const [engine, setEngine] = useState<Engine>('auto');
  const [engines, setEngines] = useState<{ fal: boolean; deapi: boolean } | null>(null);
  const [quality, setQuality] = useState<'balanced' | 'quality'>(saved.quality === 'quality' ? 'quality' : 'balanced');
  // Advanced: the writer decides all of these unless the person changes them.
  const [showMore, setShowMore] = useState(false);
  const [title, setTitle] = useState('');
  const [mood, setMood] = useState<StoryMoodId>('melodrama');
  const [camera, setCamera] = useState<CameraProfileId>('slow_dramatic_zoom');
  const [dialogue, setDialogue] = useState<DialogueId>('normal');
  const [ending, setEnding] = useState<EndingId>('cliffhanger');
  const [cast, setCast] = useState<CastId>('people');
  const [reviewFirst, setReviewFirst] = useState<boolean>(saved.reviewFirst !== false);
  const [autoAll, setAutoAll] = useState(false);
  const [ownScript, setOwnScript] = useState(false);
  const [leadName, setLeadName] = useState('');
  const [leadLook, setLeadLook] = useState('');
  // Library, continuing and the open production.
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [continuing, setContinuing] = useState<ProjectDetail | null>(null);
  const [openEpisode, setOpenEpisode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ mode, trope, genre, filmStyle, episodes, seconds, aspect, lookId, quality, reviewFirst })); } catch { /* storage blocked */ }
  }, [mode, trope, genre, filmStyle, episodes, seconds, aspect, lookId, quality, reviewFirst]);

  useEffect(() => {
    api.get<{ provider: Engine; falEnabled: boolean; deapiEnabled: boolean }>('/video/models')
      .then((r) => {
        setEngines({ fal: r.falEnabled, deapi: r.deapiEnabled });
        // deAPI first: it has working credit. fal.ai and Veo stay selectable.
        const preferred: Engine = r.deapiEnabled ? 'deapi' : r.falEnabled ? 'fal' : 'auto';
        setEngine(preferred);
      })
      .catch(() => setEngines({ fal: false, deapi: false }));
  }, []);

  const loadProjects = useCallback(async () => {
    try { setProjects(await Series.list()); } catch { setProjects([]); }
  }, []);
  useEffect(() => { void loadProjects(); }, [loadProjects]);

  // An idea sent from Trends, the Idea Lab or the Blog Writer starts a single film with that idea.
  useEffect(() => {
    if (!seed) return;
    setOpenEpisode(null); setContinuing(null); setMode('film'); setPrompt(seed.prompt.slice(0, 800)); setError('');
  }, [seed?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drama series get drama defaults; a single film ends cleanly unless the person changes it.
  useEffect(() => { if (!continuing) setEnding(mode === 'series' ? 'cliffhanger' : 'resolved'); }, [mode, continuing]);

  const look = LOOKS.find((l) => l.id === lookId) || LOOKS[0];
  const makeNow = mode === 'series' && !continuing && autoAll ? episodes : 1;
  const cost = seconds * makeNow;
  const short = secondsLeft != null && cost > secondsLeft;

  const surprise = () => {
    if (mode === 'series') {
      const pool = trope === 'none' ? Object.values(TROPE_STARTERS) : [TROPE_STARTERS[trope]];
      setPrompt(pool[Math.floor(Math.random() * pool.length)]);
    } else {
      const pool = IDEA_STARTERS[genre] || IDEA_STARTERS.auto;
      setPrompt(pool[Math.floor(Math.random() * pool.length)]);
    }
  };

  const startContinue = async (projectId: string) => {
    setError(''); setBusy(true);
    try {
      const d = await Series.get(projectId);
      if (d.activeEpisodeId) { setOpenEpisode(d.activeEpisodeId); return; }
      const b = d.defaults?.brief;
      if (d.defaults?.aspect) setAspect(d.defaults.aspect);
      const lk = LOOKS.find((l) => l.look === d.defaults?.look) || (d.defaults?.format === 'animation' ? LOOKS[1] : LOOKS[0]);
      setLookId(lk.id);
      if (b) {
        if (b.requestedSeconds && LENGTHS.some((l) => l.s === b.requestedSeconds)) setSeconds(b.requestedSeconds);
        if (b.trope) setTrope(b.trope);
        if (b.genre) setGenre(b.genre);
        if (b.mood) setMood(b.mood);
        if (b.cameraProfile) setCamera(b.cameraProfile);
        if (b.dialogue) setDialogue(b.dialogue);
        if (b.ending) setEnding(b.ending);
        if (b.cast) setCast(b.cast);
      }
      setOpenEpisode(null); setPrompt(''); setContinuing(d);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { setError(e instanceof Error ? e.message : 'This drama could not be opened.'); }
    finally { setBusy(false); }
  };

  const create = async () => {
    const pasted = ownScript && !continuing;
    const resumeScript = !!continuing?.recap?.hasRemainingScript && !prompt.trim();
    if (!continuing && !pasted && prompt.trim().length < 10) { setError('Describe the story in a sentence or two first, or press Surprise me.'); return; }
    if (pasted && prompt.trim().length < 40) { setError('Paste your script first. A few lines is enough to start.'); return; }
    const presentation: PresentationId = continuing ? (continuing.defaults?.brief?.presentation || 'shortdrama') : mode === 'series' ? 'shortdrama' : filmStyle;
    const built = buildBrief({
      seconds, sceneSeconds: 10, mood, camera, presentation, genre, intensity: 'balanced', dialogue, ending, cast, animalsTalk: false,
      trope: presentation === 'shortdrama' ? trope : 'none', lockEnabled: !continuing && leadLook.trim().length > 0, lockName: leadName, lockDescriptor: leadLook, secondsLeft,
    });
    if (built.ok === false) { setError(built.error); return; }
    setError(''); setBusy(true);
    try {
      const r = await Series.create({
        projectId: continuing?.project.id,
        title: continuing ? undefined : title.trim() || undefined,
        idea: pasted ? (title.trim() || prompt.trim().slice(0, 160)) : prompt.trim() || 'Continue the story from where the last episode ended, and end on a stronger cliffhanger.',
        mode: pasted || resumeScript ? 'paste' : 'ai',
        script: pasted ? prompt.trim() : undefined,
        format: look.format, look: look.look, aspectRatio: aspect, niche: nicheName, brief: built.brief,
        reviewFirst, characterReferences: false,
        videoProvider: engine, videoQuality: quality,
        series: !continuing && mode === 'series' ? { parts: episodes, deliver: autoAll ? 'all' : 'one' } : undefined,
      });
      onUsageChanged?.();
      setContinuing(null); setPrompt(''); setTitle(''); setOpenEpisode(r.episodeId);
      void loadProjects();
    } catch (e) { setError(e instanceof Error ? e.message : 'The production could not be started.'); }
    finally { setBusy(false); }
  };

  const engineOptions = useMemo(() => ([
    { value: 'deapi' as Engine, label: ENGINE_LABEL.deapi + (engines && !engines.deapi ? ' (not connected)' : ''), disabled: !!engines && !engines.deapi },
    { value: 'fal' as Engine, label: ENGINE_LABEL.fal + (engines && !engines.fal ? ' (not connected)' : ''), disabled: !!engines && !engines.fal },
    { value: 'veo' as Engine, label: ENGINE_LABEL.veo + (engines && !engines.fal ? ' (not connected)' : ''), disabled: !!engines && !engines.fal },
    { value: 'auto' as Engine, label: ENGINE_LABEL.auto },
  ]), [engines]);

  // ------------------------------------------------------------------ an open production (progress, script review, playback)
  if (openEpisode) {
    return (
      <SeriesStudio
        key={openEpisode}
        nicheName={nicheName}
        secondsLeft={secondsLeft}
        onUsageChanged={onUsageChanged}
        openEpisodeId={openEpisode}
        onBack={() => { setOpenEpisode(null); void loadProjects(); }}
        onContinue={(projectId) => void startContinue(projectId)}
      />
    );
  }

  const nextNumber = continuing?.nextPartNumber || 1;
  return (
    <div className="space-y-6">
      {/* ------------------------------------------------ header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">Drama Studio</h1>
          <p className="mt-1 text-sm text-slate-400">Write, cast and film vertical drama series and short films from a single idea.</p>
        </div>
        {onOpenClassic && <button type="button" onClick={onOpenClassic} className="ui-btn ui-btn-ghost ui-btn-sm"><History />Earlier videos &amp; tools</button>}
      </div>

      {/* ------------------------------------------------ composer */}
      <section className="ui-card p-4 sm:p-6">
        {continuing ? (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setContinuing(null)} className="ui-btn ui-btn-ghost ui-btn-sm"><ArrowLeft />Cancel</button>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-300">Episode {nextNumber}{continuing.project.targetParts > 1 ? ` of ${continuing.project.targetParts}` : ''}</p>
              <p className="truncate text-base font-semibold text-white">{continuing.project.title}</p>
            </div>
          </div>
        ) : (
          <div className="mb-4 inline-flex rounded-xl border border-white/10 bg-black/30 p-1" role="tablist">
            {([['series', 'Drama series'], ['film', 'Short film']] as [Mode, string][]).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}
                className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${mode === id ? 'bg-white text-black' : 'text-slate-300 hover:text-white'}`}>{label}</button>
            ))}
          </div>
        )}

        {continuing?.recap && (
          <p className="mb-3 rounded-xl border border-white/[.06] bg-black/20 p-3 text-xs leading-relaxed text-slate-300"><span className="font-semibold text-slate-100">Previously: </span>{continuing.recap.storySoFar || continuing.recap.logline}</p>
        )}

        <div className="relative">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            maxLength={ownScript && !continuing ? 20000 : 800}
            rows={5}
            placeholder={continuing ? 'What happens in this episode? Leave it empty and the writer continues the story and raises the stakes.'
              : ownScript ? 'Paste your script here. It is split into scenes and filmed as written.'
              : mode === 'series' ? 'Describe your drama. e.g. A cleaner at a luxury hotel is humiliated by a rich family, not knowing she owns the building.'
              : 'Describe your film. e.g. A night-shift nurse realises the patient in room 9 is the man who disappeared with her sister.'}
            className="w-full resize-y rounded-2xl border border-white/10 bg-black/30 p-4 pb-12 text-[15px] leading-relaxed text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none"
          />
          {!continuing && !ownScript && (
            <button type="button" onClick={surprise} className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-lg bg-white/[.06] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/10"><Dices className="h-3.5 w-3.5" />Surprise me</button>
          )}
          <span className="absolute bottom-3 right-3 text-[11px] text-slate-500">{prompt.length}/{ownScript && !continuing ? '20000' : '800'}</span>
        </div>

        {/* the few choices that matter, as dropdowns */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {!continuing && (mode === 'series'
            ? <Select label="Story" value={trope} onChange={setTrope} options={TROPE_OPTIONS.map((o) => ({ value: o.id, label: o.id === 'none' ? 'Writer decides' : o.label }))} />
            : <Select label="Style" value={filmStyle} onChange={setFilmStyle} options={FILM_STYLES.map((o) => ({ value: o.id, label: o.label }))} />)}
          {!continuing && mode === 'series' && <Select label="Episodes" value={episodes} onChange={setEpisodes} options={EPISODES.map((n) => ({ value: n, label: n === 1 ? '1 episode' : `${n} episodes` }))} />}
          {!continuing && mode === 'film' && <Select label="Genre" value={genre} onChange={setGenre} options={GENRE_OPTIONS.map((o) => ({ value: o.id, label: o.id === 'auto' ? 'Writer decides' : o.label }))} />}
          <Select label={mode === 'series' || continuing ? 'Episode length' : 'Length'} value={seconds} onChange={setSeconds} options={LENGTHS.map((l) => ({ value: l.s, label: l.label }))} />
          <Select label="Format" value={aspect} onChange={setAspect} options={[{ value: '9:16' as AspectRatioType, label: 'Vertical 9:16' }, { value: '16:9' as AspectRatioType, label: 'Widescreen 16:9' }, { value: '1:1' as AspectRatioType, label: 'Square 1:1' }]} />
          <Select label="Look" value={lookId} onChange={setLookId} options={LOOKS.map((l) => ({ value: l.id, label: l.label }))} />
          <Select label="Video engine" value={engine} onChange={setEngine} options={engineOptions} />
        </div>

        {/* everything else is optional; the writer decides it */}
        <button type="button" onClick={() => setShowMore((v) => !v)} className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white" aria-expanded={showMore}>
          <Settings2 className="h-3.5 w-3.5" />More options <ChevronDown className={`h-3.5 w-3.5 transition ${showMore ? 'rotate-180' : ''}`} />
        </button>
        {showMore && (
          <div className="mt-3 grid grid-cols-2 gap-3 rounded-2xl border border-white/[.06] bg-black/20 p-4 sm:grid-cols-3 lg:grid-cols-4">
            {!continuing && (
              <label className="col-span-2 block">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-400">Title (optional)</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="The writer names it if left empty" className={field} />
              </label>
            )}
            {mode === 'series' && !continuing && <Select label="Genre" value={genre} onChange={setGenre} options={GENRE_OPTIONS.map((o) => ({ value: o.id, label: o.id === 'auto' ? 'Writer decides' : o.label }))} />}
            <Select label="Tone" value={mood} onChange={setMood} options={MOOD_OPTIONS.map((o) => ({ value: o.id, label: o.label }))} />
            <Select label="Camera" value={camera} onChange={setCamera} options={CAMERA_OPTIONS.map((o) => ({ value: o.id, label: o.label }))} />
            <Select label="Dialogue" value={dialogue} onChange={setDialogue} options={DIALOGUE_OPTIONS.map((o) => ({ value: o.id, label: o.label }))} />
            <Select label="Ending" value={ending} onChange={setEnding} options={ENDING_OPTIONS.map((o) => ({ value: o.id, label: o.label }))} />
            {!continuing && <Select label="Characters" value={cast} onChange={setCast} options={CAST_OPTIONS.map((o) => ({ value: o.id, label: o.label }))} />}
            <Select label="Quality" value={quality} onChange={setQuality} options={[{ value: 'balanced' as const, label: 'Standard' }, { value: 'quality' as const, label: 'High (costs more on fal.ai)' }]} />
            {!continuing && (
              <>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-400">Lead character (optional)</span>
                  <input value={leadName} onChange={(e) => setLeadName(e.target.value)} maxLength={30} placeholder="Name" className={field} />
                </label>
                <label className="col-span-2 block">
                  <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-400">Lead's look, kept the same in every shot</span>
                  <input value={leadLook} onChange={(e) => setLeadLook(e.target.value)} maxLength={240} placeholder="e.g. woman in her late 20s, long braids, cream trench coat, small gold earrings" className={field} />
                </label>
              </>
            )}
            <div className="col-span-2 flex flex-col gap-2 text-sm text-slate-300 sm:col-span-3 lg:col-span-4">
              <label className="flex items-center gap-2"><input type="checkbox" checked={reviewFirst} onChange={(e) => setReviewFirst(e.target.checked)} />Let me read and edit the script before filming (saves credit)</label>
              {mode === 'series' && !continuing && episodes > 1 && <label className="flex items-center gap-2"><input type="checkbox" checked={autoAll} onChange={(e) => setAutoAll(e.target.checked)} />Film all {episodes} episodes one after another</label>}
              {!continuing && <label className="flex items-center gap-2"><input type="checkbox" checked={ownScript} onChange={(e) => setOwnScript(e.target.checked)} />I have my own script</label>}
            </div>
          </div>
        )}

        {error && <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className={`text-xs ${short ? 'text-amber-300' : 'text-slate-400'}`}>
            {makeNow > 1 ? `${makeNow} episodes × ${formatSeconds(seconds)} = ${formatSeconds(cost)} of video` : `${formatSeconds(seconds)} of video`}
            {secondsLeft != null && ` · ${formatSeconds(Math.max(0, secondsLeft))} left on your plan`}
            {reviewFirst && ' · nothing is filmed until you approve the script'}
          </p>
          <button type="button" onClick={create} disabled={busy} className="ui-btn ui-btn-primary ui-btn-lg">
            {busy ? <Loader2 className="animate-spin" /> : <Wand2 />}
            {continuing ? `Create episode ${nextNumber}` : mode === 'series' ? (reviewFirst ? 'Write episode 1' : 'Create episode 1') : (reviewFirst ? 'Write the script' : 'Create film')}
          </button>
        </div>
      </section>

      {/* ------------------------------------------------ library */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">Your productions</h2>
          {projects && projects.length > 0 && <button type="button" onClick={() => void loadProjects()} className="text-xs text-slate-400 hover:text-white">Refresh</button>}
        </div>
        {projects === null && <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
        {projects && projects.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center">
            <Clapperboard className="mx-auto h-8 w-8 text-violet-300" />
            <p className="mt-2 text-sm text-slate-300">Your series and films appear here.</p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {(projects || []).map((p) => {
            const active = p.episodes.find((e) => isOpen(e.status));
            const done = p.episodes.filter((e) => e.status === 'COMPLETED');
            const latest = active || done[done.length - 1] || p.episodes[p.episodes.length - 1];
            const failed = !active && p.episodes.some((e) => e.status === 'FAILED') && !done.length;
            const isSeries = p.episodes.length > 1 || /series|drama/i.test(p.genre || '');
            return (
              <article key={p.id} className="group flex flex-col overflow-hidden rounded-2xl border border-white/[.08] bg-gradient-to-b from-violet-950/50 via-slate-950 to-black">
                <button type="button" onClick={() => latest && setOpenEpisode(latest.id)} disabled={!latest} className="relative flex aspect-[3/4] flex-col justify-end p-3 text-left">
                  <Film className="absolute right-3 top-3 h-4 w-4 text-white/30" />
                  {active && <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-violet-500/90 px-2 py-0.5 text-[10px] font-semibold text-white"><Loader2 className="h-3 w-3 animate-spin" />{active.status === 'REVIEW' ? 'Script ready' : active.status === 'PAUSED' ? 'Paused' : 'In production'}</span>}
                  {failed && <span className="absolute left-3 top-3 rounded-full bg-rose-500/90 px-2 py-0.5 text-[10px] font-semibold text-white">Stopped</span>}
                  <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-200/80">{p.genre || 'Drama'}</span>
                  <span className="mt-1 line-clamp-3 font-serif text-lg font-semibold leading-tight text-white">{p.title || 'Untitled'}</span>
                  <span className="mt-1.5 text-[11px] text-slate-400">{done.length} {isSeries ? (done.length === 1 ? 'episode' : 'episodes') : 'finished'}{p.episodes.length > done.length && !active ? '' : ''}</span>
                  <span className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100"><span className="rounded-full bg-white/90 p-3 text-black"><Play className="h-5 w-5" /></span></span>
                </button>
                {!active && done.length > 0 && (
                  <button type="button" onClick={() => void startContinue(p.id)} disabled={busy} className="flex items-center justify-center gap-1.5 border-t border-white/[.06] py-2.5 text-xs font-medium text-slate-200 hover:bg-white/[.04]"><Plus className="h-3.5 w-3.5" />Next episode</button>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <p className="flex items-center gap-1.5 text-[11px] text-slate-500"><Sparkles className="h-3 w-3" />Every episode opens on a hook and ends on a cliffhanger. Characters, places and the story so far carry into the next episode.</p>
    </div>
  );
};
