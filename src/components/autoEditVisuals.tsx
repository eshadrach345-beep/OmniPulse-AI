// Real-footage cutaways for Auto-Edit: the list the creator edits, the footage search sheet, and the live-preview layer.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye, EyeOff, Film, ImageIcon, Loader2, Play, Plus, RefreshCw, Search, Trash2, Upload, X } from 'lucide-react';
import { listMedia, mediaUrl, uploadMediaFile } from '../services/media';
import {
  AeAnalysis, AeDirection, AeDisplay, AeMedia, AePlan, AeSettings, AeVisual, AeVisualCue, AutoEditApi, CREATOR_STYLES, DISPLAY_LABEL, fmtTime, segmentTable,
} from '../services/autoEdit';

export const DISPLAYS: AeDisplay[] = ['full', 'split', 'card', 'pip', 'flash'];
const PROVIDER: Record<AeMedia['provider'], string> = { wikimedia: 'Wikimedia Commons', pexels: 'Pexels', pixabay: 'Pixabay', openverse: 'Openverse', library: 'Your uploads' };

export const orientationOf = (plan: AePlan): 'portrait' | 'landscape' | 'square' => (plan.height > plan.width * 1.1 ? 'portrait' : plan.width > plan.height * 1.1 ? 'landscape' : 'square');

/** Output time → original-video time (for jumping the preview). */
export function outToSource(plan: AePlan, t: number): number {
  const table = segmentTable(plan);
  const seg = table.find((s) => t >= s.out && t < s.out + (s.e - s.s)) || table[table.length - 1];
  return seg ? seg.s + Math.max(0, Math.min(seg.e - seg.s, t - seg.out)) : 0;
}

/** Signed URL for the creator's own uploads; stock footage URLs are used as they are. */
function useMediaUrl(m: AeMedia | null | undefined, which: 'thumb' | 'preview') {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let live = true;
    if (!m) { setUrl(''); return; }
    if (m.provider === 'library') mediaUrl(m.src.replace(/^asset:/, '')).then((u) => live && setUrl(u)).catch(() => live && setUrl(''));
    else setUrl(which === 'thumb' ? m.thumb || m.preview : m.preview || m.src);
    return () => { live = false; };
  }, [m, which]);
  return url;
}

const Thumb: React.FC<{ media: AeMedia | null | undefined; className?: string }> = ({ media, className = '' }) => {
  const url = useMediaUrl(media, media?.provider === 'library' && media.kind === 'video' ? 'preview' : 'thumb');
  if (!media) return <span className={`grid place-items-center bg-white/[.04] text-slate-500 ${className}`}><ImageIcon className="h-5 w-5" /></span>;
  return (
    <span className={`relative block overflow-hidden bg-black ${className}`}>
      {!!url && (media.provider === 'library' && media.kind === 'video'
        ? <video src={url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
        : <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />)}
      {media.kind === 'video' && <span className="absolute left-1 top-1 flex items-center gap-0.5 rounded bg-black/70 px-1 text-[10px] font-semibold text-white"><Play className="h-2.5 w-2.5" />{media.duration ? `${Math.round(media.duration)}s` : 'clip'}</span>}
    </span>
  );
};

// ==================================================================== panel
export const VisualsPanel: React.FC<{
  plan: AePlan; direction: AeDirection; analysis: AeAnalysis; settings: AeSettings; replanning: boolean;
  onSettings: (p: Partial<AeSettings>) => void; onDirection: (p: Partial<AeDirection>) => void;
  outRef: React.MutableRefObject<number>; onSeekOut: (t: number) => void;
}> = ({ plan, direction, analysis, settings, replanning, onSettings, onDirection, outRef, onSeekOut }) => {
  const [sheet, setSheet] = useState<{ index: number | null; word: number; query: string } | null>(null);
  const placed = useMemo(() => new Map(plan.visuals.map((v) => [v.cue, v] as [number, AeVisual])), [plan.visuals]);
  const cues = direction.visuals.map((c, i) => ({ c, i })).sort((a, b) => a.c.word - b.c.word);
  const near = (word: number) => analysis.words.slice(word, word + 7).map((w) => w.w).join(' ');
  const setCue = (i: number, patch: Partial<AeVisualCue>) => onDirection({ visuals: direction.visuals.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const removeCue = (i: number) => onDirection({ visuals: direction.visuals.filter((_, j) => j !== i) });
  const searching = direction.visuals.some((c) => c.media === undefined && !c.off) && settings.broll !== 'off';
  const placedCount = plan.visuals.length;
  const credits = creditsFor(plan);

  const addHere = () => {
    const src = outToSource(plan, outRef.current);
    let word = analysis.words.findIndex((w) => w.s >= src - 0.05);
    if (word < 0) word = Math.max(0, analysis.words.length - 1);
    setSheet({ index: null, word, query: near(word).split(' ').slice(0, 4).join(' ') });
  };
  const pick = (m: AeMedia) => {
    if (!sheet) return;
    if (sheet.index == null) onDirection({ visuals: [...direction.visuals, { word: sheet.word, query: sheet.query, alt: '', label: '', display: 'auto', kind: m.kind, media: m, user: true }] });
    else setCue(sheet.index, { media: m, off: false });
    setSheet(null);
  };

  return (
    <div className="space-y-4">
      <div className="ui-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[15px] font-semibold text-white">Real footage</p>
            <p className="mt-0.5 text-[12.5px] leading-snug text-slate-400">Real photos and clips of exactly what you talk about (the people, places, trophies and moments you name), colour-matched to your video. Swap any of them, or use your own.</p>
          </div>
          {(searching || replanning) && <span className="ui-chip shrink-0"><Loader2 className="animate-spin" />{searching ? 'Finding footage' : 'Updating'}</span>}
        </div>
        <div className="mt-4 space-y-3">
          <div><p className="mb-1.5 text-xs font-medium text-slate-400">How much</p>
            <div className="ui-seg w-full">{([['off', 'Off'], ['light', 'Light'], ['balanced', 'Balanced'], ['heavy', 'Heavy']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={settings.broll === v} onClick={() => onSettings({ broll: v })}>{l}</button>)}</div>
          </div>
          <div><p className="mb-1.5 text-xs font-medium text-slate-400">How it shows</p>
            <div className="ui-scroll-x -mx-1 flex gap-1.5 px-1 pb-1">
              {(['auto', ...DISPLAYS] as const).map((d) => (
                <button key={d} type="button" aria-pressed={settings.display === d} onClick={() => onSettings({ display: d })}
                  className={`flex shrink-0 flex-col items-center gap-1 rounded-xl border px-2.5 py-2 text-[11.5px] font-semibold ${settings.display === d ? 'border-violet-400/60 bg-violet-500/10 text-white' : 'border-white/[.08] text-slate-300'}`}>
                  <DisplayIcon display={d} />{d === 'auto' ? 'Mix' : DISPLAY_LABEL[d]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {settings.broll !== 'off' && (
        <div className="ui-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white">Cutaways <span className="font-normal text-slate-400">· {placedCount} on screen</span></p>
            <button type="button" onClick={addHere} className="ui-btn ui-btn-secondary ui-btn-sm"><Plus />Add at {fmtTime(outRef.current)}</button>
          </div>
          {!cues.length && <p className="mt-3 text-[13px] text-slate-400">{analysis.words.length ? 'No cutaways planned yet. Pause the preview where you want one and tap “Add”.' : 'Cutaways follow your words. This video has no speech, so add them where you like.'}</p>}
          <ul className="mt-3 space-y-2.5">
            {cues.map(({ c, i }) => {
              const v = placed.get(i);
              const status = c.off ? 'Hidden' : c.media === undefined ? 'Searching…' : !c.media ? 'No footage found. Tap Replace to choose one.' : v ? `${fmtTime(v.s)}–${fmtTime(v.e)} · ${DISPLAY_LABEL[v.display]}` : 'Not shown: too close to another cutaway or the hook';
              return (
                <li key={`${c.word}-${i}`} className={`rounded-2xl border p-3 ${v ? 'border-white/[.09] bg-white/[.02]' : 'border-white/[.05] bg-white/[.01] opacity-80'}`}>
                  <div className="flex gap-3">
                    <button type="button" onClick={() => v ? onSeekOut(v.s) : undefined} aria-label="Play this moment" className="shrink-0">
                      <Thumb media={c.media} className="h-[72px] w-[72px] rounded-xl" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[12.5px] italic leading-snug text-slate-300">“{near(c.word)}…”</p>
                      <p className={`mt-1 text-[11.5px] ${v ? 'text-violet-200' : 'text-slate-500'}`}>{status}</p>
                      {c.media && <p className="truncate text-[10.5px] text-slate-500">{c.media.provider === 'library' ? 'Your upload' : `${c.media.kind === 'video' ? 'Video' : 'Photo'} by ${c.media.credit} · ${PROVIDER[c.media.provider]}`}</p>}
                    </div>
                  </div>
                  <div className="mt-2.5 ui-scroll-x -mx-1 flex gap-1 px-1">
                    {(['auto', ...DISPLAYS] as const).map((d) => (
                      <button key={d} type="button" aria-pressed={c.display === d} onClick={() => setCue(i, { display: d })}
                        className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-semibold ${c.display === d ? 'border-violet-400/60 bg-violet-500/15 text-white' : 'border-white/[.08] text-slate-400'}`}>{d === 'auto' ? 'Auto' : DISPLAY_LABEL[d]}</button>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center gap-1.5">
                    <input defaultValue={c.label} key={c.label} maxLength={40} placeholder="Title on screen (optional)" onBlur={(e) => { const t = e.target.value.trim(); if (t !== c.label) setCue(i, { label: t }); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className="ui-input !h-9 min-w-0 flex-1 !text-[12.5px]" />
                    <button type="button" onClick={() => setSheet({ index: i, word: c.word, query: c.query || near(c.word).split(' ').slice(0, 4).join(' ') })} className="ui-btn ui-btn-secondary ui-btn-sm shrink-0"><RefreshCw />Replace</button>
                    <button type="button" aria-label={c.off ? 'Show this cutaway' : 'Hide this cutaway'} onClick={() => setCue(i, { off: !c.off })} className="ui-icon-btn !h-9 !w-9 shrink-0">{c.off ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button>
                    <button type="button" aria-label="Delete this cutaway" onClick={() => removeCue(i)} className="ui-icon-btn !h-9 !w-9 shrink-0"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            Real photos and clips come from <a href="https://commons.wikimedia.org" target="_blank" rel="noreferrer" className="underline">Wikimedia Commons</a> and Creative Commons collections, licensed for reuse{credits.required.length ? '; their credit is shown on screen and added to your caption' : ''}. Match broadcasts and agency news photos are not used: platforms detect them and mute, block or strike the video. For those, upload clips you have the rights to.
          </p>
        </div>
      )}
      {sheet && <FootageSheet initialQuery={sheet.query} orientation={orientationOf(plan)} short={Math.min(plan.width, plan.height)} onPick={pick} onClose={() => setSheet(null)} />}
    </div>
  );
};

const DisplayIcon: React.FC<{ display: AeDisplay | 'auto' }> = ({ display }) => {
  const box = 'relative h-7 w-[18px] overflow-hidden rounded-[4px] border border-white/30 bg-white/[.06]';
  const fill = 'absolute bg-violet-300/80';
  return (
    <span className={box} aria-hidden>
      {display === 'full' && <i className={`${fill} inset-0`} />}
      {display === 'flash' && <i className={`${fill} inset-0 bg-amber-200/90`} />}
      {display === 'split' && <i className={`${fill} inset-x-0 top-0 h-1/2`} />}
      {display === 'card' && <i className={`${fill} left-[2px] right-[2px] top-[3px] h-[40%] rotate-[-4deg] border border-white`} />}
      {display === 'pip' && <i className={`${fill} right-[2px] top-[3px] h-[35%] w-[45%] border border-white`} />}
      {display === 'auto' && <><i className={`${fill} inset-x-0 top-0 h-1/3`} /><i className={`${fill} bottom-[2px] right-[2px] h-[30%] w-[45%]`} /></>}
    </span>
  );
};

// ==================================================================== footage search sheet
export const FootageSheet: React.FC<{ initialQuery: string; orientation: 'portrait' | 'landscape' | 'square'; short: number; onPick: (m: AeMedia) => void; onClose: () => void }> = ({ initialQuery, orientation, short, onPick, onClose }) => {
  const [q, setQ] = useState(initialQuery);
  const [kind, setKind] = useState<'video' | 'photo' | 'mine'>('photo');
  const [items, setItems] = useState<AeMedia[] | null>(null);
  const [note, setNote] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [chosen, setChosen] = useState<AeMedia | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const reqId = useRef(0);
  const uploadOwn = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setUploading(0); setNote('');
    try {
      const a = await uploadMediaFile(f, setUploading);
      if (a) onPick({ provider: 'library', id: a.id, kind: a.contentType.startsWith('image/') ? 'photo' : 'video', src: `asset:${a.id}`, thumb: '', preview: '', w: 0, h: 0, duration: 0, credit: a.name, creditUrl: '', pageUrl: '', license: 'Your upload', attribution: false });
      else { setKind('mine'); void run(q, 'mine'); }
    } catch (e) { setNote(e instanceof Error ? e.message : 'Upload failed.'); }
    finally { setUploading(null); }
  };

  const run = async (query: string, k: typeof kind, p = 1) => {
    const id = ++reqId.current;
    setLoading(true); setNote(''); if (p === 1) { setItems(null); setChosen(null); }
    try {
      if (k === 'mine') {
        const list = (await listMedia()).filter((a) => a.contentType.startsWith('image/') || (a.contentType.startsWith('video/') && !a.edited));
        if (id !== reqId.current) return;
        setItems(list.slice(0, 60).map((a) => ({ provider: 'library', id: a.id, kind: a.contentType.startsWith('image/') ? 'photo' : 'video', src: `asset:${a.id}`, thumb: '', preview: '', w: 0, h: 0, duration: 0, credit: a.name, creditUrl: '', pageUrl: '', license: 'Your upload', attribution: false })));
        if (!list.length) setNote('Upload photos or clips in the Media Library to use them here.');
      } else {
        const r = await AutoEditApi.stock(query, k, orientation, short, p);
        if (id !== reqId.current) return;
        setItems((prev) => (p > 1 && prev ? [...prev, ...r.items.filter((x) => !prev.some((y) => y.id === x.id))] : r.items));
        setNote(r.note);
      }
      setPage(p);
    } catch (e) { if (id === reqId.current) { setItems([]); setNote(e instanceof Error ? e.message : 'Search failed.'); } }
    finally { if (id === reqId.current) setLoading(false); }
  };
  useEffect(() => { void run(initialQuery, 'photo'); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  const chosenUrl = useMediaUrl(chosen, 'preview');

  // Rendered on <body>: an animated (transformed) ancestor would otherwise trap a fixed overlay inside its box.
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="Choose footage" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#0d0f16] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-white/[.07] px-4 py-3">
          <div><p className="text-[15px] font-semibold text-white">Choose a real photo or clip</p><p className="text-[11px] text-slate-500">Search a name, place or moment · <a href="https://commons.wikimedia.org" target="_blank" rel="noreferrer" className="underline">Wikimedia Commons</a> & Creative Commons</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="ui-icon-btn"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-2.5 px-4 pt-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (kind !== 'mine') void run(q, kind); }}>
            <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input value={q} onChange={(e) => setQ(e.target.value)} disabled={kind === 'mine'} placeholder="e.g. Lionel Messi, World Cup trophy, Lagos at night" className="ui-input !pl-9" enterKeyHint="search" /></div>
            <button type="submit" disabled={kind === 'mine' || !q.trim()} className="ui-btn ui-btn-primary shrink-0">Search</button>
          </form>
          <div className="ui-seg w-full">
            {([['photo', 'Real photos', ImageIcon], ['video', 'Real clips', Film], ['mine', 'My uploads', Upload]] as const).map(([k, l, I]) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); void run(q, k); }}><I className="h-3.5 w-3.5" />{l}</button>
            ))}
          </div>
        </div>
        {chosen && (
          <div className="mx-4 mt-3 flex gap-3 rounded-2xl border border-violet-400/30 bg-violet-500/[.06] p-2.5">
            <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-black sm:h-36 sm:w-36">
              {chosenUrl && (chosen.kind === 'video' ? <video key={chosenUrl} src={chosenUrl} autoPlay muted loop playsInline className="h-full w-full object-cover" /> : <img src={chosenUrl} alt="" className="h-full w-full object-cover" />)}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="truncate text-[13px] font-semibold text-white">{chosen.provider === 'library' ? chosen.credit : `${chosen.kind === 'video' ? 'Video' : 'Photo'} by ${chosen.credit}`}</p>
              <p className="text-[11.5px] text-slate-400">{PROVIDER[chosen.provider]} · {chosen.license}{chosen.attribution ? ' · credit shown on screen' : ''}</p>
              <div className="mt-auto flex gap-2 pt-2"><button type="button" onClick={() => onPick(chosen)} className="ui-btn ui-btn-signal ui-btn-sm"><Check />Use this</button><button type="button" onClick={() => setChosen(null)} className="ui-btn ui-btn-ghost ui-btn-sm">Back</button></div>
            </div>
          </div>
        )}
        <div className="min-h-[200px] flex-1 overflow-y-auto p-4">
          {items === null ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-[3/4] animate-pulse rounded-xl bg-white/[.04]" />)}</div>
          ) : (
            <>
              {kind === 'mine' && (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-white/15 p-3">
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading !== null} className="ui-btn ui-btn-secondary ui-btn-sm">{uploading !== null ? <Loader2 className="animate-spin" /> : <Upload />}{uploading !== null ? `Uploading ${uploading}%` : 'Upload a photo or clip'}</button>
                  <span className="text-[11.5px] text-slate-500">From your phone or computer. Use pictures and clips you own or have the rights to.</span>
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => { const f = e.target.files; void uploadOwn(f); e.target.value = ''; }} />
                </div>
              )}
              {note && <p className="mb-3 rounded-xl border border-white/[.07] bg-white/[.02] px-3 py-2 text-[12.5px] text-slate-300">{note}</p>}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {items.map((m) => (
                  <button key={m.id} type="button" onClick={() => setChosen(m)} aria-pressed={chosen?.id === m.id} className={`group relative overflow-hidden rounded-xl border-2 ${chosen?.id === m.id ? 'border-violet-300' : 'border-transparent'}`}>
                    <Thumb media={m} className={orientation === 'landscape' ? 'aspect-video w-full' : orientation === 'square' ? 'aspect-square w-full' : 'aspect-[3/4] w-full'} />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/85 to-transparent px-1.5 pb-1 pt-4 text-left text-[10px] text-slate-200">{m.provider === 'library' ? m.credit : PROVIDER[m.provider]}</span>
                  </button>
                ))}
              </div>
              {kind !== 'mine' && items.length >= 12 && <button type="button" onClick={() => run(q, kind, page + 1)} disabled={loading} className="mt-3 w-full ui-btn ui-btn-ghost ui-btn-sm">{loading ? <Loader2 className="animate-spin" /> : null}More results</button>}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

// ==================================================================== live preview layer
/** Draws the cutaway that is on screen at output time `out`, the way the render will place it. */
export const VisualLayer: React.FC<{ plan: AePlan; out: number; playing: boolean; capScale: number }> = ({ plan, out, playing, capScale }) => {
  const v = plan.visuals.find((x) => out >= x.s && out < x.e);
  if (!v) return null;
  return <ActiveVisual key={`${v.cue}-${v.s}`} v={v} plan={plan} out={out} playing={playing} capScale={capScale} />;
};

const ActiveVisual: React.FC<{ v: AeVisual; plan: AePlan; out: number; playing: boolean; capScale: number }> = ({ v, plan, out, playing, capScale }) => {
  const url = useMediaUrl(v.media, 'preview');
  const ref = useRef<HTMLVideoElement | null>(null);
  const vertical = plan.height > plan.width * 1.1;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const want = v.start + Math.max(0, out - v.s);
    if (Math.abs(el.currentTime - want) > 0.35) { try { el.currentTime = want; } catch { /* not seekable yet */ } }
    if (playing && el.paused) void el.play().catch(() => undefined);
    if (!playing && !el.paused) el.pause();
  }, [out, playing, v.s, v.start]);
  // Same rule as the render: a very different shape (landscape photo in a vertical video) is shown whole over a blurred fill.
  const boxAspect = v.display === 'split' ? (vertical ? plan.width / (plan.height / 2) : (plan.width / 2) / plan.height) : plan.width / plan.height;
  const mAspect = v.media.w > 0 && v.media.h > 0 ? v.media.w / v.media.h : 0;
  const fit = (v.display === 'full' || v.display === 'flash' || v.display === 'split') && mAspect > 0 && Math.max(mAspect / boxAspect, boxAspect / mAspect) > 1.35;
  const pan = { transform: `scale(1.12) translateX(${(((out - v.s) / Math.max(0.5, v.e - v.s)) * 6 - 3) * (v.cue % 2 ? -1 : 1)}%)` };
  const one = !url ? null : v.media.kind === 'video'
    ? <video ref={ref} src={url} muted playsInline autoPlay={playing} loop className={`h-full w-full ${fit ? 'object-contain' : 'object-cover'}`} />
    : <img src={url} alt="" className={`h-full w-full ${fit ? 'object-contain' : 'object-cover'}`} style={fit ? undefined : pan} />;
  const media = fit && url ? (
    <div className="relative h-full w-full overflow-hidden bg-black">
      {v.media.kind === 'photo' && <img src={url} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-xl brightness-75" />}
      <div className="relative h-full w-full">{one}</div>
    </div>
  ) : one;
  const credit = v.media.attribution ? <span className="absolute bottom-[1.2cqw] right-[1.2cqw] max-w-[90%] truncate text-[2.2cqw] font-bold text-white/90 [text-shadow:0_0.2cqw_0.5cqw_#000]">{v.media.kind === 'video' ? 'Video' : 'Photo'}: {v.media.credit} · {v.media.license}</span> : null;
  const accent = plan.settings.accent;
  const label = v.label && v.display !== 'flash' ? (
    <span className="max-w-[86%] text-center px-[2.2cqw] py-[0.9cqw] font-extrabold leading-tight text-[#111]" style={{ background: accent, fontSize: `${capScale * 0.9}cqw` }}>{v.label}</span>
  ) : null;
  const frame = 'overflow-hidden border-white shadow-[0_1.5cqw_4cqw_rgba(0,0,0,.55)]';
  if (v.display === 'full' || v.display === 'flash') {
    return <><div className="absolute inset-0">{media}{credit && <span className="absolute right-[1.2cqw] top-[7.5%] max-w-[80%] truncate text-[2.2cqw] font-bold text-white/90 [text-shadow:0_0.2cqw_0.5cqw_#000]">{v.media.kind === 'video' ? 'Video' : 'Photo'}: {v.media.credit} · {v.media.license}</span>}</div>{label && <div className="absolute inset-x-0 top-[16%] flex -translate-y-1/2 justify-center">{label}</div>}</>;
  }
  if (v.display === 'split') {
    return vertical
      ? <><div className="absolute inset-x-0 top-0 h-1/2 overflow-hidden">{media}{credit}</div>{label && <div className="absolute inset-x-0 top-[7%] flex -translate-y-1/2 justify-center">{label}</div>}</>
      : <><div className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">{media}{credit}</div>{label && <div className="absolute bottom-[14%] left-0 flex w-1/2 justify-center">{label}</div>}</>;
  }
  if (v.display === 'card') {
    const pos = vertical ? { left: '8%', top: '6%', width: '84%', height: `${Math.min(84 * 0.75 * plan.width / plan.height, 40)}%` } : { left: '6%', top: '12%', width: '46%', aspectRatio: `1 / 0.66` };
    return (
      <div className="absolute" style={pos}>
        {vertical && label ? <div className="absolute inset-x-0 bottom-[2%] z-10 flex justify-center">{label}</div> : null}
        <div className={`relative h-full w-full border-[1.2cqw] ${frame}`} style={{ transform: `rotate(${v.cue % 2 ? 2.2 : -2.2}deg)` }}>{media}{credit}</div>
        {!vertical && label && <div className="absolute inset-x-0 -bottom-[3.5cqw] flex translate-y-full justify-center">{label}</div>}
      </div>
    );
  }
  const pos = vertical ? { right: '5%', top: '10%', width: '42%', aspectRatio: '1 / 1.3' } : { right: '4%', top: '6%', width: '30%', aspectRatio: '16 / 9' };
  return (
    <div className="absolute" style={pos}>
      <div className={`relative h-full w-full border-[1.2cqw] ${frame}`}>{media}{credit}</div>
      {label && <div className="absolute inset-x-0 -bottom-[3.5cqw] flex translate-y-full justify-center">{label}</div>}
    </div>
  );
};

/** In split screen the speaker shifts into the other half, exactly like the render. */
export function speakerShift(plan: AePlan, out: number): string {
  const vertical = plan.height > plan.width * 1.1;
  const v = plan.visuals.find((x) => (x.display === 'split' || (vertical && x.display === 'card')) && out >= x.s && out < x.e);
  if (!v) return '';
  return vertical ? 'translateY(34%) ' : 'translateX(25%) ';
}
/** True while the speaker sits in the lower half (captions then move to the seam, like the render). */
export const speakerLowered = (plan: AePlan, out: number) => plan.height > plan.width * 1.1 && plan.visuals.some((x) => (x.display === 'split' || x.display === 'card') && out >= x.s - 0.05 && out < x.e);

// ==================================================================== credits
export function creditsFor(plan: AePlan) {
  const seen = new Set<string>();
  const all = plan.visuals.map((v) => v.media).filter((m) => m.provider !== 'library' && !seen.has(m.id) && seen.add(m.id));
  const line = (m: AeMedia) => `${m.kind === 'video' ? 'Video' : 'Photo'} by ${m.credit} (${PROVIDER[m.provider]}${m.attribution ? `, ${m.license}` : ''})${m.pageUrl ? ` ${m.pageUrl}` : ''}`;
  return { all, required: all.filter((m) => m.attribution), text: all.map(line).join('\n') };
}

export const StylePicker: React.FC<{ value: AeSettings['style']; detected?: string; onPick: (id: AeSettings['style']) => void; compact?: boolean }> = ({ value, detected, onPick, compact }) => {
  const detectedName = CREATOR_STYLES.find((s) => s.id === detected)?.name;
  const options = [{ id: 'auto' as const, name: 'Let AI choose', hint: detectedName ? `Detected: ${detectedName}` : 'Matches the niche it hears' }, ...CREATOR_STYLES];
  if (compact) {
    return (
      <div className="ui-scroll-x -mx-1 flex gap-2 px-1 pb-1">
        {options.map((s) => <button key={s.id} type="button" onClick={() => onPick(s.id)} aria-pressed={value === s.id} className={`shrink-0 rounded-xl border px-3 py-2 text-left ${value === s.id ? 'border-violet-400/50 bg-violet-500/10' : 'border-white/[.08] hover:border-white/15'}`}><span className="block text-[12.5px] font-semibold text-white">{s.name}</span><span className="block text-[10.5px] text-slate-500">{s.hint}</span></button>)}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      {options.map((s) => (
        <button key={s.id} type="button" onClick={() => onPick(s.id)} aria-pressed={value === s.id}
          className={`rounded-2xl border p-2.5 text-left transition-colors ${value === s.id ? 'border-violet-400/50 bg-violet-500/10' : 'border-white/[.07] bg-white/[.02] hover:border-white/15'}`}>
          <span className="block text-[12.5px] font-semibold text-white">{s.name}</span>
          <span className="block text-[11px] leading-snug text-slate-500">{s.hint}</span>
        </button>
      ))}
    </div>
  );
};
