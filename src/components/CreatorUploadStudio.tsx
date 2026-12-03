import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../services/api';
import { MediaAsset, MEDIA_ACCEPT, listMedia, mediaUrl, prettySize, uploadMediaFile } from '../services/media';
import { AlertCircle, CheckCircle2, CloudUpload, Film, Image as ImageIcon, Loader2, Music2, Play, RefreshCw, ShieldCheck, SlidersHorizontal, Wand2, X } from 'lucide-react';

type Filter = 'all' | 'video' | 'audio' | 'image';

interface Props {
  onEditMedia?: (asset: MediaAsset) => void;
  onAutoEdit?: (asset: MediaAsset) => void;
}

/** The Media Library: the one place to upload, browse and preview private media. */
export const CreatorUploadStudio: React.FC<Props> = ({ onEditMedia, onAutoEdit }) => {
  const input = useRef<HTMLInputElement>(null);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [preview, setPreview] = useState<{ id: string; url: string; contentType: string; name: string } | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);

  const refresh = async () => {
    try { setAssets(await listMedia()); }
    catch (e) { if (e instanceof ApiError && e.status !== 402) setError(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);

  const shown = useMemo(() => assets.filter((a) => filter === 'all' || a.contentType.startsWith(`${filter}/`)), [assets, filter]);
  const counts = useMemo(() => ({
    all: assets.length,
    video: assets.filter((a) => a.contentType.startsWith('video/')).length,
    audio: assets.filter((a) => a.contentType.startsWith('audio/')).length,
    image: assets.filter((a) => a.contentType.startsWith('image/')).length,
  }), [assets]);

  const openPreview = async (asset: MediaAsset) => {
    setPreviewing(asset.id); setError('');
    try { setPreview({ id: asset.id, url: await mediaUrl(asset.id), contentType: asset.contentType, name: asset.name }); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open this file.'); }
    finally { setPreviewing(null); }
  };

  const uploadFiles = async (files: File[]) => {
    if (!files.length || busy) return;
    setError(''); setMessage(''); setProgress(0); setBusy(true);
    const total = Math.max(1, files.reduce((s, f) => s + f.size, 0));
    let done = 0;
    const failed: string[] = [];
    try {
      for (const file of files) {
        try { await uploadMediaFile(file, (pct) => setProgress(Math.round(((done + (file.size * pct) / 100) / total) * 100))); }
        catch (e) { failed.push(`${file.name}: ${e instanceof Error ? e.message : 'upload failed'}`); }
        done += file.size;
      }
      await refresh();
      if (failed.length) setError(`${failed.length} file(s) could not be uploaded. ${failed.slice(0, 2).join(' · ')}`);
      else setMessage(files.length === 1 ? `${files[0].name} is in your library.` : `${files.length} files are in your library.`);
    } finally { setBusy(false); setProgress(0); }
  };

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? (Array.from(e.target.files) as File[]) : [];
    e.target.value = '';
    void uploadFiles(files);
  };

  return (
    <section className="space-y-5">
      <div
        className="ui-dropzone p-6 sm:p-8" data-drag={drag}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void uploadFiles(Array.from(e.dataTransfer.files ?? ([] as unknown as FileList)) as File[]); }}
      >
        <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <span className="grid grid-cols-1 h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/10 bg-white/[.04]"><CloudUpload className="h-6 w-6 text-violet-200" /></span>
            <div>
              <p className="text-base font-semibold text-white">Drop files here, or choose from your device</p>
              <p className="mt-1 text-sm text-slate-400">Video, voice, music and images upload straight to your private storage.</p>
              <p className="mt-2 text-[11.5px] text-slate-500">MP4 · MOV · WebM · MKV · MP3 · WAV · M4A · OGG · FLAC · JPG · PNG · WebP — size limit depends on your plan.</p>
            </div>
          </div>
          <button type="button" disabled={busy} onClick={() => input.current?.click()} className="ui-btn ui-btn-primary shrink-0">
            {busy ? <Loader2 className="animate-spin" /> : <CloudUpload />}{busy ? 'Uploading…' : 'Choose files'}
          </button>
          <input ref={input} type="file" accept={MEDIA_ACCEPT} multiple className="hidden" onChange={onPick} />
        </div>
        {busy && <div className="mt-5" role="status" aria-live="polite"><div className="mb-1.5 flex justify-between text-xs text-slate-300"><span>Uploading securely</span><span className="ui-tabular">{progress}%</span></div><div className="ui-meter"><span style={{ width: `${progress}%` }} /></div></div>}
      </div>

      {message && <p className="flex items-center gap-2 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4 shrink-0" />{message}</p>}
      {error && <p role="alert" className="flex items-center gap-2 text-sm text-rose-300"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p>}

      {preview && (
        <div className="ui-card p-4">
          <div className="mb-3 flex items-center justify-between gap-2"><p className="truncate text-sm font-semibold text-white">{preview.name}</p><button type="button" onClick={() => setPreview(null)} className="ui-icon-btn !h-8 !w-8" aria-label="Close preview"><X className="h-4 w-4" /></button></div>
          {preview.contentType.startsWith('video/') ? <video src={preview.url} controls playsInline className="max-h-[420px] w-full rounded-xl bg-black" /> : preview.contentType.startsWith('audio/') ? <audio src={preview.url} controls className="w-full" /> : <img src={preview.url} alt={preview.name} className="max-h-[420px] max-w-full rounded-xl object-contain" />}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="ui-seg" role="group" aria-label="Filter media">
          {(['all', 'video', 'audio', 'image'] as Filter[]).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'image' ? 'Images' : f[0].toUpperCase() + f.slice(1)} <span className="ml-1 opacity-60 ui-tabular">{counts[f]}</span></button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="ui-chip ui-chip-mint"><ShieldCheck />Private to you</span>
          <button type="button" onClick={() => { setLoading(true); void refresh(); }} disabled={loading} className="ui-btn ui-btn-ghost ui-btn-sm"><RefreshCw className={loading ? 'animate-spin' : ''} />Refresh</button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-[86px] animate-pulse rounded-2xl bg-white/[.03]" />)}</div>
      ) : shown.length ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((asset) => {
            const video = asset.contentType.startsWith('video/');
            const audio = asset.contentType.startsWith('audio/');
            const Icon = video ? Film : audio ? Music2 : ImageIcon;
            return (
              <div key={asset.id} className="ui-card ui-card-interactive flex min-w-0 flex-col gap-3 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/10 ${video ? 'bg-violet-500/10 text-violet-200' : audio ? 'bg-orange-400/10 text-orange-200' : 'bg-emerald-400/10 text-emerald-200'}`}><Icon className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium text-white" title={asset.name}>{asset.name}</p><p className="mt-0.5 text-[11.5px] text-slate-500 ui-tabular">{prettySize(Number(asset.size) || 0)} · {new Date(asset.createdAt).toLocaleDateString()}</p></div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {video && onAutoEdit && <button type="button" onClick={() => onAutoEdit(asset)} className="ui-btn ui-btn-signal ui-btn-sm"><Wand2 />Auto-Edit</button>}
                  {(video || asset.contentType.startsWith('image/')) && onEditMedia && <button type="button" onClick={() => onEditMedia(asset)} className="ui-btn ui-btn-secondary ui-btn-sm"><SlidersHorizontal />Timeline</button>}
                  <button type="button" onClick={() => void openPreview(asset)} disabled={previewing === asset.id} className="ui-btn ui-btn-ghost ui-btn-sm">{previewing === asset.id ? <Loader2 className="animate-spin" /> : <Play />}Preview</button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="ui-card px-6 py-12 text-center">
          <CloudUpload className="mx-auto h-8 w-8 text-slate-600" />
          <p className="mt-3 text-sm font-medium text-slate-300">{assets.length ? 'Nothing matches this filter.' : 'Your library is empty.'}</p>
          <p className="mt-1 text-xs text-slate-500">{assets.length ? 'Try another filter.' : 'Upload your first clip to start editing.'}</p>
        </div>
      )}
    </section>
  );
};
