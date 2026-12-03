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
export interface AeSettings {
  pace: AePace; removeFillers: boolean; removeStutters: boolean; removeRetakes: boolean; aggressiveFillers: boolean;
  punchIns: boolean; emphasisZoom: boolean; suspense: boolean; hookTitle: boolean; keyPoints: boolean; progressBar: boolean; soundFx: boolean; cta: boolean;
  captions: AeCaptionStyle; accent: string; look: AeLook; skin: AeSkin; voice: AeVoice; format: AeFormat;
}
export const DEFAULT_SETTINGS: AeSettings = {
  pace: 'tight', removeFillers: true, removeStutters: true, removeRetakes: true, aggressiveFillers: false,
  punchIns: true, emphasisZoom: true, suspense: true, hookTitle: true, keyPoints: true, progressBar: true, soundFx: true, cta: true,
  captions: 'pop', accent: '#FFD84D', look: 'natural', skin: 'natural', voice: 'studio', format: 'original',
};
export interface AeDirection {
  source: 'ai' | 'fallback'; message: string; summary: string; audience: string; tone: string; hookTitle: string; titleOptions: string[];
  keyPoints: { word: number; label: string }[]; emphasis: number[]; suspense: { startWord: number; revealWord: number; teaser: string } | null;
  retakes: { fromWord: number; toWord: number; reason: string }[]; cta: string; broll: { word: number; idea: string }[];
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
  segments: AeSegment[]; captions: AeCaptionWord[]; overlays: AeOverlay[]; fx: AeFx[]; removed: AeRemoved[];
  grade: { gamma: number; contrast: number; saturation: number; brightness: number; r: number; g: number; b: number; look: AeLook };
  gainDb: number; settings: AeSettings; parts: AePart[];
  stats: { fillers: number; stutters: number; retakes: number; pauses: number; secondsRemoved: number; cuts: number };
  direction: AeDirection;
}
export interface AeAnalysis { probe: AeProbe; silences: AeSpan[]; loudnessI: number | null; color: unknown; words: AeWord[]; language: string; text: string }
export interface AnalyzeResult { jobId: string; assetId: string; name: string; probe: AeProbe; silences: AeSpan[]; loudnessI: number | null; color: unknown; speech: boolean; transcriptionAvailable: boolean; partSeconds: number }
export interface TranscribeResult { words: AeWord[]; text: string; language: string; transcribed: boolean; note?: string }
export interface FinishResult { asset: { id: string; name: string; contentType: string; size: number; createdAt: string }; downloadUrl: string; duration: number }

export const FPS = 30;

export const AutoEditApi = {
  analyze: (assetId: string) => api.post<AnalyzeResult>('/auto-edit/analyze', { assetId }),
  transcribe: (jobId: string, language: string) => api.post<TranscribeResult>('/auto-edit/transcribe', { jobId, language }),
  plan: (body: { jobId: string; assetId: string; analysis: AeAnalysis; settings: AeSettings; direction?: AeDirection | null; goal?: string; platform?: string; partSeconds?: number }) =>
    api.post<{ plan: AePlan; aiNote: string }>('/auto-edit/plan', body),
  finish: (plan: AePlan, title: string) => api.post<FinishResult>('/auto-edit/finish', { plan: lean(plan), title }),
  repurpose: (body: { kind: 'blog' | 'thread' | 'newsletter'; transcript: string; title: string; message: string; language: string }) =>
    api.post<{ kind: string; title: string; metaDescription: string; slug: string; markdown: string }>('/auto-edit/repurpose', body),
};

/** The renderer does not need the report or AI notes, so they are left out of every part request. */
function lean(plan: AePlan) {
  const { removed: _r, direction, stats: _s, ...rest } = plan;
  return { ...rest, removed: [], direction: { hookTitle: direction.hookTitle } };
}

function splitPart(parts: AePart[], index: number): AePart[] | null {
  const p = parts[index];
  if (!p || p.f1 - p.f0 < FPS * 2) return null;
  const mid = p.f0 + Math.floor((p.f1 - p.f0) / 2);
  return [...parts.slice(0, index), { f0: p.f0, f1: mid }, { f0: mid, f1: p.f1 }, ...parts.slice(index + 1)];
}

export interface RenderProgress { framesDone: number; frames: number; partsDone: number; parts: number; etaSec: number | null }

/**
 * Renders every part, a few at a time. A part that is too heavy for one server call is split in two and retried;
 * brief network or server hiccups are retried. Returns the plan with its final part list (needed to join them).
 */
export async function renderAllParts(plan: AePlan, onProgress: (p: RenderProgress) => void, signal: { cancelled: boolean }, concurrency = 3): Promise<AePlan> {
  let parts = [...plan.parts];
  const done = new Set<string>();
  const key = (p: AePart) => `${p.f0}-${p.f1}`;
  const queue: AePart[] = [...parts];
  const started = Date.now();
  let framesDone = 0;
  const report = () => {
    const elapsed = (Date.now() - started) / 1000;
    const rate = framesDone > 0 ? elapsed / framesDone : null;
    onProgress({ framesDone, frames: plan.frames, partsDone: done.size, parts: parts.length, etaSec: rate ? Math.max(1, Math.round(rate * (plan.frames - framesDone))) : null });
  };
  report();
  const attempts = new Map<string, number>();
  const worker = async () => {
    while (queue.length && !signal.cancelled) {
      const part = queue.shift()!;
      const index = parts.findIndex((p) => p.f0 === part.f0 && p.f1 === part.f1);
      if (index < 0) continue;
      try {
        await api.post('/auto-edit/render-part', { plan: lean({ ...plan, parts }), index });
        done.add(key(part));
        framesDone += part.f1 - part.f0;
        report();
      } catch (e) {
        const tries = (attempts.get(key(part)) || 0) + 1;
        attempts.set(key(part), tries);
        const timeout = e instanceof ApiError && (e.code === 'AE_PART_TIMEOUT' || e.code === 'TIMEOUT' || e.status === 504);
        const transient = e instanceof ApiError && (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 429);
        if (timeout || (transient && tries >= 2)) {
          const split = splitPart(parts, parts.findIndex((p) => p.f0 === part.f0 && p.f1 === part.f1));
          if (split) {
            parts = split;
            const mid = part.f0 + Math.floor((part.f1 - part.f0) / 2);
            queue.unshift({ f0: part.f0, f1: mid }, { f0: mid, f1: part.f1 });
            report();
            continue;
          }
        }
        if (transient && tries < 3) { await new Promise((r) => setTimeout(r, 1500 * tries)); queue.unshift(part); continue; }
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  if (signal.cancelled) throw new ApiError(0, 'Rendering was cancelled.', 'CANCELLED');
  if (parts.some((p) => !done.has(key(p)))) throw new ApiError(0, 'Some parts did not finish. Press Render again.', 'AE_INCOMPLETE');
  return { ...plan, parts };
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
  const maxWords = vertical ? 3 : 6, maxChars = vertical ? 18 : 34;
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
