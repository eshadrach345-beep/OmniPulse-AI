import { api, ApiError } from './api';

// Mirrors server/lib/auto-edit.ts (the server re-validates everything it receives).
export interface AeWord { w: string; s: number; e: number }
export interface AeSpan { s: number; e: number }
export interface AeProbe { duration: number; width: number; height: number; fps: number; hasAudio: boolean; hasVideo: boolean; rotation: number; videoCodec: string; hdr?: boolean }
export type AePace = 'natural' | 'tight' | 'snappy';
export type AeLook = 'none' | 'natural' | 'cinematic' | 'vibrant' | 'moody' | 'warm';
export type AeSkin = 'off' | 'natural' | 'glow';
export type AeVoice = 'off' | 'clean' | 'studio';
export type AeCaptionStyle = 'off' | 'pop' | 'clean';
export type AeFormat = 'original' | '9:16' | '1:1' | '16:9';
export type AeDisplay = 'full' | 'split' | 'card' | 'pip' | 'flash';
export type AeStyleId = 'auto' | 'sports' | 'business' | 'story' | 'education' | 'lifestyle' | 'podcast' | 'motivation' | 'comedy';
export type AeBroll = 'off' | 'light' | 'balanced' | 'heavy';
export interface AeSettings {
  pace: AePace; removeFillers: boolean; removeStutters: boolean; removeRetakes: boolean; aggressiveFillers: boolean;
  punchIns: boolean; emphasisZoom: boolean; suspense: boolean; hookTitle: boolean; keyPoints: boolean; progressBar: boolean; soundFx: boolean; cta: boolean;
  captions: AeCaptionStyle; accent: string; look: AeLook; skin: AeSkin; voice: AeVoice; format: AeFormat;
  style: AeStyleId; broll: AeBroll; display: AeDisplay | 'auto';
}
export const DEFAULT_SETTINGS: AeSettings = {
  pace: 'tight', removeFillers: true, removeStutters: true, removeRetakes: true, aggressiveFillers: false,
  punchIns: true, emphasisZoom: true, suspense: true, hookTitle: true, keyPoints: true, progressBar: true, soundFx: true, cta: true,
  captions: 'pop', accent: '#FFD84D', look: 'natural', skin: 'natural', voice: 'studio', format: 'original',
  style: 'auto', broll: 'balanced', display: 'auto',
};
export interface AeMedia {
  provider: 'wikimedia' | 'pexels' | 'pixabay' | 'openverse' | 'library'; id: string; kind: 'video' | 'photo'; src: string; thumb: string; preview: string;
  w: number; h: number; duration: number; credit: string; creditUrl: string; pageUrl: string; license: string; attribution: boolean;
}
export interface AeVisualCue { word: number; query: string; alt: string; label: string; display: AeDisplay | 'auto'; kind: 'video' | 'photo' | 'any'; media?: AeMedia | null; off?: boolean; user?: boolean; named?: boolean }
export interface AeVisual { s: number; e: number; display: AeDisplay; label: string; media: AeMedia; cue: number; start: number }
export interface AeDirection {
  source: 'ai' | 'fallback'; message: string; summary: string; audience: string; tone: string; hookTitle: string; titleOptions: string[];
  keyPoints: { word: number; label: string }[]; emphasis: number[]; suspense: { startWord: number; revealWord: number; teaser: string } | null;
  retakes: { fromWord: number; toWord: number; reason: string }[]; cta: string; broll: { word: number; idea: string }[];
  visuals: AeVisualCue[]; corrections: { from: string; to: string }[]; niche: string;
  publish: { caption: string; hashtags: string[]; description: string; thumbnailText: string; blogTitle: string; blogOutline: string[] };
  critique: { hook: number; clarity: number; pacing: number; notes: string[] };
}
export interface AeSegment { s: number; n: number; zoom: number }
export interface AeCaptionWord { t: string; s: number; e: number; hl: boolean }
export interface AeOverlay { kind: 'hook' | 'point' | 'teaser' | 'cta'; text: string; s: number; e: number }
export interface AeFx { kind: 'emphasis' | 'suspense' | 'reveal' | 'whoosh' | 'pop'; s: number; e: number }
export interface AeRemoved { kind: 'filler' | 'stutter' | 'retake' | 'pause'; s: number; e: number; text: string }
export interface AePart { f0: number; f1: number }
export interface AePlan {
  version: 1; jobId: string; assetId: string; width: number; height: number; frames: number; sourceDuration: number; hasAudio: boolean; hdr?: boolean;
  segments: AeSegment[]; captions: AeCaptionWord[]; overlays: AeOverlay[]; visuals: AeVisual[]; fx: AeFx[]; removed: AeRemoved[];
  grade: { gamma: number; contrast: number; saturation: number; brightness: number; r: number; g: number; b: number; look: AeLook };
  gainDb: number; settings: AeSettings; parts: AePart[];
  stats: { fillers: number; stutters: number; retakes: number; pauses: number; secondsRemoved: number; cuts: number };
  direction: AeDirection;
}
export interface AeAnalysis { probe: AeProbe; silences: AeSpan[]; loudnessI: number | null; color: unknown; words: AeWord[]; language: string; text: string }
export interface AnalyzeResult { jobId: string; assetId: string; name: string; probe: AeProbe; silences: AeSpan[]; loudnessI: number | null; color: unknown; speech: boolean; transcriptionAvailable: boolean; partSeconds: number; edited?: boolean }
export interface TranscribeResult { words: AeWord[]; text: string; language: string; transcribed: boolean; note?: string }
export interface FinishResult { asset: { id: string; name: string; contentType: string; size: number; createdAt: string }; downloadUrl: string; duration: number }

export type AeJobStatus = 'draft' | 'rendering' | 'joining' | 'done' | 'failed' | 'cancelled';
export interface AeJobProgress { total: number; done: number; running: number; framesDone: number; frames: number }
export interface AeJob {
  id: string; status: AeJobStatus; title: string; sourceName: string; assetId: string; error: string; createdAt: string; updatedAt: string;
  progress: AeJobProgress | null; result: FinishResult | null;
}
export interface AeJobSummary { id: string; status: AeJobStatus; title: string; sourceName: string; assetId: string; error: string; createdAt: string; updatedAt: string; resultAssetId: string | null }
/** What the server remembers about an edit so it can be reopened exactly where it was left. */
export interface AeSavedAnalysis { probe: AeProbe; silences: AeSpan[]; loudnessI: number | null; color: unknown; partSeconds: number; words: AeWord[]; text: string; language: string }
export interface AeSavedState { settings?: AeSettings; direction?: AeDirection; goal?: string; platform?: string; aiNote?: string }

export const FPS = 30;

/** Creator styles (editing patterns per niche). The server owns the rhythm; these set the matching look and feel. */
export const CREATOR_STYLES: { id: Exclude<AeStyleId, 'auto'>; name: string; hint: string; settings: Partial<AeSettings> }[] = [
  { id: 'sports', name: 'Sports & hype', hint: 'Fast cuts, action footage, flash hits', settings: { style: 'sports', pace: 'snappy', captions: 'pop', look: 'vibrant', soundFx: true, emphasisZoom: true, punchIns: true, suspense: true, broll: 'heavy' } },
  { id: 'business', name: 'Business & money', hint: 'Show every point, bold captions', settings: { style: 'business', pace: 'snappy', captions: 'pop', look: 'natural', soundFx: true, emphasisZoom: true, punchIns: true, broll: 'balanced' } },
  { id: 'story', name: 'Story & documentary', hint: 'Cinematic footage, breathing room', settings: { style: 'story', pace: 'natural', captions: 'clean', look: 'cinematic', soundFx: true, emphasisZoom: false, punchIns: false, suspense: true, broll: 'heavy' } },
  { id: 'education', name: 'Education & how-to', hint: 'Split screen to show the thing', settings: { style: 'education', pace: 'tight', captions: 'clean', look: 'natural', soundFx: false, emphasisZoom: true, punchIns: true, progressBar: true, broll: 'balanced' } },
  { id: 'lifestyle', name: 'Vlog & lifestyle', hint: 'Warm look, photo pops', settings: { style: 'lifestyle', pace: 'tight', captions: 'clean', look: 'warm', soundFx: false, emphasisZoom: false, punchIns: true, broll: 'balanced' } },
  { id: 'podcast', name: 'Podcast & interview', hint: 'Big captions, small cutaway windows', settings: { style: 'podcast', pace: 'tight', captions: 'pop', look: 'moody', soundFx: false, emphasisZoom: true, punchIns: true, broll: 'light' } },
  { id: 'motivation', name: 'Motivation', hint: 'Cinematic footage, tension, impact', settings: { style: 'motivation', pace: 'natural', captions: 'pop', look: 'cinematic', soundFx: true, suspense: true, emphasisZoom: true, broll: 'heavy' } },
  { id: 'comedy', name: 'Comedy & reaction', hint: 'Punch-ins, quick reaction windows', settings: { style: 'comedy', pace: 'snappy', captions: 'pop', look: 'vibrant', soundFx: true, emphasisZoom: true, punchIns: true, broll: 'light' } },
];
export const DISPLAY_LABEL: Record<AeDisplay, string> = { full: 'Full screen', split: 'Split screen', card: 'Photo card', pip: 'Small window', flash: 'Quick flash' };

export const AutoEditApi = {
  analyze: (assetId: string) => api.post<AnalyzeResult>('/auto-edit/analyze', { assetId }),
  transcribe: (jobId: string, language: string) => api.post<TranscribeResult>('/auto-edit/transcribe', { jobId, language }),
  plan: (body: { jobId: string; assetId: string; analysis: AeAnalysis; settings: AeSettings; direction?: AeDirection | null; goal?: string; platform?: string; partSeconds?: number }) =>
    api.post<{ plan: AePlan; aiNote: string }>('/auto-edit/plan', body),
  renderStart: (plan: AePlan, title: string, restart = false) => api.post<{ ok: true; jobId: string; alreadyRunning?: boolean }>('/auto-edit/render-start', { plan: lean(plan), title, restart }),
  work: (jobId: string) => api.post<{ unit: 'part' | 'join' | 'none'; outcome?: string; status?: string }>('/auto-edit/work', { jobId }),
  job: (jobId: string) => api.get<{ job: AeJob }>(`/auto-edit/job?id=${encodeURIComponent(jobId)}`),
  session: (jobId: string) => api.get<{ job: AeJob; analysis: AeSavedAnalysis | null; state: AeSavedState }>(`/auto-edit/job?id=${encodeURIComponent(jobId)}&session=1`),
  jobs: () => api.get<{ jobs: AeJobSummary[] }>('/auto-edit/jobs'),
  cancel: (jobId: string) => api.post<{ ok: true }>('/auto-edit/cancel', { jobId }),
  stock: (q: string, kind: 'video' | 'photo', orientation: 'portrait' | 'landscape' | 'square', short: number, page = 1) =>
    api.get<{ items: AeMedia[]; providers: string[]; note: string; available: { pexels: boolean; pixabay: boolean; openverse: boolean; wikimedia: boolean } }>(`/auto-edit/stock?q=${encodeURIComponent(q)}&kind=${kind}&orientation=${orientation}&short=${short}&page=${page}`),
  preview: (plan: AePlan, startSec: number) => api.post<{ url: string; startSec: number; seconds: number }>('/auto-edit/preview', { plan: lean(plan), startSec }),
  repurpose: (body: { kind: 'blog' | 'thread' | 'newsletter'; transcript: string; title: string; message: string; language: string }) =>
    api.post<{ kind: string; title: string; metaDescription: string; slug: string; markdown: string }>('/auto-edit/repurpose', body),
};

/** The renderer does not need the report or AI notes, so they are left out of every part request. */
function lean(plan: AePlan) {
  const { removed: _r, direction, stats: _s, ...rest } = plan;
  return { ...rest, removed: [], direction: { hookTitle: direction.hookTitle } };
}

export interface RenderProgress { framesDone: number; frames: number; partsDone: number; parts: number; etaSec: number | null }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Follows a render that runs on the server. While the page is open it also lends a hand (renders parts itself),
 * which makes it faster; if the page closes, the server keeps going on its own. Resolves with the finished job.
 */
export async function followRender(jobId: string, onUpdate: (job: AeJob, progress: RenderProgress) => void, signal: { cancelled: boolean }, helpers = 2): Promise<AeJob> {
  let finished = false;
  const started = Date.now();
  let firstFrames: number | null = null;
  const helper = async (n: number) => {
    await sleep(n * 700);
    while (!finished && !signal.cancelled) {
      try {
        const r = await AutoEditApi.work(jobId);
        if (r.unit === 'none') {
          if (r.status && r.status !== 'rendering' && r.status !== 'joining') return;
          await sleep(4000); // every remaining part is already being rendered by someone
        }
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 402 || e.status === 404)) return;
        await sleep(3000);
      }
    }
  };
  const helping = Array.from({ length: helpers }, (_, i) => helper(i));
  let misses = 0;
  try {
    while (!signal.cancelled) {
      try {
        const { job } = await AutoEditApi.job(jobId);
        misses = 0;
        const p = job.progress;
        const frames = p?.frames || 0, done = p?.framesDone || 0;
        if (firstFrames === null && p) firstFrames = done;
        const gained = done - (firstFrames || 0);
        const elapsed = (Date.now() - started) / 1000;
        const etaSec = gained > 0 && frames > done ? Math.max(1, Math.round((elapsed / gained) * (frames - done))) : null;
        onUpdate(job, { framesDone: done, frames, partsDone: p?.done || 0, parts: p?.total || 0, etaSec: job.status === 'joining' ? 5 : etaSec });
        if (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled' || job.status === 'draft') return job;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 404)) throw e;
        if (++misses >= 20) throw e;
      }
      await sleep(2500);
    }
    throw new ApiError(0, 'Stopped following the render.', 'CANCELLED');
  } finally {
    finished = true;
    void Promise.allSettled(helping);
  }
}

export const fmtTime = (sec: number) => {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

/** Source → output time for the in-browser preview. */
export function segmentTable(plan: AePlan) {
  let acc = 0;
  return plan.segments.map((seg) => { const row = { s: seg.s, e: seg.s + seg.n / FPS, out: acc / FPS, zoom: seg.zoom }; acc += seg.n; return row; });
}

export function captionLines(words: AeCaptionWord[], vertical: boolean) {
  const maxWords = vertical ? 3 : 6, maxChars = vertical ? 15 : 30;
  const lines: AeCaptionWord[][] = [];
  let cur: AeCaptionWord[] = [];
  for (const w of words) {
    const chars = cur.reduce((n, x) => n + x.t.length + 1, 0) + w.t.length;
    const gap = cur.length ? w.s - cur[cur.length - 1].e : 0;
    if (cur.length && (cur.length >= maxWords || chars > maxChars || gap > 0.45)) { lines.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) lines.push(cur);
  return lines;
}
