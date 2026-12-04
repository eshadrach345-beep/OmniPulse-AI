import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, AlertTriangle, ArrowLeft, AudioLines, BookOpenText, Captions, Check, CheckCircle2, ChevronDown, Clapperboard, Clock3, CloudUpload, Copy, Download, Eye, Film, Flame,
  History, Loader2, MessageSquareQuote, Mic, Palette, Play, RefreshCw, Repeat2, Scissors, Send, Sparkles, SlidersHorizontal, Sun, Type, Wand2, X, Zap,
} from 'lucide-react';
import { ApiError } from '../services/api';
import { MediaAsset, VIDEO_ACCEPT, listMedia, mediaUrl, prettySize, uploadMediaFile } from '../services/media';
import {
  AeAnalysis, AeDirection, AeJobSummary, AePlan, AeSettings, AnalyzeResult, AutoEditApi, CREATOR_STYLES, DEFAULT_SETTINGS, FinishResult, FPS, RenderProgress,
  captionLines, fmtTime, followRender, segmentTable,
} from '../services/autoEdit';
import { StylePicker, VisualLayer, VisualsPanel, creditsFor, outToSource, speakerLowered, speakerShift } from './autoEditVisuals';
import { GeneratedVideo, PlatformId, SocialAccount } from '../types';

type Stage = 'pick' | 'working' | 'review' | 'rendering' | 'done';
type StepState = 'idle' | 'run' | 'done' | 'error' | 'skip';
interface Step { state: StepState; detail: string }

interface Props {
  initialAssetId: string | null;
  onConsumeInitialAsset: () => void;
  accounts: SocialAccount[];
  onRequestConnect: () => void;
  onOpenInTimeline: (asset: MediaAsset) => void;
  onPublish: (video: GeneratedVideo, caption: string, platforms: PlatformId[]) => Promise<void>;
  onNotify: (message: string) => void;
}

const PLATFORMS = ['TikTok, Reels & Shorts', 'YouTube', 'Instagram feed', 'LinkedIn', 'Podcast clip', 'Course or tutorial', 'Film or trailer'];
const LANGUAGES: [string, string][] = [['', 'Detect automatically'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['pt', 'Portuguese'], ['de', 'German'], ['it', 'Italian'], ['hi', 'Hindi'], ['ar', 'Arabic'], ['yo', 'Yoruba'], ['ha', 'Hausa'], ['sw', 'Swahili']];
const ACCENTS = ['#FFD84D', '#7CFFB2', '#FF6B9A', '#6FD3FF', '#FF8A3D', '#C7A6FF', '#FFFFFF'];

/** For a video that is already an OmniPulse edit: clean it up without burning a second set of captions and titles on top. */
const LIGHT_TOUCH: Partial<AeSettings> = { captions: 'off', hookTitle: false, keyPoints: false, cta: false, suspense: false, progressBar: false, soundFx: false, emphasisZoom: false, broll: 'off' };

// The edit being worked on is remembered in this browser so leaving the page never loses it.
const ACTIVE_KEY = 'omnipulse.autoEdit.active';
const rememberActive = (id: string | null) => { try { if (id) localStorage.setItem(ACTIVE_KEY, id); else localStorage.removeItem(ACTIVE_KEY); } catch { /* storage unavailable */ } };
const readActive = () => { try { return localStorage.getItem(ACTIVE_KEY) || ''; } catch { return ''; } };

export const AutoEditStudio: React.FC<Props> = ({ initialAssetId, onConsumeInitialAsset, accounts, onRequestConnect, onOpenInTimeline, onPublish, onNotify }) => {
  const [stage, setStage] = useState<Stage>('pick');
  const [assets, setAssets] = useState<MediaAsset[] | null>(null);
  const [selected, setSelected] = useState<MediaAsset | null>(null);
  const [goal, setGoal] = useState('');
  const [platform, setPlatform] = useState(PLATFORMS[0]);
  const [language, setLanguage] = useState('');
  const [settings, setSettings] = useState<AeSettings>(DEFAULT_SETTINGS);
  const [upload, setUpload] = useState<{ pct: number; name: string } | null>(null);
  const [error, setError] = useState('');
  const [steps, setSteps] = useState<Record<'read' | 'listen' | 'direct', Step>>({ read: { state: 'idle', detail: '' }, listen: { state: 'idle', detail: '' }, direct: { state: 'idle', detail: '' } });
  const [job, setJob] = useState<AnalyzeResult | null>(null);
  const [analysis, setAnalysis] = useState<AeAnalysis | null>(null);
  const [direction, setDirection] = useState<AeDirection | null>(null);
  const [plan, setPlan] = useState<AePlan | null>(null);
  const [aiNote, setAiNote] = useState('');
  const [replanning, setReplanning] = useState(false);
  const [sourceUrl, setSourceUrl] = useState('');
  const [progress, setProgress] = useState<RenderProgress | null>(null);
  const [phase, setPhase] = useState('');
  const [result, setResult] = useState<FinishResult | null>(null);
  const [recent, setRecent] = useState<AeJobSummary[] | null>(null);
  const [resuming, setResuming] = useState('');
  const cancelRef = useRef({ cancelled: false });
  const triedResume = useRef(false);

  const refreshAssets = useCallback(async () => {
    try {
      const list = (await listMedia()).filter((a) => a.contentType.startsWith('video/'));
      setAssets(list);
      return list;
    } catch (e) { setAssets([]); setError(e instanceof Error ? e.message : 'Could not load your videos.'); return []; }
  }, []);
  const refreshRecent = useCallback(async () => {
    try { const r = await AutoEditApi.jobs(); setRecent(r.jobs); return r.jobs; } catch { setRecent([]); return []; }
  }, []);
  useEffect(() => { void refreshAssets(); }, [refreshAssets]);
  useEffect(() => {
    if (!initialAssetId || !assets) return;
    const found = assets.find((a) => a.id === initialAssetId);
    if (found) { selectAsset(found); setStage('pick'); }
    onConsumeInitialAsset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAssetId, assets, onConsumeInitialAsset]);

  const setStep = (k: 'read' | 'listen' | 'direct', state: StepState, detail = '') => setSteps((prev) => ({ ...prev, [k]: { state, detail } }));

  const onFiles = async (files: File[]) => {
    const file = files.find((f) => f.type.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/i.test(f.name));
    if (!file) { setError('Choose a video file (MP4, MOV, WebM or MKV).'); return; }
    setError(''); setUpload({ pct: 0, name: file.name });
    try {
      const asset = await uploadMediaFile(file, (pct) => setUpload({ pct, name: file.name }));
      const list = await refreshAssets();
      const pick = asset || list.find((a) => a.name === file.name) || null;
      if (pick) selectAsset(pick);
      else onNotify('Upload finished. It will appear in your videos in a moment.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed.'); }
    finally { setUpload(null); }
  };

  const [lightTouch, setLightTouch] = useState(false);
  const selectAsset = (a: MediaAsset) => {
    setSelected(a);
    if (a.edited) { setSettings((s) => ({ ...s, ...LIGHT_TOUCH })); setLightTouch(true); }
    else if (lightTouch) { setSettings(DEFAULT_SETTINGS); setLightTouch(false); }
  };

  /** A creator style sets the whole feel (pace, captions, look, sound) plus the rhythm of real-footage cutaways. */
  const styleSettings = (id: AeSettings['style']): Partial<AeSettings> => (id === 'auto' ? { style: 'auto' } : { ...(CREATOR_STYLES.find((x) => x.id === id)?.settings || {}), style: id });

  // ---------------------------------------------------------------- run: read → listen → direct
  const start = async () => {
    if (!selected) return;
    setError(''); setStage('working'); setPlan(null); setDirection(null); setResult(null);
    setSteps({ read: { state: 'run', detail: 'Measuring picture, sound and silences…' }, listen: { state: 'idle', detail: '' }, direct: { state: 'idle', detail: '' } });
    let jobData: AnalyzeResult;
    try {
      jobData = await AutoEditApi.analyze(selected.id);
      setJob(jobData);
      rememberActive(jobData.jobId);
      const p = jobData.probe;
      const rotated = p.rotation % 180 === 90;
      setStep('read', 'done', `${fmtTime(p.duration)} · ${rotated ? p.height : p.width}×${rotated ? p.width : p.height} · ${Math.round(p.fps)} fps${p.hasAudio ? '' : ' · no sound'}`);
      mediaUrl(selected.id).then(setSourceUrl).catch(() => undefined);
    } catch (e) { setStep('read', 'error', e instanceof Error ? e.message : 'Could not read the video.'); setError(e instanceof Error ? e.message : ''); return; }

    let words: AeAnalysis['words'] = [];
    let text = '';
    let lang = language;
    if (jobData.speech && jobData.transcriptionAvailable) {
      setStep('listen', 'run', 'Transcribing every word with timestamps…');
      try {
        const t = await AutoEditApi.transcribe(jobData.jobId, language);
        words = t.words; text = t.text; lang = t.language || language;
        setStep('listen', t.transcribed ? 'done' : 'skip', t.transcribed ? `${t.words.length} words${t.language ? ` · ${t.language}` : ''}` : (t.note || 'No speech found.'));
      } catch (e) { setStep('listen', 'error', e instanceof Error ? e.message : 'Transcription failed.'); setError(e instanceof Error ? e.message : ''); return; }
    } else setStep('listen', 'skip', jobData.speech ? 'Speech-to-text is not available right now.' : 'No speech track in this video.');

    const a: AeAnalysis = { probe: jobData.probe, silences: jobData.silences, loudnessI: jobData.loudnessI, color: jobData.color, words, language: lang, text };
    setAnalysis(a);
    setStep('direct', 'run', words.length ? 'Reading the message and directing the edit…' : 'Planning cuts, picture and sound…');
    try {
      const r = await AutoEditApi.plan({ jobId: jobData.jobId, assetId: selected.id, analysis: a, settings, goal, platform, partSeconds: jobData.partSeconds });
      setPlan(r.plan); setDirection(r.plan.direction); setAiNote(r.aiNote);
      setStep('direct', 'done', r.plan.direction.message || (r.plan.direction.source === 'ai' ? 'Edit directed.' : 'Cleanup plan ready.'));
      window.setTimeout(() => setStage('review'), 450);
    } catch (e) { setStep('direct', 'error', e instanceof Error ? e.message : 'Planning failed.'); setError(e instanceof Error ? e.message : ''); }
  };

  // Settings or wording changes rebuild the plan on the server without another AI call.
  const replanTimer = useRef<number | undefined>(undefined);
  const editVersion = useRef(0);
  const replan = useCallback((nextSettings: AeSettings, nextDirection: AeDirection | null, reread = false) => {
    if (!job || !analysis || !selected) return;
    window.clearTimeout(replanTimer.current);
    const version = ++editVersion.current;
    replanTimer.current = window.setTimeout(async () => {
      setReplanning(true);
      try {
        const r = await AutoEditApi.plan({ jobId: job.jobId, assetId: selected.id, analysis, settings: nextSettings, direction: reread ? null : nextDirection, goal, platform, partSeconds: job.partSeconds });
        // A newer change is on its way: this answer is already out of date.
        if (version !== editVersion.current) return;
        setPlan(r.plan);
        // The server may have found footage for new cutaways; keep it so it is not searched again.
        setDirection(r.plan.direction);
        if (reread) setAiNote(r.aiNote);
      } catch (e) { onNotify(e instanceof Error ? e.message : 'Could not update the plan.'); }
      finally { if (version === editVersion.current) setReplanning(false); }
    }, reread ? 0 : 380);
  }, [job, analysis, selected, goal, platform, onNotify]);

  const updateSettings = (patch: Partial<AeSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    replan(next, direction);
  };
  const updateDirection = (patch: Partial<AeDirection>) => {
    if (!direction) return;
    const next = { ...direction, ...patch };
    setDirection(next);
    replan(settings, next);
  };

  // ---------------------------------------------------------------- render (runs on the server; this page only follows and helps)
  const follow = useCallback(async (jobId: string) => {
    const signal = { cancelled: false };
    cancelRef.current = signal;
    setStage('rendering'); setError(''); setProgress(null); setPhase('Starting the render on OmniPulse servers…');
    try {
      const final = await followRender(jobId, (j, p) => {
        setProgress(p);
        setPhase(j.status === 'joining' ? 'Joining the parts and mastering the sound…' : 'Rendering on OmniPulse servers. You can leave this page: it keeps going.');
      }, signal);
      if (signal.cancelled) return;
      if (final.status === 'done' && final.result) {
        setResult(final.result); setStage('done');
        onNotify('Your edit is ready and saved to your Media Library.');
        void refreshAssets(); void refreshRecent();
      } else if (final.status === 'failed') setError(final.error || 'Rendering failed. Press Render again.');
      else setStage('review');
    } catch (e) {
      if (signal.cancelled || (e instanceof ApiError && e.code === 'CANCELLED')) return;
      setError(e instanceof Error ? e.message : 'Lost track of the render. Refresh the page: it is still running on the server.');
    }
  }, [onNotify, refreshAssets, refreshRecent]);

  const render = async () => {
    if (!plan || !job) return;
    cancelRef.current.cancelled = true;
    setStage('rendering'); setError(''); setProgress(null); setPhase('Starting the render on OmniPulse servers…');
    try {
      const title = (direction?.titleOptions[0] || direction?.hookTitle || selected?.name || 'Auto-Edit').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 90);
      await AutoEditApi.renderStart(plan, title, true);
      rememberActive(job.jobId);
      void follow(job.jobId);
    } catch (e) { setError(e instanceof Error ? e.message : 'The render could not start.'); }
  };

  const cancelRender = async () => {
    cancelRef.current.cancelled = true;
    setStage('review');
    if (job) await AutoEditApi.cancel(job.jobId).catch(() => undefined);
    void refreshRecent();
  };

  /** Reopens a saved edit exactly where it was left: the plan, the AI's direction, a running render or the finished video. */
  const resume = useCallback(async (jobId: string, quiet = false) => {
    setResuming(jobId); setError('');
    try {
      const { job: saved, analysis: a, state } = await AutoEditApi.session(jobId);
      if (saved.status === 'cancelled' || !a?.probe?.duration) { if (!quiet) onNotify('This edit can no longer be reopened. Start it again from the original video.'); rememberActive(null); return; }
      const list = assets || (await refreshAssets());
      const asset = list.find((x) => x.id === saved.assetId) || { id: saved.assetId, name: saved.sourceName, contentType: 'video/mp4', size: 0, createdAt: saved.createdAt };
      const restored: AnalyzeResult = { jobId: saved.id, assetId: saved.assetId, name: saved.sourceName, probe: a.probe, silences: a.silences || [], loudnessI: a.loudnessI ?? null, color: a.color, speech: true, transcriptionAvailable: true, partSeconds: a.partSeconds || 0, edited: !!(asset as MediaAsset).edited };
      const restoredAnalysis: AeAnalysis = { probe: a.probe, silences: a.silences || [], loudnessI: a.loudnessI ?? null, color: a.color, words: a.words || [], language: a.language || '', text: a.text || '' };
      const nextSettings = { ...DEFAULT_SETTINGS, ...(state?.settings || {}) };
      const nextGoal = state?.goal ?? goal, nextPlatform = state?.platform || platform;
      const r = await AutoEditApi.plan({ jobId: saved.id, assetId: saved.assetId, analysis: restoredAnalysis, settings: nextSettings, direction: state?.direction ?? null, goal: nextGoal, platform: nextPlatform, partSeconds: restored.partSeconds || undefined });
      setSelected(asset as MediaAsset); setJob(restored); setAnalysis(restoredAnalysis); setSettings(nextSettings); setGoal(nextGoal); setPlatform(nextPlatform);
      setPlan(r.plan); setDirection(r.plan.direction); setAiNote(state?.aiNote || r.aiNote); setResult(null);
      setSteps({ read: { state: 'done', detail: '' }, listen: { state: 'done', detail: '' }, direct: { state: 'done', detail: '' } });
      mediaUrl(saved.assetId).then(setSourceUrl).catch(() => setSourceUrl(''));
      rememberActive(saved.id);
      if (saved.status === 'rendering' || saved.status === 'joining') void follow(saved.id);
      else if (saved.status === 'done' && saved.result) { setResult(saved.result); setStage('done'); }
      else if (saved.status === 'failed') { setStage('rendering'); setProgress(null); setError(saved.error || 'The last render stopped. Press Render again.'); }
      else setStage('review');
    } catch (e) {
      if (!quiet) onNotify(e instanceof Error ? e.message : 'Could not reopen this edit.');
      if (e instanceof ApiError && e.status === 404) rememberActive(null);
    } finally { setResuming(''); }
  }, [assets, refreshAssets, goal, platform, follow, onNotify]);

  // Coming back to the page: reopen the edit that was open, or a render that is still running.
  useEffect(() => {
    if (triedResume.current || !assets || initialAssetId) return;
    triedResume.current = true;
    void (async () => {
      const jobs = await refreshRecent();
      const active = readActive();
      const running = jobs.find((j) => (j.status === 'rendering' || j.status === 'joining') && Date.now() - new Date(j.updatedAt).getTime() < 15 * 60_000);
      const target = active && jobs.some((j) => j.id === active && Date.now() - new Date(j.updatedAt).getTime() < 6 * 3600_000) ? active : running?.id || '';
      if (target) await resume(target, true);
    })();
  }, [assets, initialAssetId, refreshRecent, resume]);
  useEffect(() => () => { cancelRef.current.cancelled = true; }, []);

  const reset = () => {
    cancelRef.current.cancelled = true;
    rememberActive(null);
    setStage('pick'); setPlan(null); setDirection(null); setJob(null); setAnalysis(null); setResult(null); setProgress(null); setSourceUrl(''); setError('');
    void refreshRecent();
  };

  return (
    <div className="space-y-6">
      {stage === 'pick' && (
        <PickStage
          assets={assets} selected={selected} onSelect={selectAsset} upload={upload} onFiles={onFiles}
          recent={recent} resuming={resuming} onResume={(id) => void resume(id)} lightTouch={lightTouch && !!selected?.edited}
          onFullEdit={() => { setSettings(DEFAULT_SETTINGS); setLightTouch(false); }}
          goal={goal} setGoal={setGoal} platform={platform} setPlatform={setPlatform} language={language} setLanguage={setLanguage}
          onStyle={(id) => setSettings((s) => ({ ...s, ...styleSettings(id) }))} settings={settings} setSettings={setSettings}
          error={error} onStart={start}
        />
      )}
      {stage === 'working' && <WorkingStage name={selected?.name || ''} steps={steps} error={error} onRetry={start} onBack={reset} />}
      {stage === 'review' && plan && direction && analysis && (
        <ReviewStage
          plan={plan} direction={direction} analysis={analysis} settings={settings} sourceUrl={sourceUrl} aiNote={aiNote} replanning={replanning} name={selected?.name || ''}
          edited={!!(job?.edited || selected?.edited)}
          onSettings={updateSettings} onDirection={updateDirection} onReread={() => replan(settings, null, true)} onRender={render} onBack={reset}
          onStyle={(id) => updateSettings(styleSettings(id))}
        />
      )}
      {stage === 'rendering' && plan && (
        <RenderStage plan={plan} progress={progress} phase={phase} error={error} onRetry={render}
          onCancel={() => void cancelRender()} onBack={() => { cancelRef.current.cancelled = true; setError(''); setStage('review'); }}
          onLeave={() => { cancelRef.current.cancelled = true; rememberActive(null); setStage('pick'); setPlan(null); setJob(null); void refreshRecent(); }} />
      )}
      {stage === 'done' && result && plan && direction && analysis && (
        <DoneStage
          result={result} plan={plan} direction={direction} analysis={analysis} accounts={accounts} onRequestConnect={onRequestConnect}
          onOpenInTimeline={() => onOpenInTimeline(result.asset)} onPublish={onPublish} onNotify={onNotify} onAgain={reset} onBackToPlan={() => setStage('review')}
        />
      )}
    </div>
  );
};

// ==================================================================== pick
const PickStage: React.FC<{
  assets: MediaAsset[] | null; selected: MediaAsset | null; onSelect: (a: MediaAsset) => void; upload: { pct: number; name: string } | null; onFiles: (f: File[]) => void;
  goal: string; setGoal: (v: string) => void; platform: string; setPlatform: (v: string) => void; language: string; setLanguage: (v: string) => void;
  onStyle: (id: AeSettings['style']) => void; settings: AeSettings; setSettings: (s: AeSettings) => void; error: string; onStart: () => void;
  recent: AeJobSummary[] | null; resuming: string; onResume: (id: string) => void; lightTouch: boolean; onFullEdit: () => void;
}> = (p) => {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const visible = (p.assets || []).slice(0, showAll ? 60 : 6);
  return (
    <>
      <section className="ui-hero p-6 sm:p-9 ui-rise">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)] lg:items-center">
          <div>
            <span className="ui-chip ui-chip-signal"><Wand2 />Auto-Edit</span>
            <h1 className="mt-4 text-[34px] sm:text-[48px] font-semibold leading-[1.02] text-white">Shoot it. Drop it.<br /><span className="ui-serif ui-grad-text">We'll cut it like a pro.</span></h1>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-slate-300">OmniPulse reads what your video is saying, removes the stutters, fillers and dead air, shows real footage of what you're talking about, then adds the hook, suspense, captions and finishing touches an editor would — and cleans up your voice, colour and skin.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {[{ i: Scissors, t: 'Stutters & dead air cut' }, { i: MessageSquareQuote, t: 'Message understood' }, { i: Clapperboard, t: 'Real footage cutaways' }, { i: Flame, t: 'Hook & suspense' }, { i: Captions, t: 'Animated captions' }, { i: Mic, t: 'Studio voice' }, { i: Sun, t: 'Colour & skin' }].map((x) => (
                <span key={x.t} className="ui-chip"><x.i />{x.t}</span>
              ))}
            </div>
          </div>
          <div
            className="ui-dropzone flex min-h-[230px] flex-col items-center justify-center p-6 text-center" data-drag={drag}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); p.onFiles(Array.from(e.dataTransfer.files ?? ([] as unknown as FileList)) as File[]); }}
          >
            {p.upload ? (
              <div className="w-full max-w-xs" role="status" aria-live="polite">
                <Loader2 className="mx-auto h-8 w-8 animate-spin text-amber-200" />
                <p className="mt-3 truncate text-sm font-medium text-white">Uploading {p.upload.name}</p>
                <div className="mt-3 ui-meter"><span style={{ width: `${p.upload.pct}%` }} /></div>
                <p className="mt-1.5 text-xs text-slate-400 ui-tabular">{p.upload.pct}%</p>
              </div>
            ) : (
              <>
                <span className="grid grid-cols-1 h-14 w-14 place-items-center rounded-2xl border border-amber-200/25 bg-amber-200/10"><CloudUpload className="h-7 w-7 text-amber-200" /></span>
                <p className="mt-4 text-base font-semibold text-white">Drop your raw video</p>
                <p className="mt-1 text-sm text-slate-400">MP4, MOV, WebM or MKV · up to 8 minutes</p>
                <button type="button" onClick={() => input.current?.click()} className="mt-4 ui-btn ui-btn-signal"><CloudUpload />Choose a video</button>
                <input ref={input} type="file" accept={VIDEO_ACCEPT} className="hidden" onChange={(e) => { const f: File[] = e.target.files ? (Array.from(e.target.files) as File[]) : []; e.target.value = ''; p.onFiles(f); }} />
              </>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]">
        <div className="ui-card p-5 sm:p-6 ui-rise ui-rise-2">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div><p className="ui-eyebrow">Step 1</p><h2 className="mt-1.5 text-lg font-semibold text-white">Choose the footage</h2></div>
            {p.assets && p.assets.length > 6 && <button type="button" onClick={() => setShowAll((v) => !v)} className="ui-btn ui-btn-ghost ui-btn-sm">{showAll ? 'Show fewer' : `Show all ${p.assets.length}`}</button>}
          </div>
          {p.assets === null ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-white/[.03]" />)}</div>
          ) : p.assets.length ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {visible.map((a) => {
                const on = p.selected?.id === a.id;
                return (
                  <button key={a.id} type="button" onClick={() => p.onSelect(a)} aria-pressed={on}
                    className={`flex min-w-0 items-center gap-3 rounded-2xl border p-3 text-left transition-colors ${on ? 'border-amber-300/50 bg-amber-300/[.07]' : 'border-white/[.07] bg-white/[.02] hover:border-white/15'}`}>
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${on ? 'bg-amber-300 text-black' : 'bg-white/[.05] text-slate-300'}`}>{on ? <Check className="h-5 w-5" /> : <Film className="h-5 w-5" />}</span>
                    <span className="min-w-0"><span className="block truncate text-[13.5px] font-medium text-white">{a.name}</span><span className="block text-[11.5px] text-slate-500">{a.edited ? <span className="text-violet-300">OmniPulse edit · </span> : null}{prettySize(a.size)} · {new Date(a.createdAt).toLocaleDateString()}</span></span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-slate-400">No videos yet — drop one above to begin.</p>
          )}
        </div>

        <div className="ui-card p-5 sm:p-6 ui-rise ui-rise-3">
          <p className="ui-eyebrow">Step 2</p>
          <h2 className="mt-1.5 text-lg font-semibold text-white">Tell the editor what you want</h2>
          <label className="mt-4 block text-xs font-medium text-slate-400" htmlFor="ae-goal">What is this video for? <span className="text-slate-600">(optional)</span></label>
          <textarea id="ae-goal" value={p.goal} onChange={(e) => p.setGoal(e.target.value)} rows={2} maxLength={300} className="ui-input mt-1.5 resize-none" placeholder="e.g. Get beginners to try my 3-step morning routine and follow for part 2" />
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-400">Where it will be posted
              <select value={p.platform} onChange={(e) => p.setPlatform(e.target.value)} className="ui-input mt-1.5">{PLATFORMS.map((x) => <option key={x}>{x}</option>)}</select>
            </label>
            <label className="block text-xs font-medium text-slate-400">Spoken language
              <select value={p.language} onChange={(e) => p.setLanguage(e.target.value)} className="ui-input mt-1.5">{LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">Creator style <span className="text-slate-600">· how top creators in your niche edit</span></p>
          <div className="mt-1.5"><StylePicker value={p.settings.style} onPick={p.onStyle} /></div>
          <div className="mt-3">
            <p className="text-xs font-medium text-slate-400">Output shape</p>
            <div className="mt-1.5 ui-seg">{(['original', '9:16', '1:1', '16:9'] as const).map((f) => <button key={f} type="button" aria-pressed={p.settings.format === f} onClick={() => p.setSettings({ ...p.settings, format: f })}>{f === 'original' ? 'Keep original' : f}</button>)}</div>
          </div>
          {p.lightTouch && (
            <div role="note" className="mt-4 rounded-2xl border border-amber-300/30 bg-amber-300/[.06] p-3.5 text-[13px] leading-relaxed text-amber-100">
              <p className="flex items-start gap-2 font-semibold"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This video is already an OmniPulse edit</p>
              <p className="mt-1 text-amber-100/80">It has captions and titles burned in. Editing it again would stack a second set on top, so we switched to a light touch: cuts, sound and colour only. For a fresh edit, pick your original upload instead.</p>
              <button type="button" onClick={p.onFullEdit} className="mt-2 text-[12.5px] font-semibold text-amber-200 underline underline-offset-2">Do a full edit anyway</button>
            </div>
          )}
          {p.error && <p role="alert" className="mt-4 flex items-start gap-2 text-sm text-rose-300"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{p.error}</p>}
          <button type="button" disabled={!p.selected || !!p.upload} onClick={p.onStart} className="mt-5 w-full ui-btn ui-btn-signal ui-btn-lg"><Wand2 />{p.selected ? 'Auto-edit this video' : 'Choose a video first'}</button>
          <p className="mt-2 text-center text-[11.5px] text-slate-500">You review every cut and effect before anything is rendered.</p>
        </div>
      </section>

      {p.recent && p.recent.length > 0 && <RecentEdits jobs={p.recent} resuming={p.resuming} onResume={p.onResume} />}
    </>
  );
};

const JOB_LABEL: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Ready to review', cls: 'text-slate-300' },
  rendering: { label: 'Rendering', cls: 'text-amber-200' },
  joining: { label: 'Finishing', cls: 'text-amber-200' },
  done: { label: 'Finished', cls: 'text-emerald-300' },
  failed: { label: 'Stopped', cls: 'text-rose-300' },
};
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString();
};

const RecentEdits: React.FC<{ jobs: AeJobSummary[]; resuming: string; onResume: (id: string) => void }> = ({ jobs, resuming, onResume }) => (
  <section className="ui-card p-5 sm:p-6 ui-rise ui-rise-4" aria-labelledby="ae-recent">
    <div className="flex items-end justify-between gap-3">
      <div><p className="ui-eyebrow">Saved automatically</p><h2 id="ae-recent" className="mt-1.5 flex items-center gap-2 text-lg font-semibold text-white"><History className="h-4 w-4 text-violet-200" />Your edits</h2></div>
      <p className="hidden text-xs text-slate-500 sm:block">Pick up where you left off, on any device.</p>
    </div>
    <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {jobs.slice(0, 8).map((j) => {
        const s = JOB_LABEL[j.status] || JOB_LABEL.draft;
        const live = j.status === 'rendering' || j.status === 'joining';
        return (
          <li key={j.id}>
            <button type="button" onClick={() => onResume(j.id)} disabled={!!resuming} className="flex w-full min-w-0 items-center gap-3 rounded-2xl border border-white/[.07] bg-white/[.02] p-3 text-left transition-colors hover:border-white/15 disabled:opacity-60">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[.05] text-slate-300">
                {resuming === j.id || live ? <Loader2 className={`h-5 w-5 animate-spin ${live ? 'text-amber-200' : ''}`} /> : j.status === 'done' ? <CheckCircle2 className="h-5 w-5 text-emerald-300" /> : j.status === 'failed' ? <AlertCircle className="h-5 w-5 text-rose-300" /> : <Clock3 className="h-5 w-5" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] font-medium text-white">{j.title || j.sourceName}</span>
                <span className="block truncate text-[11.5px] text-slate-500"><span className={s.cls}>{s.label}</span> · {ago(j.updatedAt)}{j.title && j.title !== j.sourceName ? ` · ${j.sourceName}` : ''}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  </section>
);

// ==================================================================== working
const WorkingStage: React.FC<{ name: string; steps: Record<'read' | 'listen' | 'direct', Step>; error: string; onRetry: () => void; onBack: () => void }> = ({ name, steps, error, onRetry, onBack }) => {
  const rows: { k: 'read' | 'listen' | 'direct'; title: string; icon: React.ElementType }[] = [
    { k: 'read', title: 'Reading your footage', icon: Eye },
    { k: 'listen', title: 'Listening to every word', icon: AudioLines },
    { k: 'direct', title: 'Understanding the message', icon: Sparkles },
  ];
  return (
    <section className="mx-auto max-w-2xl ui-rise">
      <div className={`ui-card p-6 sm:p-8 ${error ? '' : 'ui-live-ring'}`}>
        <p className="ui-eyebrow">Auto-Edit in progress</p>
        <h1 className="mt-2 truncate text-2xl font-semibold text-white">{name}</h1>
        <p className="mt-1 text-sm text-slate-400">This usually takes under a minute. If you leave, it is saved under “Your edits”.</p>
        <ol className="mt-7 space-y-5">
          {rows.map((r) => {
            const s = steps[r.k];
            return (
              <li key={r.k} className="flex items-start gap-4">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border ${s.state === 'done' ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : s.state === 'run' ? 'border-amber-300/40 bg-amber-300/10 text-amber-200' : s.state === 'error' ? 'border-rose-400/40 bg-rose-500/10 text-rose-300' : 'border-white/10 bg-white/[.03] text-slate-500'}`}>
                  {s.state === 'done' ? <Check className="h-5 w-5" /> : s.state === 'run' ? <Loader2 className="h-5 w-5 animate-spin" /> : s.state === 'error' ? <AlertCircle className="h-5 w-5" /> : <r.icon className="h-5 w-5" />}
                </span>
                <div className="min-w-0 pt-0.5">
                  <p className={`text-[15px] font-semibold ${s.state === 'idle' ? 'text-slate-500' : 'text-white'}`}>{r.title}</p>
                  {s.detail && <p className={`mt-0.5 text-sm ${s.state === 'error' ? 'text-rose-300' : r.k === 'direct' && s.state === 'done' ? 'ui-serif text-[17px] text-violet-100' : 'text-slate-400'}`}>{r.k === 'direct' && s.state === 'done' && s.detail ? `“${s.detail}”` : s.detail}</p>}
                </div>
              </li>
            );
          })}
        </ol>
        {error && (
          <div className="mt-7 flex flex-wrap gap-2">
            <button type="button" onClick={onRetry} className="ui-btn ui-btn-primary"><RefreshCw />Try again</button>
            <button type="button" onClick={onBack} className="ui-btn ui-btn-secondary"><ArrowLeft />Choose another video</button>
          </div>
        )}
      </div>
    </section>
  );
};

// ==================================================================== review
const KIND_COLORS: Record<string, string> = { filler: 'bg-amber-300', stutter: 'bg-rose-400', retake: 'bg-violet-400', pause: 'bg-slate-500' };
const KIND_LABEL: Record<string, string> = { filler: 'Filler', stutter: 'Stutter', retake: 'Retake', pause: 'Dead air' };

const ReviewStage: React.FC<{
  plan: AePlan; direction: AeDirection; analysis: AeAnalysis; settings: AeSettings; sourceUrl: string; aiNote: string; replanning: boolean; name: string; edited: boolean;
  onSettings: (p: Partial<AeSettings>) => void; onDirection: (p: Partial<AeDirection>) => void; onReread: () => void; onRender: () => void; onBack: () => void;
  onStyle: (id: AeSettings['style']) => void;
}> = ({ plan, direction, analysis, settings, sourceUrl, aiNote, replanning, name, edited, onSettings, onDirection, onReread, onRender, onBack, onStyle }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const outRef = useRef(0);
  const [tab, setTab] = useState<'footage' | 'text' | 'cuts' | 'look'>('footage');
  const seekOut = (t: number) => {
    const v = videoRef.current; if (!v) return;
    setMode('edit'); v.currentTime = outToSource(plan, t) + 0.01; void v.play().catch(() => undefined);
    v.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  };
  const [mode, setMode] = useState<'edit' | 'original' | 'real'>('edit');
  const [sample, setSample] = useState<{ url: string; startSec: number; seconds: number } | null>(null);
  const [sampling, setSampling] = useState(false);
  const [sampleError, setSampleError] = useState('');
  const outDur = plan.frames / FPS;
  const seekSource = (t: number) => { const v = videoRef.current; if (!v) return; setMode('original'); v.currentTime = Math.max(0, t - 0.6); void v.play().catch(() => undefined); };
  // Any change to the plan makes an old sample out of date.
  useEffect(() => { setSample(null); setSampleError(''); setMode((m) => (m === 'real' ? 'edit' : m)); }, [plan]);
  const makeSample = async () => {
    setSampling(true); setSampleError(''); videoRef.current?.pause();
    try {
      const from = mode === 'edit' && outRef.current < outDur - 2 ? Math.max(0, outRef.current - 0.5) : 0;
      const r = await AutoEditApi.preview(plan, from);
      setSample(r); setMode('real');
    } catch (e) { setSampleError(e instanceof Error ? e.message : 'The sample could not be made.'); }
    finally { setSampling(false); }
  };
  const cutCount = plan.stats.fillers + plan.stats.stutters + plan.stats.retakes;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 ui-rise">
        <div className="min-w-0">
          <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" />Start over</button>
          <p className="ui-eyebrow">Your edit plan</p>
          <h1 className="mt-1.5 truncate text-[26px] sm:text-[32px] font-semibold text-white">{name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {replanning && <span className="ui-chip"><Loader2 className="animate-spin" />Updating plan</span>}
          <button type="button" onClick={onRender} disabled={replanning} className="ui-btn ui-btn-signal ui-btn-lg"><Zap />Render final video</button>
        </div>
      </div>
      {edited && (settings.captions !== 'off' || settings.hookTitle || settings.keyPoints || settings.cta) && (
        <p role="note" className="flex items-start gap-2 rounded-2xl border border-amber-300/30 bg-amber-300/[.06] p-3.5 text-[13px] leading-relaxed text-amber-100 ui-rise">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>This video is already an OmniPulse edit, so captions, titles and the call to action would appear twice. Turn them off below, or go back and pick your original upload.</span>
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 ui-rise ui-rise-2">
        <Kpi label="Length" value={`${fmtTime(plan.sourceDuration)} → ${fmtTime(outDur)}`} sub={`${Math.round((plan.stats.secondsRemoved / Math.max(1, plan.sourceDuration)) * 100)}% tighter`} />
        <Kpi label="Fumbles removed" value={String(cutCount)} sub={`${plan.stats.fillers} fillers · ${plan.stats.stutters} stutters${plan.stats.retakes ? ` · ${plan.stats.retakes} retake words` : ''}`} />
        <Kpi label="Dead air cut" value={`${plan.stats.pauses}`} sub={`${plan.stats.secondsRemoved.toFixed(1)} s removed in total`} />
        <Kpi label="Real footage" value={String(plan.visuals.length)} sub={`${plan.visuals.filter((v) => v.media.kind === 'video').length} clips · ${plan.visuals.filter((v) => v.media.kind === 'photo').length} photos · ${plan.captions.length} caption words`} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)]">
        <div className="space-y-4 xl:sticky xl:top-24 xl:self-start ui-rise ui-rise-3">
          <div className="ui-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-white/[.06] px-4 py-3">
              <div className="ui-seg" role="group" aria-label="Preview mode">
                <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Live preview</button>
                <button type="button" aria-pressed={mode === 'original'} onClick={() => setMode('original')}>Original</button>
                {sample && <button type="button" aria-pressed={mode === 'real'} onClick={() => setMode('real')}>Real sample</button>}
              </div>
              <span className="hidden text-[11px] text-slate-500 sm:block">{mode === 'edit' ? 'Quick approximation' : mode === 'real' ? `Rendered · ${fmtTime(sample?.startSec || 0)}–${fmtTime((sample?.startSec || 0) + (sample?.seconds || 0))}` : 'Raw upload'}</span>
            </div>
            {mode === 'real' && sample ? (
              <div className="mx-auto bg-black" style={{ width: `min(100%, calc(68vh * ${plan.width} / ${plan.height}))`, aspectRatio: `${plan.width} / ${plan.height}` }}>
                <video key={sample.url} src={sample.url} controls playsInline autoPlay className="h-full w-full object-contain" />
              </div>
            ) : (
              <EditPreview videoRef={videoRef} src={sourceUrl} plan={plan} mode={mode === 'real' ? 'edit' : mode} outRef={outRef} />
            )}
            <div className="flex flex-col gap-2 border-t border-white/[.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[12px] leading-snug text-slate-400">{sampleError ? <span className="text-rose-300">{sampleError}</span> : 'The live preview is a quick sketch. Render a short sample to see the exact result: cuts, colour, captions and sound.'}</p>
              <button type="button" onClick={makeSample} disabled={sampling || replanning} className="ui-btn ui-btn-secondary ui-btn-sm shrink-0">{sampling ? <Loader2 className="animate-spin" /> : <Film />}{sampling ? 'Rendering sample…' : sample ? 'Render a new sample' : 'Render an 8-second sample'}</button>
            </div>
          </div>
          <div className="ui-card p-4">
            <div className="flex items-center justify-between text-[11.5px] text-slate-400"><span className="font-medium text-slate-300">Original · {fmtTime(plan.sourceDuration)}</span><span className="flex items-center gap-3">{Object.keys(KIND_LABEL).map((k) => <span key={k} className="flex items-center gap-1"><i className={`h-2 w-2 rounded-full ${KIND_COLORS[k]}`} />{KIND_LABEL[k]}</span>)}</span></div>
            <SourceStrip plan={plan} onSeek={seekSource} />
            <div className="mt-4 flex items-center justify-between text-[11.5px] text-slate-400"><span className="font-medium text-slate-300">Your edit · {fmtTime(outDur)}</span><span className="flex items-center gap-3"><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-sky-400" />Footage</span><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-amber-300" />Text</span><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-orange-500" />Suspense</span><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-white" />Zoom</span></span></div>
            <OutputStrip plan={plan} onSeek={seekOut} />
          </div>
          {plan.removed.length > 0 && (
            <details className="ui-card group p-4">
              <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold text-white">Everything being cut ({plan.removed.length})<ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" /></summary>
              <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto pr-1">
                {plan.removed.map((r, i) => (
                  <li key={i}><button type="button" onClick={() => seekSource(r.s)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-[12.5px] hover:bg-white/[.04]">
                    <span className="w-10 shrink-0 font-mono text-[11px] text-slate-500">{fmtTime(r.s)}</span>
                    <i className={`h-2 w-2 shrink-0 rounded-full ${KIND_COLORS[r.kind]}`} />
                    <span className="w-16 shrink-0 text-slate-400">{KIND_LABEL[r.kind]}</span>
                    <span className="min-w-0 truncate text-slate-200">{r.text ? `“${r.text}”` : `${(r.e - r.s).toFixed(1)} s of silence`}</span>
                    <Play className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-500" />
                  </button></li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <div className="space-y-4 ui-rise ui-rise-4">
          <DirectorNotes direction={direction} aiNote={aiNote} onReread={onReread} hasWords={analysis.words.length > 0} />

          <div className="ui-card p-4">
            <p className="text-xs font-medium text-slate-400">Creator style</p>
            <div className="mt-2"><StylePicker compact value={settings.style} detected={direction.niche} onPick={onStyle} /></div>
          </div>

          <div className="sticky top-[60px] z-20 -mx-1 rounded-2xl bg-[#07080d]/85 px-1 py-1 backdrop-blur xl:top-20">
            <div className="ui-seg w-full" role="tablist" aria-label="Edit sections">
              {([['footage', `Footage${plan.visuals.length ? ` · ${plan.visuals.length}` : ''}`], ['text', 'Text'], ['cuts', 'Cuts'], ['look', 'Look & sound']] as const).map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>
          </div>

          {tab === 'footage' && (
            <VisualsPanel plan={plan} direction={direction} analysis={analysis} settings={settings} replanning={replanning} onSettings={onSettings} onDirection={onDirection} outRef={outRef} onSeekOut={seekOut} />
          )}
          {tab === 'text' && (
            <>
          <RecipeSection icon={Flame} title="Story, hook & suspense" defaultOpen>
            <Toggle label="Hook title" hint="First three seconds" checked={settings.hookTitle} onChange={(v) => onSettings({ hookTitle: v })} />
            {settings.hookTitle && <TextEdit value={direction.hookTitle} max={60} placeholder="Your on-screen hook" onCommit={(v) => onDirection({ hookTitle: v })} />}
            <Toggle label="Suspense build before the payoff" hint={direction.suspense ? 'Letterbox, push-in, riser, then a hit on the reveal' : 'No payoff moment found in this video'} checked={settings.suspense && !!direction.suspense} disabled={!direction.suspense} onChange={(v) => onSettings({ suspense: v })} />
            {settings.suspense && direction.suspense && <TextEdit value={direction.suspense.teaser} max={24} placeholder="WAIT FOR IT" onCommit={(v) => onDirection({ suspense: direction.suspense ? { ...direction.suspense, teaser: v } : null })} />}
            <Toggle label="Key-point titles" hint={direction.keyPoints.length ? `${direction.keyPoints.length} point${direction.keyPoints.length === 1 ? '' : 's'} · shown on the footage when it lands there` : 'None found'} checked={settings.keyPoints && direction.keyPoints.length > 0} disabled={!direction.keyPoints.length} onChange={(v) => onSettings({ keyPoints: v })} />
            {settings.keyPoints && direction.keyPoints.map((k, i) => (
              <div key={`${k.word}-${i}`} className="flex items-center gap-2">
                <TextEdit value={k.label} max={48} placeholder="Callout" onCommit={(v) => onDirection({ keyPoints: direction.keyPoints.map((x, j) => (j === i ? { ...x, label: v } : x)) })} />
                <button type="button" aria-label="Remove callout" onClick={() => onDirection({ keyPoints: direction.keyPoints.filter((_, j) => j !== i) })} className="ui-icon-btn !h-9 !w-9 shrink-0"><X className="h-4 w-4" /></button>
              </div>
            ))}
            <Toggle label="Zoom on key words" hint="Quick push-ins on punchlines and numbers" checked={settings.emphasisZoom} onChange={(v) => onSettings({ emphasisZoom: v })} />
            <Toggle label="Closing call to action" hint="Last seconds" checked={settings.cta} onChange={(v) => onSettings({ cta: v })} />
            {settings.cta && <TextEdit value={direction.cta} max={40} placeholder="Follow for part 2" onCommit={(v) => onDirection({ cta: v })} />}
          </RecipeSection>
          <RecipeSection icon={Type} title="Captions" defaultOpen>
            <Row label="Style"><Seg value={settings.captions} options={[['pop', 'Word pop'], ['clean', 'Clean'], ['off', 'Off']]} onChange={(v) => onSettings({ captions: v as AeSettings['captions'] })} /></Row>
            <Row label="Highlight colour">
              <div className="flex flex-wrap gap-2">{ACCENTS.map((c) => <button key={c} type="button" aria-label={`Accent ${c}`} aria-pressed={settings.accent === c} onClick={() => onSettings({ accent: c })} className={`h-7 w-7 rounded-full border-2 ${settings.accent === c ? 'border-white scale-110' : 'border-transparent'}`} style={{ background: c }} />)}</div>
            </Row>
            <Toggle label="Progress bar" hint="Keeps viewers to the end" checked={settings.progressBar} onChange={(v) => onSettings({ progressBar: v })} />
          </RecipeSection>

          <RecipeSection icon={Type} title="Fix misheard words" defaultOpen={direction.corrections.length > 0}>
            <p className="text-[12px] leading-snug text-slate-400">Speech-to-text can mishear names (for example “Mercy” for “Messi”). Fixes apply to every caption.</p>
            {direction.corrections.map((c, i) => (
              <div key={`${c.from}-${i}`} className="flex items-center gap-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate rounded-lg bg-white/[.04] px-2.5 py-2 text-slate-300 line-through decoration-rose-400/70">{c.from}</span>
                <span className="text-slate-500">→</span>
                <span className="min-w-0 flex-1 truncate rounded-lg bg-emerald-400/10 px-2.5 py-2 font-semibold text-emerald-200">{c.to}</span>
                <button type="button" aria-label={`Undo fix for ${c.from}`} onClick={() => onDirection({ corrections: direction.corrections.filter((_, j) => j !== i) })} className="ui-icon-btn !h-9 !w-9 shrink-0"><X className="h-4 w-4" /></button>
              </div>
            ))}
            <WordFix onAdd={(from, to) => onDirection({ corrections: [...direction.corrections.filter((c) => c.from.toLowerCase() !== from.toLowerCase()), { from, to }] })} />
          </RecipeSection>
            </>
          )}
          {tab === 'cuts' && (
            <>
          <RecipeSection icon={Scissors} title="Cuts & pacing" defaultOpen>
            <Row label="Pace" hint="How much breathing room stays between sentences">
              <Seg value={settings.pace} options={[['natural', 'Natural'], ['tight', 'Tight'], ['snappy', 'Snappy']]} onChange={(v) => onSettings({ pace: v as AeSettings['pace'] })} />
            </Row>
            <Toggle label="Remove filler words" hint="um, uh, erm, hmm" checked={settings.removeFillers} onChange={(v) => onSettings({ removeFillers: v })} />
            <Toggle label="Remove stutters & repeats" hint="“I I want”, broken-off words, repeated phrases" checked={settings.removeStutters} onChange={(v) => onSettings({ removeStutters: v })} />
            <Toggle label="Remove flubbed retakes" hint={direction.retakes.length ? `${direction.retakes.length} found by the AI` : 'None found'} checked={settings.removeRetakes && direction.retakes.length > 0} onChange={(v) => onSettings({ removeRetakes: v })} disabled={!direction.retakes.length} />
            <Toggle label="Also cut “you know”, “I mean”" hint="Only when spoken as filler" checked={settings.aggressiveFillers} onChange={(v) => onSettings({ aggressiveFillers: v })} />
            <Toggle label="Punch-in on jump cuts" hint="Alternate framing hides every cut" checked={settings.punchIns} onChange={(v) => onSettings({ punchIns: v })} />
          </RecipeSection>
            </>
          )}
          {tab === 'look' && (
            <>
          <RecipeSection icon={Palette} title="Picture & sound" defaultOpen>
            <Row label="Colour" hint="Auto exposure, white balance and contrast, plus a look">
              <Seg value={settings.look} options={[['natural', 'Natural'], ['vibrant', 'Vibrant'], ['cinematic', 'Cinematic'], ['moody', 'Moody'], ['warm', 'Warm'], ['none', 'Untouched']]} onChange={(v) => onSettings({ look: v as AeSettings['look'] })} />
            </Row>
            <Row label="Skin" hint="Smooths skin, keeps eyes and edges sharp">
              <Seg value={settings.skin} options={[['off', 'Off'], ['natural', 'Natural'], ['glow', 'Glow']]} onChange={(v) => onSettings({ skin: v as AeSettings['skin'] })} />
            </Row>
            <Row label="Voice" hint="Denoise, EQ, de-ess, compression and loudness">
              <Seg value={settings.voice} options={[['studio', 'Studio'], ['clean', 'Clean'], ['off', 'Original']]} onChange={(v) => onSettings({ voice: v as AeSettings['voice'] })} />
            </Row>
            <Toggle label="Sound design" hint="Whoosh, pops, riser and impact" checked={settings.soundFx} onChange={(v) => onSettings({ soundFx: v })} />
            <Row label="Output shape">
              <Seg value={settings.format} options={[['original', 'Original'], ['9:16', '9:16'], ['1:1', '1:1'], ['16:9', '16:9']]} onChange={(v) => onSettings({ format: v as AeSettings['format'] })} />
            </Row>
          </RecipeSection>
            </>
          )}

          <button type="button" onClick={onRender} disabled={replanning} className="w-full ui-btn ui-btn-signal ui-btn-lg"><Zap />Render final video · {fmtTime(outDur)}</button>
        </div>
      </div>
    </div>
  );
};

const Kpi: React.FC<{ label: string; value: string; sub: string }> = ({ label, value, sub }) => (
  <div className="ui-card p-4"><p className="text-[11.5px] font-medium text-slate-400">{label}</p><p className="mt-2 text-[22px] font-semibold tracking-tight text-white ui-tabular">{value}</p><p className="mt-1 truncate text-[11.5px] text-slate-500">{sub}</p></div>
);

const DirectorNotes: React.FC<{ direction: AeDirection; aiNote: string; onReread: () => void; hasWords: boolean }> = ({ direction, aiNote, onReread, hasWords }) => {
  const scores = [['Hook', direction.critique.hook], ['Clarity', direction.critique.clarity], ['Pacing', direction.critique.pacing]] as const;
  return (
    <div className="ui-card overflow-hidden">
      <div className="border-b border-white/[.06] bg-gradient-to-br from-violet-500/[.12] to-transparent p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="ui-eyebrow">The message</p>
          {hasWords && <button type="button" onClick={onReread} className="ui-btn ui-btn-ghost ui-btn-sm"><RefreshCw />Re-read the video</button>}
        </div>
        {direction.message ? <p className="mt-2 ui-serif text-[22px] leading-snug text-white">“{direction.message}”</p> : <p className="mt-2 text-sm text-slate-400">{aiNote || 'Cleanup and enhancement plan ready.'}</p>}
        {direction.summary && <p className="mt-2 text-sm leading-relaxed text-slate-300">{direction.summary}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {direction.tone && <span className="ui-chip ui-chip-violet">{direction.tone}</span>}
          {direction.audience && <span className="ui-chip">For {direction.audience}</span>}
        </div>
        {aiNote && direction.message && <p className="mt-3 text-xs text-amber-200/80">{aiNote}</p>}
      </div>
      {direction.source === 'ai' && (direction.critique.hook > 0 || direction.critique.notes.length > 0) && (
        <div className="p-5">
          <p className="text-xs font-medium text-slate-400">Editor's notes on your take</p>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {scores.map(([l, v]) => (
              <div key={l}><div className="flex items-baseline justify-between"><span className="text-[12px] text-slate-300">{l}</span><span className="text-[13px] font-semibold text-white ui-tabular">{v}/10</span></div><div className="mt-1.5 ui-meter"><span style={{ width: `${v * 10}%` }} /></div></div>
            ))}
          </div>
          {direction.critique.notes.length > 0 && <ul className="mt-4 space-y-1.5">{direction.critique.notes.map((n) => <li key={n} className="flex gap-2 text-[13px] leading-relaxed text-slate-300"><Sparkles className="mt-1 h-3.5 w-3.5 shrink-0 text-violet-300" />{n}</li>)}</ul>}
          {direction.broll.length > 0 && (
            <div className="mt-4 ui-well p-3">
              <p className="text-[11.5px] font-medium text-slate-400">B-roll worth adding later</p>
              <ul className="mt-1.5 space-y-1">{direction.broll.map((b) => <li key={b.word} className="text-[12.5px] text-slate-300">• {b.idea}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const RecipeSection: React.FC<{ icon: React.ElementType; title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({ icon: Icon, title, defaultOpen, children }) => (
  <details className="ui-card group" open={defaultOpen}>
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4">
      <span className="flex items-center gap-3 text-[15px] font-semibold text-white"><span className="grid grid-cols-1 h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[.04]"><Icon className="h-4 w-4 text-violet-200" /></span>{title}</span>
      <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
    </summary>
    <div className="space-y-3.5 border-t border-white/[.06] px-5 py-4">{children}</div>
  </details>
);

const Row: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0"><p className="text-[13.5px] font-medium text-slate-100">{label}</p>{hint && <p className="text-[11.5px] text-slate-500">{hint}</p>}</div>
    <div className="shrink-0">{children}</div>
  </div>
);

const Seg: React.FC<{ value: string; options: [string, string][]; onChange: (v: string) => void }> = ({ value, options, onChange }) => (
  <div className="ui-seg">{options.map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>
);

const Toggle: React.FC<{ label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }> = ({ label, hint, checked, onChange, disabled }) => (
  <div className={`flex items-center justify-between gap-4 ${disabled ? 'opacity-45' : ''}`}>
    <div className="min-w-0"><p className="text-[13.5px] font-medium text-slate-100">{label}</p>{hint && <p className="text-[11.5px] text-slate-500">{hint}</p>}</div>
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className="ui-switch" />
  </div>
);

/** Text that is committed on blur/Enter so every keystroke does not rebuild the plan. */
const TextEdit: React.FC<{ value: string; max: number; placeholder: string; onCommit: (v: string) => void }> = ({ value, max, placeholder, onCommit }) => {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input value={v} maxLength={max} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v.trim() !== value) onCommit(v.trim()); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className="ui-input !min-h-[38px] !py-2 text-[13.5px]" />;
};

const WordFix: React.FC<{ onAdd: (from: string, to: string) => void }> = ({ onAdd }) => {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const ok = /^\S{1,30}$/.test(from.trim()) && /^\S{1,30}$/.test(to.trim()) && from.trim().toLowerCase() !== to.trim().toLowerCase();
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) { onAdd(from.trim(), to.trim()); setFrom(''); setTo(''); } }}>
      <input value={from} onChange={(e) => setFrom(e.target.value)} maxLength={30} placeholder="Heard" aria-label="Misheard word" className="ui-input !h-9 min-w-0 flex-1 !text-[13px]" />
      <span className="text-slate-500">→</span>
      <input value={to} onChange={(e) => setTo(e.target.value)} maxLength={30} placeholder="Should be" aria-label="Correct word" className="ui-input !h-9 min-w-0 flex-1 !text-[13px]" />
      <button type="submit" disabled={!ok} className="ui-btn ui-btn-secondary ui-btn-sm shrink-0">Fix</button>
    </form>
  );
};

const SourceStrip: React.FC<{ plan: AePlan; onSeek: (t: number) => void }> = ({ plan, onSeek }) => {
  const D = Math.max(0.1, plan.sourceDuration);
  const pct = (t: number) => `${(Math.max(0, Math.min(D, t)) / D) * 100}%`;
  return (
    <div className="ui-cutstrip mt-2 cursor-pointer" onClick={(e) => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); onSeek(((e.clientX - r.left) / r.width) * D); }} role="img" aria-label="Original timeline with the parts being cut">
      {plan.removed.map((r, i) => <div key={i} className="cut" style={{ left: pct(r.s), width: `max(2px, ${pct(r.e - r.s)})`, background: r.kind === 'pause' ? undefined : undefined }} />)}
      {segmentTable(plan).map((s, i) => <div key={i} className="keep" style={{ left: pct(s.s), width: pct(s.e - s.s) }} />)}
      {plan.removed.filter((r) => r.kind !== 'pause').map((r, i) => <i key={`m${i}`} className={`mark ${KIND_COLORS[r.kind]}`} style={{ left: pct(r.s) }} />)}
    </div>
  );
};

const OutputStrip: React.FC<{ plan: AePlan; onSeek?: (t: number) => void }> = ({ plan, onSeek }) => {
  const D = Math.max(0.1, plan.frames / FPS);
  const pct = (t: number) => `${(Math.max(0, Math.min(D, t)) / D) * 100}%`;
  return (
    <div className={`ui-cutstrip mt-2 ${onSeek ? 'cursor-pointer' : ''}`} role="img" aria-label="Edited timeline with footage, text, suspense and zoom moments"
      onClick={onSeek ? (e) => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); onSeek(((e.clientX - r.left) / r.width) * D); } : undefined}>
      {segmentTable(plan).map((s, i) => <div key={i} className="keep" style={{ left: pct(s.out), width: pct(s.e - s.s), opacity: s.zoom > 1 ? 1 : 0.7 }} />)}
      {plan.visuals.map((v, i) => <div key={`v${i}`} className="absolute inset-y-[22%] rounded-sm bg-sky-400/80" style={{ left: pct(v.s), width: `max(4px, ${pct(v.e - v.s)})` }} title={v.label || v.media.credit} />)}
      {plan.fx.filter((f) => f.kind === 'suspense').map((f, i) => <div key={`s${i}`} className="absolute inset-y-0 bg-orange-500/55" style={{ left: pct(f.s), width: pct(f.e - f.s) }} />)}
      {plan.overlays.map((o, i) => <div key={`o${i}`} className="absolute top-0 h-2 rounded-b bg-amber-300" style={{ left: pct(o.s), width: `max(4px, ${pct(o.e - o.s)})` }} title={o.text} />)}
      {plan.fx.filter((f) => f.kind === 'emphasis').map((f, i) => <i key={`e${i}`} className="mark bg-white/90" style={{ left: pct(f.s) }} />)}
    </div>
  );
};

// ==================================================================== live preview
const LOOK_FILTER = (plan: AePlan) => {
  const g = plan.grade;
  if (g.look === 'none') return 'none';
  const warmth = g.r - g.b;
  return `brightness(${(1 + g.brightness + (g.gamma - 1) * 0.35).toFixed(3)}) contrast(${g.contrast.toFixed(3)}) saturate(${g.saturation.toFixed(3)})${warmth > 0.02 ? ` sepia(${Math.min(0.25, warmth * 3).toFixed(2)})` : ''}`;
};

const EditPreview: React.FC<{ videoRef: React.MutableRefObject<HTMLVideoElement | null>; src: string; plan: AePlan; mode: 'edit' | 'original'; outRef?: React.MutableRefObject<number> }> = ({ videoRef, src, plan, mode, outRef }) => {
  const table = useMemo(() => segmentTable(plan), [plan]);
  // Some phones cannot decode the original file (often HEVC/HDR from iPhones or 10-bit Android video): only the text would show.
  const [unplayable, setUnplayable] = useState(false);
  useEffect(() => setUnplayable(false), [src]);
  const checkPicture = (v: HTMLVideoElement) => { if (v.readyState >= 2 && v.videoWidth === 0) setUnplayable(true); };
  const vertical = plan.height > plan.width * 1.1;
  const lines = useMemo(() => captionLines(plan.captions, vertical), [plan.captions, vertical]);
  const [out, setOut] = useState(0);
  const [playing, setPlaying] = useState(false);
  const lastSet = useRef(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && mode === 'edit') {
        const t = v.currentTime;
        let idx = table.findIndex((s) => t >= s.s - 0.02 && t < s.e);
        if (idx < 0 && !v.paused && !v.seeking) {
          const next = table.find((s) => s.s > t);
          if (next) v.currentTime = next.s + 0.01; else { v.pause(); v.currentTime = table[0]?.s || 0; }
        }
        if (idx < 0) idx = Math.max(0, table.findIndex((s) => s.s > t) - 1);
        const seg = table[idx];
        if (seg) {
          const o = seg.out + Math.max(0, t - seg.s);
          const bump = plan.fx.some((f) => f.kind === 'emphasis' && o >= f.s && o <= f.e) ? 1.07 : 1;
          const sus = plan.fx.find((f) => f.kind === 'suspense' && o >= f.s && o <= f.e);
          const push = sus ? 1 + 0.1 * Math.pow((o - sus.s) / Math.max(0.5, sus.e - sus.s), 1.6) : 1;
          v.style.transform = `${speakerShift(plan, o)}scale(${(seg.zoom * bump * push).toFixed(3)})`;
          if (outRef) outRef.current = o;
          if (performance.now() - lastSet.current > 70) { lastSet.current = performance.now(); setOut(o); setPlaying(!v.paused); }
        }
      } else if (v) v.style.transform = 'none';
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, table, plan, videoRef, outRef]);

  const line = mode === 'edit' && plan.settings.captions !== 'off' ? lines.find((l, i) => out >= l[0].s && out < (lines[i + 1] ? Math.min(lines[i + 1][0].s, l[l.length - 1].e + 0.35) : l[l.length - 1].e + 0.3)) : undefined;
  const overlays = mode === 'edit' ? plan.overlays.filter((o) => out >= o.s && out < o.e) : [];
  const suspense = mode === 'edit' && plan.fx.some((f) => f.kind === 'suspense' && out >= f.s && out < f.e);
  // Matched to the render (measured): CSS em ≈ 0.63 × the subtitle font size.
  const capScale = vertical ? 6.5 : (Math.min(plan.width, plan.height) / plan.width) * 4.5;
  const accent = plan.settings.accent;

  return (
    // The width is set from the height limit so phones never crop the picture (aspect-ratio + max-height alone does not shrink the width).
    <div className="relative mx-auto bg-black" style={{ width: `min(100%, calc(68vh * ${plan.width} / ${plan.height}))`, aspectRatio: `${plan.width} / ${plan.height}`, containerType: 'inline-size' } as React.CSSProperties}>
      <div className="absolute inset-0 overflow-hidden">
        {src ? (
          <video ref={videoRef} src={src} controls playsInline preload="metadata" className="h-full w-full transition-transform duration-150 ease-out"
            onError={() => setUnplayable(true)} onLoadedData={(e) => checkPicture(e.currentTarget)} onPlaying={(e) => checkPicture(e.currentTarget)}
            style={{ objectFit: mode === 'edit' ? 'cover' : 'contain', objectPosition: '50% 42%', filter: mode === 'edit' ? LOOK_FILTER(plan) : 'none' }} />
        ) : <div className="grid grid-cols-1 h-full place-items-center text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" /></div>}
        {unplayable && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-black/85 p-5 text-center">
            <div className="max-w-xs"><AlertTriangle className="mx-auto h-6 w-6 text-amber-200" />
              <p className="mt-2 text-sm font-semibold text-white">This browser can't show your original video's picture</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-slate-300">Common with HEVC or HDR clips on phones. The final render is unaffected: tap “Render an 8-second sample” below to see the real result.</p>
            </div>
          </div>
        )}
      </div>
      {mode === 'edit' && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          <VisualLayer plan={plan} out={out} playing={playing} capScale={capScale} />
          {suspense && <><div className="absolute inset-0 bg-black/35" /><div className="absolute inset-x-0 top-0 h-[7.5%] bg-black" /><div className="absolute inset-x-0 bottom-0 h-[7.5%] bg-black" /></>}
          {overlays.map((o, i) => o.kind === 'hook' ? (
            <div key={i} className="absolute inset-x-0 top-[12%] flex justify-center px-[6%]"><span className="px-[3cqw] py-[1.2cqw] text-center font-black uppercase leading-[1.05] tracking-tight text-[#111]" style={{ background: accent, fontSize: `${capScale * 1.42}cqw` }}>{o.text}</span></div>
          ) : o.kind === 'point' ? (
            <div key={i} className="absolute left-[6%] top-[9%]"><span className="px-[2.2cqw] py-[1cqw] font-extrabold text-[#111]" style={{ background: accent, fontSize: `${capScale * 0.86}cqw` }}>{o.text}</span></div>
          ) : o.kind === 'teaser' ? (
            <div key={i} className="absolute inset-0 grid grid-cols-1 place-items-center"><span className="font-black uppercase text-white" style={{ fontSize: `${capScale * 1.42}cqw`, textShadow: '0 0.4cqw 1.6cqw rgba(0,0,0,.8)', WebkitTextStroke: '0.25cqw #000' }}>{o.text}</span></div>
          ) : (
            <div key={i} className="absolute inset-x-0 bottom-[14%] flex justify-center"><span className="px-[2.6cqw] py-[1.2cqw] font-extrabold text-[#111]" style={{ background: accent, fontSize: `${capScale * 0.83}cqw` }}>{o.text}</span></div>
          ))}
          {line && (
            <div className="absolute inset-x-[4%] flex flex-wrap justify-center gap-x-[2.6cqw] text-center" style={speakerLowered(plan, out) ? { top: '50%', transform: 'translateY(-50%)' } : { bottom: vertical ? '27%' : '9%' }}>
              {line.map((w, k) => {
                const active = out >= w.s && (k === line.length - 1 || out < line[k + 1].s);
                const pop = plan.settings.captions === 'pop';
                return <span key={k} className={pop ? 'font-black uppercase' : 'font-extrabold'} style={{ fontSize: `${capScale * (pop ? 1 : 0.84)}cqw`, color: pop && active ? accent : pop && w.hl ? '#7CFFB2' : '#fff', WebkitTextStroke: pop ? '0.32cqw #000' : '0.18cqw #000', paintOrder: 'stroke fill', textShadow: '0 0.4cqw 0.8cqw rgba(0,0,0,.55)', transform: pop && active ? 'scale(1.05)' : 'none', display: 'inline-block' }}>{w.t}</span>;
              })}
            </div>
          )}
          {plan.settings.progressBar && <div className="absolute inset-x-0 bottom-0 h-[0.7%] bg-white/25"><div className="h-full" style={{ width: `${(out / Math.max(0.1, plan.frames / FPS)) * 100}%`, background: accent }} /></div>}
        </div>
      )}
    </div>
  );
};

// ==================================================================== rendering
const RenderStage: React.FC<{ plan: AePlan; progress: RenderProgress | null; phase: string; error: string; onRetry: () => void; onCancel: () => void; onBack: () => void; onLeave: () => void }> = ({ plan, progress, phase, error, onRetry, onCancel, onBack, onLeave }) => {
  const pct = progress && progress.frames ? Math.min(100, Math.round((progress.framesDone / progress.frames) * 100)) : 0;
  return (
    <section className="mx-auto max-w-2xl ui-rise">
      <div className={`ui-card p-6 sm:p-8 ${error ? '' : 'ui-live-ring'}`}>
        <p className="ui-eyebrow">Rendering · {plan.width}×{plan.height} · 30 fps</p>
        <h1 className="mt-2 text-2xl font-semibold text-white">{error ? 'The render stopped' : pct >= 100 ? 'Final touches…' : 'Cutting your video'}</h1>
        <p className="mt-1 text-sm text-slate-400">{error ? error : phase}</p>
        <div className="mt-6 ui-meter ui-progress-stripes !h-3"><span style={{ width: `${Math.max(3, pct)}%` }} /></div>
        <div className="mt-2 flex justify-between text-xs text-slate-400 ui-tabular">
          <span>{progress && progress.parts ? `${progress.partsDone} of ${progress.parts} parts` : 'Starting…'}</span>
          <span>{pct}%{progress?.etaSec && pct < 100 ? ` · about ${progress.etaSec < 60 ? `${progress.etaSec}s` : `${Math.ceil(progress.etaSec / 60)} min`} left` : ''}</span>
        </div>
        <ul className="mt-6 grid grid-cols-1 gap-2 text-[13px] text-slate-300 sm:grid-cols-2">
          {['Cutting stutters and dead air', 'Grading colour and skin', 'Mastering your voice', 'Burning in captions and titles'].map((t) => <li key={t} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-violet-300" />{t}</li>)}
        </ul>
        {!error && (
          <p className="mt-6 flex items-start gap-2 rounded-2xl border border-emerald-400/20 bg-emerald-400/[.05] p-3.5 text-[13px] leading-relaxed text-emerald-100">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            <span>Safe to leave. The render runs on our servers; when you come back it reopens here, and the finished video is saved to your Media Library. Keeping this page open makes it faster.</span>
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          {error ? (
            <>
              <button type="button" onClick={onRetry} className="ui-btn ui-btn-primary"><RefreshCw />Render again</button>
              <button type="button" onClick={onBack} className="ui-btn ui-btn-secondary"><ArrowLeft />Back to the plan</button>
            </>
          ) : (
            <>
              <button type="button" onClick={onLeave} className="ui-btn ui-btn-secondary"><Wand2 />Edit another video meanwhile</button>
              <button type="button" onClick={onCancel} className="ui-btn ui-btn-ghost"><X />Cancel render</button>
            </>
          )}
        </div>
      </div>
    </section>
  );
};

// ==================================================================== done
const DoneStage: React.FC<{
  result: FinishResult; plan: AePlan; direction: AeDirection; analysis: AeAnalysis; accounts: SocialAccount[]; onRequestConnect: () => void;
  onOpenInTimeline: () => void; onPublish: Props['onPublish']; onNotify: (m: string) => void; onAgain: () => void; onBackToPlan: () => void;
}> = ({ result, plan, direction, analysis, accounts, onRequestConnect, onOpenInTimeline, onPublish, onNotify, onAgain, onBackToPlan }) => {
  const pub = direction.publish;
  const connected = accounts.filter((a) => a.connected);
  const [platforms, setPlatforms] = useState<PlatformId[]>(connected.map((a) => a.id));
  const [caption, setCaption] = useState([pub.caption, pub.hashtags.map((h) => `#${h}`).join(' '), creditsFor(plan).required.length ? `Photo credits: ${creditsFor(plan).required.map((m) => `${m.credit} (${m.license})`).join(', ')}` : ''].filter(Boolean).join('\n\n'));
  const [posting, setPosting] = useState(false);
  const [writing, setWriting] = useState<'' | 'blog' | 'thread' | 'newsletter'>('');
  const [draft, setDraft] = useState<{ kind: string; title: string; markdown: string; metaDescription: string } | null>(null);
  const copy = (text: string, label: string) => { void navigator.clipboard?.writeText(text).then(() => onNotify(`${label} copied.`)).catch(() => onNotify('Copy failed — select the text instead.')); };
  const ratio: GeneratedVideo['aspectRatio'] = plan.height > plan.width * 1.1 ? '9:16' : plan.width > plan.height * 1.1 ? '16:9' : '1:1';
  const credits = useMemo(() => creditsFor(plan), [plan]);

  const post = async () => {
    if (!platforms.length) return;
    setPosting(true);
    try {
      const video: GeneratedVideo = {
        id: `autoedit-${result.asset.id}`, title: direction.titleOptions[0] || direction.hookTitle || result.asset.name, userPrompt: 'Auto-Edit of creator footage', videoType: 'real_video',
        aspectRatio: ratio, targetPlatforms: platforms, nicheId: 'auto-edit', estimatedDuration: Math.round(result.duration), scenes: [], voiceoverStyle: 'Original voice, studio-enhanced',
        backgroundMusicTrack: '', thumbnailUrl: '', videoUrl: result.downloadUrl, createdAt: new Date().toISOString(), status: 'ready', hashtags: pub.hashtags.map((h) => `#${h}`),
      };
      await onPublish(video, caption, platforms);
    } catch (e) { onNotify(e instanceof Error ? e.message : 'Publishing failed.'); }
    finally { setPosting(false); }
  };

  const write = async (kind: 'blog' | 'thread' | 'newsletter') => {
    setWriting(kind);
    try {
      const transcript = analysis.words.map((w) => w.w).join(' ');
      const r = await AutoEditApi.repurpose({ kind, transcript, title: direction.titleOptions[0] || direction.hookTitle, message: direction.message, language: analysis.language });
      setDraft({ kind, title: r.title, markdown: r.markdown, metaDescription: r.metaDescription });
    } catch (e) { onNotify(e instanceof Error ? e.message : 'Could not write the draft.'); }
    finally { setWriting(''); }
  };

  const downloadMd = () => {
    if (!draft) return;
    const blob = new Blob([`# ${draft.title}\n\n${draft.markdown}`], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${(draft.title || 'draft').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.md`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 ui-rise">
        <div>
          <span className="ui-chip ui-chip-mint"><CheckCircle2 />Saved to your Media Library</span>
          <h1 className="mt-3 text-[28px] sm:text-[36px] font-semibold leading-tight text-white">Your edit is <span className="ui-serif ui-grad-text">ready.</span></h1>
          <p className="mt-1 text-sm text-slate-400">{fmtTime(plan.sourceDuration)} of raw footage → {fmtTime(result.duration)} finished · {plan.stats.fillers + plan.stats.stutters} fumbles and {plan.stats.pauses} pauses removed</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={result.downloadUrl} target="_blank" rel="noreferrer" className="ui-btn ui-btn-signal"><Download />Download MP4</a>
          <button type="button" onClick={onOpenInTimeline} className="ui-btn ui-btn-secondary"><SlidersHorizontal />Fine-tune in Timeline</button>
          <button type="button" onClick={onBackToPlan} className="ui-btn ui-btn-ghost"><Repeat2 />Change & re-render</button>
          <button type="button" onClick={onAgain} className="ui-btn ui-btn-ghost"><Wand2 />Edit another video</button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]">
        <div className="ui-card overflow-hidden ui-rise ui-rise-2">
          <div className="mx-auto bg-black" style={{ width: `min(100%, calc(72vh * ${plan.width} / ${plan.height}))`, aspectRatio: `${plan.width} / ${plan.height}` }}>
            <video src={result.downloadUrl} controls playsInline autoPlay muted className="h-full w-full object-contain" />
          </div>
        </div>

        <div className="space-y-4 ui-rise ui-rise-3">
          <div className="ui-card p-5">
            <div className="flex items-center justify-between"><p className="text-[15px] font-semibold text-white">Publish kit</p><span className="ui-chip ui-chip-violet"><Sparkles />Written from your words</span></div>
            {direction.titleOptions.length > 0 && (
              <div className="mt-4"><p className="text-xs font-medium text-slate-400">Title options</p>
                <ul className="mt-1.5 space-y-1.5">{direction.titleOptions.map((t) => <li key={t} className="flex items-center justify-between gap-2 ui-well px-3 py-2 text-[13.5px] text-white"><span className="min-w-0">{t}</span><button type="button" onClick={() => copy(t, 'Title')} className="ui-icon-btn !h-8 !w-8 shrink-0" aria-label="Copy title"><Copy className="h-4 w-4" /></button></li>)}</ul>
              </div>
            )}
            {pub.description && <CopyBlock label="Description" text={pub.description} onCopy={copy} />}
            {pub.thumbnailText && <CopyBlock label="Thumbnail text" text={pub.thumbnailText} onCopy={copy} />}
            {credits.all.length > 0 && (
              <CopyBlock label={credits.required.length ? 'Footage credits (required for CC photos: paste in your description)' : 'Footage credits (optional, appreciated)'} text={credits.text} onCopy={copy} />
            )}
            {!direction.titleOptions.length && !pub.description && <p className="mt-3 text-sm text-slate-400">The publish kit appears when your video has speech for the AI to read.</p>}
          </div>

          <div className="ui-card p-5">
            <p className="text-[15px] font-semibold text-white">Post it now</p>
            {connected.length ? (
              <>
                <div className="mt-3 flex flex-wrap gap-2">{connected.map((a) => {
                  const on = platforms.includes(a.id);
                  return <button key={a.id} type="button" aria-pressed={on} onClick={() => setPlatforms((p) => (on ? p.filter((x) => x !== a.id) : [...p, a.id]))} className={`ui-chip !h-8 ${on ? 'ui-chip-violet' : ''}`}>{on && <Check />}{a.name}</button>;
                })}</div>
                <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={4} className="ui-input mt-3 text-[13.5px]" />
                <button type="button" onClick={post} disabled={posting || !platforms.length} className="mt-3 ui-btn ui-btn-primary">{posting ? <Loader2 className="animate-spin" /> : <Send />}Publish to {platforms.length} channel{platforms.length === 1 ? '' : 's'}</button>
              </>
            ) : (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-400">Connect TikTok, YouTube, Instagram and more to post straight from here.</p><button type="button" onClick={onRequestConnect} className="ui-btn ui-btn-secondary ui-btn-sm">Connect channels</button></div>
            )}
          </div>

          <div className="ui-card p-5">
            <div className="flex items-center justify-between gap-2"><p className="text-[15px] font-semibold text-white">Turn it into writing</p><BookOpenText className="h-4 w-4 text-violet-200" /></div>
            <p className="mt-1 text-sm text-slate-400">For bloggers and newsletters: the same ideas, in your voice.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {([['blog', 'Blog post'], ['thread', 'Thread'], ['newsletter', 'Newsletter']] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => write(k)} disabled={!!writing || analysis.words.length < 40} className="ui-btn ui-btn-secondary ui-btn-sm">{writing === k ? <Loader2 className="animate-spin" /> : null}{l}</button>
              ))}
            </div>
            {analysis.words.length < 40 && <p className="mt-2 text-xs text-slate-500">Needs at least 20 seconds of speech.</p>}
            {draft && (
              <div className="mt-4 ui-well p-4">
                <div className="flex items-start justify-between gap-3"><p className="text-[14px] font-semibold text-white">{draft.title}</p>
                  <div className="flex shrink-0 gap-1.5"><button type="button" onClick={() => copy(`# ${draft.title}\n\n${draft.markdown}`, 'Draft')} className="ui-icon-btn !h-8 !w-8" aria-label="Copy draft"><Copy className="h-4 w-4" /></button><button type="button" onClick={downloadMd} className="ui-icon-btn !h-8 !w-8" aria-label="Download Markdown"><Download className="h-4 w-4" /></button></div>
                </div>
                {draft.metaDescription && <p className="mt-1 text-xs text-slate-400">{draft.metaDescription}</p>}
                <pre className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-slate-300">{draft.markdown}</pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const CopyBlock: React.FC<{ label: string; text: string; onCopy: (t: string, l: string) => void }> = ({ label, text, onCopy }) => (
  <div className="mt-4"><div className="flex items-center justify-between"><p className="text-xs font-medium text-slate-400">{label}</p><button type="button" onClick={() => onCopy(text, label)} className="ui-btn ui-btn-ghost ui-btn-sm"><Copy />Copy</button></div><p className="mt-1 text-[13.5px] leading-relaxed text-slate-200">{text}</p></div>
);
