// Real-footage search for Auto-Edit cutaways.
//
// Only libraries whose licences allow commercial use and editing are searched:
//  - Pexels (videos + photos, Pexels License: free, modification allowed, no attribution required)   PEXELS_API_KEY
//  - Pixabay (videos + photos, Pixabay Content License: same freedoms)                                  PIXABAY_API_KEY
//  - Openverse (photos only, keyless fallback): CC0, public domain and CC BY (credit required, listed for the creator)
// Results are cached for 24 hours (Pixabay asks for this, and it keeps us far below Pexels' hourly limit).

import { cleanQuery, isAllowedMediaUrl, type AeDirection, type AeMedia, type AeVisualCue } from './auto-edit.js';

export type Orientation = 'portrait' | 'landscape' | 'square';
export type StockKind = 'video' | 'photo';
export interface StockResult { items: AeMedia[]; providers: string[]; note: string }
export type StockCache = { get: (key: string) => Promise<AeMedia[] | null>; set: (key: string, items: AeMedia[]) => Promise<void> };

const env = (k: string) => (process.env[k] || '').trim();
export const stockProviders = () => ({ pexels: !!env('PEXELS_API_KEY'), pixabay: !!env('PIXABAY_API_KEY'), openverse: env('OPENVERSE_DISABLED') !== 'true' });

const memory = new Map<string, { at: number; items: AeMedia[] }>();
const DAY = 24 * 3600_000;
async function cached(key: string, cache: StockCache | undefined, load: () => Promise<AeMedia[]>): Promise<AeMedia[]> {
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.items;
  const stored = await cache?.get(key).catch(() => null);
  if (stored) { memory.set(key, { at: Date.now(), items: stored }); return stored; }
  const items = await load();
  memory.set(key, { at: Date.now(), items });
  if (memory.size > 500) memory.delete(memory.keys().next().value as string);
  // Empty answers are not stored, so a quota blip does not hide footage for a whole day.
  if (items.length) await cache?.set(key, items).catch(() => undefined);
  return items;
}

async function getJson(url: string, headers: Record<string, string> = {}, timeoutMs = 7000): Promise<any> {
  const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'OmniPulse-AutoEdit/1.0', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) { const e: any = new Error(`STOCK_HTTP_${r.status}`); e.status = r.status; throw e; }
  return r.json();
}

const short = (w: number, h: number) => Math.min(w || 0, h || 0);
/** Smallest file that is still at least ~90% of the wanted size on its short side (never 4K). */
function pickFile<T extends { width: number; height: number }>(files: T[], wantShort: number): T | null {
  const ok = files.filter((f) => f.width > 0 && f.height > 0 && Math.max(f.width, f.height) <= 2600);
  if (!ok.length) return null;
  const sorted = [...ok].sort((a, b) => short(a.width, a.height) - short(b.width, b.height));
  return sorted.find((f) => short(f.width, f.height) >= wantShort * 0.9) || sorted[sorted.length - 1];
}
const smallest = <T extends { width: number; height: number }>(files: T[]) => [...files].filter((f) => f.width > 0).sort((a, b) => a.width * a.height - b.width * b.height)[0] || null;

// ---------------------------------------------------------------- Pexels
async function pexelsVideos(q: string, o: Orientation, wantShort: number, perPage: number, page: number): Promise<AeMedia[]> {
  const d = await getJson(`https://api.pexels.com/v1/videos/search?query=${encodeURIComponent(q)}&orientation=${o}&per_page=${perPage}&page=${page}&size=medium`, { Authorization: env('PEXELS_API_KEY') });
  return (Array.isArray(d?.videos) ? d.videos : []).map((v: any): AeMedia | null => {
    const files: { width: number; height: number; link: string }[] = (Array.isArray(v?.video_files) ? v.video_files : []).filter((f: any) => /mp4/i.test(String(f?.file_type || '')) && /^https:\/\//.test(String(f?.link || '')))
      .map((f: any) => ({ width: Number(f.width) || 0, height: Number(f.height) || 0, link: String(f.link) }));
    const main = pickFile(files, wantShort), prev = smallest(files);
    if (!main || !isAllowedMediaUrl(main.link)) return null;
    return {
      provider: 'pexels', id: `pexels-v-${v.id}`, kind: 'video', src: main.link, thumb: String(v.image || ''), preview: prev?.link || main.link,
      w: main.width, h: main.height, duration: Number(v.duration) || 0, credit: String(v.user?.name || 'Pexels creator').slice(0, 80), creditUrl: String(v.user?.url || ''),
      pageUrl: String(v.url || ''), license: 'Pexels License', attribution: false,
    };
  }).filter(Boolean) as AeMedia[];
}
async function pexelsPhotos(q: string, o: Orientation, perPage: number, page: number): Promise<AeMedia[]> {
  const d = await getJson(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&orientation=${o}&per_page=${perPage}&page=${page}`, { Authorization: env('PEXELS_API_KEY') });
  return (Array.isArray(d?.photos) ? d.photos : []).map((p: any): AeMedia | null => {
    const src = String(p?.src?.large2x || p?.src?.large || '');
    if (!isAllowedMediaUrl(src)) return null;
    return {
      provider: 'pexels', id: `pexels-p-${p.id}`, kind: 'photo', src, thumb: String(p?.src?.medium || p?.src?.small || src), preview: String(p?.src?.large || src),
      w: Number(p.width) || 0, h: Number(p.height) || 0, duration: 0, credit: String(p.photographer || 'Pexels photographer').slice(0, 80), creditUrl: String(p.photographer_url || ''),
      pageUrl: String(p.url || ''), license: 'Pexels License', attribution: false,
    };
  }).filter(Boolean) as AeMedia[];
}

// ---------------------------------------------------------------- Pixabay
async function pixabayVideos(q: string, wantShort: number, perPage: number, page: number): Promise<AeMedia[]> {
  const d = await getJson(`https://pixabay.com/api/videos/?key=${encodeURIComponent(env('PIXABAY_API_KEY'))}&q=${encodeURIComponent(q.slice(0, 95))}&per_page=${Math.max(3, perPage)}&page=${page}&safesearch=true&video_type=film`);
  return (Array.isArray(d?.hits) ? d.hits : []).map((h: any): AeMedia | null => {
    const sizes: { width: number; height: number; link: string; thumb: string }[] = ['tiny', 'small', 'medium', 'large'].map((k) => h?.videos?.[k]).filter((f: any) => f && /^https:\/\//.test(String(f.url || '')))
      .map((f: any) => ({ width: Number(f.width) || 0, height: Number(f.height) || 0, link: String(f.url), thumb: String(f.thumbnail || '') }));
    const main = pickFile(sizes, wantShort), prev = smallest(sizes);
    if (!main || !isAllowedMediaUrl(main.link)) return null;
    return {
      provider: 'pixabay', id: `pixabay-v-${h.id}`, kind: 'video', src: main.link, thumb: prev?.thumb || main.thumb, preview: prev?.link || main.link,
      w: main.width, h: main.height, duration: Number(h.duration) || 0, credit: String(h.user || 'Pixabay creator').slice(0, 80), creditUrl: h.user && h.user_id ? `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/` : '',
      pageUrl: String(h.pageURL || ''), license: 'Pixabay Content License', attribution: false,
    };
  }).filter(Boolean) as AeMedia[];
}
async function pixabayPhotos(q: string, o: Orientation, perPage: number, page: number): Promise<AeMedia[]> {
  const orientation = o === 'portrait' ? 'vertical' : o === 'landscape' ? 'horizontal' : 'all';
  const d = await getJson(`https://pixabay.com/api/?key=${encodeURIComponent(env('PIXABAY_API_KEY'))}&q=${encodeURIComponent(q.slice(0, 95))}&image_type=photo&orientation=${orientation}&per_page=${Math.max(3, perPage)}&page=${page}&safesearch=true`);
  return (Array.isArray(d?.hits) ? d.hits : []).map((h: any): AeMedia | null => {
    const src = String(h.largeImageURL || h.webformatURL || '');
    if (!isAllowedMediaUrl(src)) return null;
    return {
      provider: 'pixabay', id: `pixabay-p-${h.id}`, kind: 'photo', src, thumb: String(h.webformatURL || h.previewURL || src), preview: String(h.webformatURL || src),
      w: Number(h.imageWidth) || 0, h: Number(h.imageHeight) || 0, duration: 0, credit: String(h.user || 'Pixabay creator').slice(0, 80), creditUrl: h.user && h.user_id ? `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/` : '',
      pageUrl: String(h.pageURL || ''), license: 'Pixabay Content License', attribution: false,
    };
  }).filter(Boolean) as AeMedia[];
}

// ---------------------------------------------------------------- Openverse (no key needed)
async function openversePhotos(q: string, o: Orientation, perPage: number, page: number): Promise<AeMedia[]> {
  const aspect = o === 'portrait' ? 'tall' : o === 'landscape' ? 'wide' : 'square';
  const d = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license=cc0,pdm,by&source=flickr,wikimedia&aspect_ratio=${aspect}&page_size=${Math.min(20, perPage)}&page=${page}&mature=false`);
  return (Array.isArray(d?.results) ? d.results : []).map((r: any): AeMedia | null => {
    const src = String(r.url || '');
    if (!isAllowedMediaUrl(src) || !/\.(jpe?g|png|webp)(\?|$)/i.test(src)) return null;
    const lic = String(r.license || '').toLowerCase();
    const label = lic === 'cc0' ? 'CC0 (public domain)' : lic === 'pdm' ? 'Public domain' : `CC BY ${r.license_version || ''}`.trim();
    return {
      provider: 'openverse', id: `openverse-${r.id}`, kind: 'photo', src, thumb: String(r.thumbnail || src), preview: String(r.thumbnail || src),
      w: Number(r.width) || 0, h: Number(r.height) || 0, duration: 0, credit: String(r.creator || 'Unknown').slice(0, 80), creditUrl: String(r.creator_url || ''),
      pageUrl: String(r.foreign_landing_url || ''), license: label, attribution: lic === 'by',
    };
  }).filter(Boolean) as AeMedia[];
}

/** Searches every configured library for one query. Provider failures (quota, outage) only remove that provider's results. */
export async function searchStock(q: string, opts: { kind: StockKind; orientation: Orientation; wantShort?: number; perPage?: number; page?: number; cache?: StockCache }): Promise<StockResult> {
  const query = cleanQuery(q);
  const have = stockProviders();
  const perPage = Math.min(30, Math.max(4, opts.perPage || 12));
  const page = Math.min(20, Math.max(1, opts.page || 1));
  const want = opts.wantShort || 720;
  if (!query) return { items: [], providers: [], note: 'Type what you want to see.' };
  const jobs: { name: string; run: () => Promise<AeMedia[]> }[] = [];
  const key = (p: string) => `${p}:${opts.kind}:${opts.orientation}:${want >= 1000 ? 'hd' : 'sd'}:${page}:${perPage}:${query.toLowerCase()}`;
  if (opts.kind === 'video') {
    if (have.pexels) jobs.push({ name: 'Pexels', run: () => cached(key('pexels'), opts.cache, () => pexelsVideos(query, opts.orientation, want, perPage, page)) });
    if (have.pixabay) jobs.push({ name: 'Pixabay', run: () => cached(key('pixabay'), opts.cache, () => pixabayVideos(query, want, perPage, page)) });
  } else {
    if (have.pexels) jobs.push({ name: 'Pexels', run: () => cached(key('pexels'), opts.cache, () => pexelsPhotos(query, opts.orientation, perPage, page)) });
    if (have.pixabay) jobs.push({ name: 'Pixabay', run: () => cached(key('pixabay'), opts.cache, () => pixabayPhotos(query, opts.orientation, perPage, page)) });
    if (have.openverse) jobs.push({ name: 'Openverse', run: () => cached(key('openverse'), opts.cache, () => openversePhotos(query, opts.orientation, perPage, page)) });
  }
  if (!jobs.length) {
    return { items: [], providers: [], note: opts.kind === 'video' ? 'Real video footage needs a free Pexels or Pixabay API key on the server (PEXELS_API_KEY or PIXABAY_API_KEY). Photos still work.' : 'No photo library is available right now.' };
  }
  const settled = await Promise.allSettled(jobs.map((j) => j.run()));
  const lists = settled.map((r, i) => {
    if (r.status === 'rejected') console.warn('stock search failed', jobs[i].name, (r.reason as any)?.status || (r.reason as any)?.message);
    return r.status === 'fulfilled' ? r.value : [];
  });
  // Interleave providers so one library does not crowd out the other.
  const items: AeMedia[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < perPage * jobs.length; i++) for (const l of lists) { const m = l[i]; if (m && !seen.has(m.id)) { seen.add(m.id); items.push(m); } }
  const failed = settled.filter((r) => r.status === 'rejected').length;
  return {
    items, providers: jobs.map((j) => j.name),
    note: !items.length ? (failed === jobs.length ? 'The footage libraries are busy right now. Try again in a minute.' : 'Nothing found. Try simpler words, like “city street at night”.')
      : opts.kind === 'video' && !have.pexels && !have.pixabay ? 'Add PEXELS_API_KEY for real video footage.' : '',
  };
}

/** Picks the best result for a cutaway: right shape, long enough, not already used elsewhere in the same video. */
export function chooseMedia(items: AeMedia[], used: Set<string>, minSeconds: number): AeMedia | null {
  const fresh = items.filter((m) => !used.has(m.id));
  return fresh.find((m) => m.kind === 'photo' || m.duration >= minSeconds) || fresh[0] || null;
}

/**
 * Finds footage for every cutaway the director asked for that has not been searched yet. Videos first, photos as a fallback,
 * then the broader backup query. Runs a few searches at a time. Returns true when anything changed.
 */
export async function fillVisualMedia(direction: AeDirection, opts: { orientation: Orientation; wantShort: number; cache?: StockCache; budgetMs?: number }): Promise<boolean> {
  const todo = direction.visuals.map((c, i) => ({ c, i })).filter(({ c }) => c.media === undefined && !c.off && c.query);
  if (!todo.length) return false;
  const used = new Set(direction.visuals.map((c) => c.media?.id).filter(Boolean) as string[]);
  const deadline = Date.now() + (opts.budgetMs ?? 14_000);
  const have = stockProviders();
  const videoOk = have.pexels || have.pixabay;
  const findFor = async (cue: AeVisualCue): Promise<AeMedia | null> => {
    const order: [string, StockKind][] = [];
    const wantPhoto = cue.kind === 'photo' || !videoOk;
    for (const q of [cue.query, cue.alt].filter(Boolean)) {
      if (!wantPhoto) order.push([q, 'video']);
      order.push([q, 'photo']);
    }
    for (const [q, kind] of order) {
      if (Date.now() > deadline) return null;
      const r = await searchStock(q, { kind, orientation: opts.orientation, wantShort: opts.wantShort, perPage: 8, cache: opts.cache }).catch(() => null);
      const pick = r ? chooseMedia(r.items, used, 3) : null;
      if (pick) { used.add(pick.id); return pick; }
    }
    return null;
  };
  let changed = false;
  for (let i = 0; i < todo.length; i += 4) {
    const batch = todo.slice(i, i + 4);
    // Sequential inside a batch would be slower; parallel across cues can rarely pick the same clip twice, which is harmless.
    const results = await Promise.all(batch.map(({ c }) => findFor(c)));
    batch.forEach(({ i: idx }, k) => {
      if (Date.now() > deadline && !results[k]) return; // leave unsearched (undefined) so a later plan call can try again
      direction.visuals[idx] = { ...direction.visuals[idx], media: results[k] };
      changed = true;
    });
    if (Date.now() > deadline) break;
  }
  return changed;
}
