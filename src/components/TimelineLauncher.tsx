import React, { useEffect, useState } from 'react';
import { ArrowRight, Film, FolderOpen, Image as ImageIcon, Layers3, Loader2, SlidersHorizontal, Wand2 } from 'lucide-react';
import { MediaAsset, listMedia, prettySize } from '../services/media';

export type LibraryAsset = MediaAsset;

/** Start screen of the Timeline Editor: pick a clip to open. Uploading and managing files stays in the Media Library. */
export const TimelineLauncher: React.FC<{ onOpen: (asset: LibraryAsset) => void; onGoToLibrary: () => void; onAutoEdit: (asset: LibraryAsset) => void }> = ({ onOpen, onGoToLibrary, onAutoEdit }) => {
  const [assets, setAssets] = useState<LibraryAsset[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { listMedia().then((a) => setAssets(a.filter((x) => x.contentType.startsWith('video/') || x.contentType.startsWith('image/')))).catch((e) => { setAssets([]); setError(e instanceof Error ? e.message : 'Could not load your library.'); }); }, []);

  return (
    <div className="space-y-6">
      <div className="ui-hero p-6 sm:p-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)] lg:items-end">
          <div>
            <p className="ui-eyebrow">Edit · Timeline Editor</p>
            <h1 className="mt-3 text-[30px] sm:text-[40px] font-semibold leading-[1.04] text-white">Every frame, <span className="ui-serif ui-grad-text">exactly where you want it.</span></h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300">Multi-track layers, overlays, text, captions and sound with split, trim and reorder. Use it for hands-on finishing — or let Auto-Edit do the first cut and refine it here.</p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[{ icon: Layers3, label: 'Layers' }, { icon: SlidersHorizontal, label: 'Precision' }, { icon: Film, label: 'MP4 export' }].map((x) => (
              <div key={x.label} className="ui-well py-4"><x.icon className="mx-auto h-5 w-5 text-violet-200" /><p className="mt-2 text-[11.5px] font-medium text-slate-300">{x.label}</p></div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-white">Open a clip</h2><p className="text-sm text-slate-400">Videos and images from your Media Library.</p></div>
        <button type="button" onClick={onGoToLibrary} className="ui-btn ui-btn-secondary ui-btn-sm"><FolderOpen />Upload in Media Library</button>
      </div>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {assets === null ? (
        <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />Loading your clips…</div>
      ) : assets.length ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {assets.map((asset) => {
            const video = asset.contentType.startsWith('video/');
            const Icon = video ? Film : ImageIcon;
            return (
              <div key={asset.id} className="ui-card ui-card-interactive flex items-center gap-3 p-4">
                <span className="grid grid-cols-1 h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-violet-500/10 text-violet-200"><Icon className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium text-white">{asset.name}</p><p className="text-[11.5px] text-slate-500">{prettySize(asset.size)} · {new Date(asset.createdAt).toLocaleDateString()}</p></div>
                <div className="flex shrink-0 gap-1.5">
                  {video && <button type="button" onClick={() => onAutoEdit(asset)} className="ui-icon-btn !h-8 !w-8" title="Auto-Edit this video" aria-label={`Auto-Edit ${asset.name}`}><Wand2 className="h-4 w-4 text-amber-200" /></button>}
                  <button type="button" onClick={() => onOpen(asset)} className="ui-btn ui-btn-primary ui-btn-sm">Open<ArrowRight /></button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="ui-card px-6 py-12 text-center">
          <Film className="mx-auto h-8 w-8 text-slate-600" />
          <p className="mt-3 text-sm font-medium text-slate-300">No clips yet</p>
          <p className="mt-1 text-xs text-slate-500">Upload footage in the Media Library, then open it here.</p>
          <button type="button" onClick={onGoToLibrary} className="mt-4 ui-btn ui-btn-primary ui-btn-sm"><FolderOpen />Go to Media Library</button>
        </div>
      )}
    </div>
  );
};
