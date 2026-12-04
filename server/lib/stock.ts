// Real-footage search for Auto-Edit cutaways.
//
// Only sources whose licences allow reuse in a commercial, edited video are searched:
//  - Wikimedia Commons (no key): real photos and clips of named people, teams, places, objects and events,
//    under CC0 / public domain / CC BY / CC BY-SA. Credit is required for BY and BY-SA: it is shown on screen
//    and added to the post caption.
//  - Openverse (no key): Creative Commons photos from Flickr and Wikimedia (CC0, PD, CC BY, CC BY-SA).
//  - Pexels / Pixabay (optional keys): generic stock video and photos (no credit required).
// Match footage and news photos from broadcasters, leagues or agencies are never fetched: they are not licensed for reuse.
// Results are cached for 24 hours (Pixabay asks for this, and it keeps us far below Pexels' hourly limit).

import { cleanQuery, isAllowedMediaUrl, type AeDirection, type AeMedia, type AeVisualCue } from './auto-edit.js';

export type Orientation = 'portrait' | 'landscape' | 'square';
export type StockKind = 'video' | 'photo';
export interface StockResult { items: AeMedia[]; providers: string[]; note: string }
export type StockCache = { get: (key: string) => Promise<AeMedia[] | null>; set: (key: string, items: AeMedia[]) => Promise<void> };

const env = (k: string) => (process.env[k] || '').trim();
export const stockProviders = () => ({ pexels: !!env('PEXELS_API_KEY'), pixabay: !!env('PIXABAY_API_KEY'), openverse: env('OPENVERSE_DISABLED') !== 'true', wikimedia: env('WIKIMEDIA_DISABLED') !== 'true' });
const UA = 'OmniPulse-AutoEdit/1.0 (https://omnipulseai.us.ci; support@omnipulseai.us.ci)';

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
  const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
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
  const d = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license=cc0,pdm,by,by-sa&source=flickr,wikimedia&aspect_ratio=${aspect}&page_size=${Math.min(20, perPage)}&page=${page}&mature=false`);
  return (Array.isArray(d?.results) ? d.results : []).map((r: any): AeMedia | null => {
    const src = String(r.url || '');
    if (!isAllowedMediaUrl(src) || !/\.(jpe?g|png|webp)(\?|$)/i.test(src)) return null;
    const about = [r.title, ...(Array.isArray(r.tags) ? r.tags.map((t: any) => t?.name) : [])].filter(Boolean).join(' ');
    if (NOT_FOOTAGE.test(String(r.title || '')) || !relevant(q, about)) return null;
    const lic = String(r.license || '').toLowerCase();
    const label = lic === 'cc0' ? 'CC0 (public domain)' : lic === 'pdm' ? 'Public domain' : `${lic === 'by-sa' ? 'CC BY-SA' : 'CC BY'} ${r.license_version || ''}`.trim();
    return {
      provider: 'openverse', id: `openverse-${r.id}`, kind: 'photo', src, thumb: String(r.thumbnail || src), preview: String(r.thumbnail || src),
      w: Number(r.width) || 0, h: Number(r.height) || 0, duration: 0, credit: String(r.creator || 'Unknown').slice(0, 80), creditUrl: String(r.creator_url || ''),
      pageUrl: String(r.foreign_landing_url || ''), license: label, attribution: lic === 'by' || lic === 'by-sa',
    };
  }).filter(Boolean) as AeMedia[];
}

// ---------------------------------------------------------------- relevance
// Archive search engines match any word anywhere in a long description, which is how a "Messi mesmerizing play"
// search can return a festival fan or a police dog. A result is kept only when its title, description or
// categories actually contain the subject: every name in the query, and most of the other words.
const STOP = new Set(['the', 'and', 'with', 'for', 'from', 'into', 'onto', 'over', 'his', 'her', 'their', 'its', 'this', 'that', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'by', 'up', 'out', 'very', 'most', 'best', 'great', 'amazing', 'moment', 'scene', 'shot', 'photo', 'video', 'clip', 'footage', 'image', 'picture']);
const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function relevance(query: string, haystack: string): number {
  const words = query.split(/\s+/).filter(Boolean);
  const hay = ` ${fold(haystack).replace(/[^a-z0-9]+/g, ' ')} `;
  const names = words.filter((w) => /^\p{Lu}/u.test(w) && w.length > 1).map(fold);
  const rest = words.filter((w) => !/^\p{Lu}/u.test(w)).map(fold).filter((w) => w.length > 2 && !STOP.has(w));
  const has = (w: string) => hay.includes(` ${w} `) || hay.includes(` ${w.replace(/s$/, '')} `) || hay.includes(` ${w}s `);
  if (names.some((n) => !has(n.replace(/[^a-z0-9]/g, '')))) return 0;
  if (!rest.length) return names.length ? 1 : 0;
  return rest.filter(has).length / rest.length;
}
const relevant = (query: string, hay: string) => relevance(query, hay) >= 0.5;

// ---------------------------------------------------------------- Wikimedia Commons (no key needed)
const stripHtml = (v: unknown) => String(v || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
/** Logos, crests, flags, maps and diagrams are not footage (and logos are trademarks). */
const NOT_FOOTAGE = /logo|crest|badge|emblem|coat of arms|flag of|map of|locator|signature|icon|diagram|chart|graph|svg|kit\b|uniform template|autograph|screenshot|screen shot|youtube|tweet|comment section|user interface|\bui\b|stamp|coin|banknote|poster|cover art|album/i;
async function commonsSearch(q: string, kind: StockKind, perPage: number, page: number): Promise<AeMedia[]> {
  const filter = kind === 'photo' ? 'filetype:bitmap' : 'filetype:video';
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrnamespace: '6', gsrsearch: `${q} ${filter}`,
    gsrlimit: String(Math.min(30, perPage * 2)), gsroffset: String((page - 1) * perPage * 2), prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata', iiurlwidth: kind === 'photo' ? '1280' : '640',
    iiextmetadatafilter: 'LicenseShortName|Artist|Credit|AttributionRequired|ImageDescription|ObjectName|Categories', origin: '*',
  });
  const d = await getJson(`https://commons.wikimedia.org/w/api.php?${params}`, {}, 8000);
  const pages: any[] = Array.isArray(d?.query?.pages) ? [...d.query.pages].sort((a, b) => (a.index || 0) - (b.index || 0)) : [];
  const out: AeMedia[] = [];
  for (const p of pages) {
    const ii = p?.imageinfo?.[0];
    const title = String(p?.title || '');
    if (!ii || NOT_FOOTAGE.test(title)) continue;
    const mime = String(ii.mime || '');
    if (kind === 'photo' && !/^image\/(jpeg|png|webp)$/.test(mime)) continue;
    if (kind === 'video' && !/^video\/webm$/.test(mime)) continue; // WebM plays in browsers and in the renderer
    if (kind === 'video' && (Number(ii.size) > 300 * 1024 ** 2 || !(Number(ii.width) > 0) || !(Number(ii.duration) >= 2))) continue; // audio-only WebM has no picture
    const about = [title.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, ''), stripHtml(ii.extmetadata?.ObjectName?.value), stripHtml(ii.extmetadata?.ImageDescription?.value).slice(0, 600), stripHtml(ii.extmetadata?.Categories?.value)].join(' ');
    if (!relevant(q, about)) continue;
    if (kind === 'photo' && (Number(ii.width) < 640 || Number(ii.height) < 480)) continue;
    const lic = stripHtml(ii.extmetadata?.LicenseShortName?.value);
    const pd = /public domain|^pd\b|^pd-|cc0|no restrictions/i.test(lic);
    if (!pd && !/^cc[ -]by(-sa)?([ -]\d|$)/i.test(lic)) continue; // GFDL-only and unclear licences are skipped
    const src = kind === 'photo' ? String(ii.thumburl || ii.url || '') : String(ii.url || '');
    if (!isAllowedMediaUrl(src)) continue;
    const artist = stripHtml(ii.extmetadata?.Artist?.value) || stripHtml(ii.extmetadata?.Credit?.value) || 'Wikimedia Commons contributor';
    out.push({
      provider: 'wikimedia', id: `wikimedia-${p.pageid}`, kind, src, thumb: String(ii.thumburl || ''), preview: kind === 'photo' ? String(ii.thumburl || src) : src,
      w: Number(kind === 'photo' ? ii.thumbwidth || ii.width : ii.width) || 0, h: Number(kind === 'photo' ? ii.thumbheight || ii.height : ii.height) || 0,
      duration: Number(ii.duration) || 0, credit: artist.slice(0, 80), creditUrl: '', pageUrl: String(ii.descriptionurl || ''), license: lic.slice(0, 40) || 'Public domain', attribution: !pd,
    });
    if (out.length >= perPage) break;
  }
  return out;
}

/** Searches every configured library for one query. Provider failures (quota, outage) only remove that provider's results. */
export async function searchStock(q: string, opts: { kind: StockKind; orientation: Orientation; wantShort?: number; perPage?: number; page?: number; cache?: StockCache; sources?: ('wikimedia' | 'openverse' | 'pexels' | 'pixabay')[] }): Promise<StockResult> {
  const query = cleanQuery(q);
  const have = stockProviders();
  const perPage = Math.min(30, Math.max(4, opts.perPage || 12));
  const page = Math.min(20, Math.max(1, opts.page || 1));
  const want = opts.wantShort || 720;
  if (!query) return { items: [], providers: [], note: 'Type what you want to see.' };
  const jobs: { name: string; run: () => Promise<AeMedia[]> }[] = [];
  const key = (p: string) => `${p}:${opts.kind}:${opts.orientation}:${want >= 1000 ? 'hd' : 'sd'}:${page}:${perPage}:${query.toLowerCase()}`;
  // Real archives first (they hold the actual people, places and events), then generic stock when a key is set.
  const only = opts.sources;
  const use = (name: 'wikimedia' | 'openverse' | 'pexels' | 'pixabay') => have[name] && (!only || only.includes(name));
  if (opts.kind === 'video') {
    if (use('wikimedia')) jobs.push({ name: 'Wikimedia Commons', run: () => cached(key('wikimedia'), opts.cache, () => commonsSearch(query, 'video', perPage, page)) });
    if (use('pexels')) jobs.push({ name: 'Pexels', run: () => cached(key('pexels'), opts.cache, () => pexelsVideos(query, opts.orientation, want, perPage, page)) });
    if (use('pixabay')) jobs.push({ name: 'Pixabay', run: () => cached(key('pixabay'), opts.cache, () => pixabayVideos(query, want, perPage, page)) });
  } else {
    if (use('wikimedia')) jobs.push({ name: 'Wikimedia Commons', run: () => cached(key('wikimedia'), opts.cache, () => commonsSearch(query, 'photo', perPage, page)) });
    if (use('openverse')) jobs.push({ name: 'Openverse', run: () => cached(key('openverse'), opts.cache, () => openversePhotos(query, opts.orientation, perPage, page)) });
    if (use('pexels')) jobs.push({ name: 'Pexels', run: () => cached(key('pexels'), opts.cache, () => pexelsPhotos(query, opts.orientation, perPage, page)) });
    if (use('pixabay')) jobs.push({ name: 'Pixabay', run: () => cached(key('pixabay'), opts.cache, () => pixabayPhotos(query, opts.orientation, perPage, page)) });
  }
  if (!jobs.length) return { items: [], providers: [], note: 'No footage library is available right now.' };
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
    note: !items.length ? (failed === jobs.length ? 'The footage libraries are busy right now. Try again in a minute.'
      : opts.kind === 'video' ? 'No free-to-use clips of this. Try Photos (real photos are far more common), or upload your own clip.' : 'Nothing found. Try the full name, or simpler words.') : '',
  };
}

/** Picks the best result for a cutaway: right shape, long enough, not already used elsewhere in the same video. */
export function chooseMedia(items: AeMedia[], used: Set<string>, minSeconds: number): AeMedia | null {
  const fresh = items.filter((m) => !used.has(m.id));
  return fresh.find((m) => m.kind === 'photo' || m.duration === 0 || m.duration >= minSeconds) || fresh[0] || null;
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
  const stockOk = have.pexels || have.pixabay;
  const findFor = async (cue: AeVisualCue): Promise<AeMedia | null> => {
    // Named subjects (a real person, team, place, event): real archive photos and clips first.
    // Generic scenes: stock video when a key is set, then real archive footage.
    const named = cue.named ?? /\s\p{Lu}|^\p{Lu}\p{Ll}+\s\p{Lu}/u.test(cue.query);
    type Step = [string, StockKind, ('wikimedia' | 'openverse' | 'pexels' | 'pixabay')[]];
    const order: Step[] = [];
    const q = cue.query, alt = cue.alt;
    if (named) {
      // The full phrase first ("Lionel Messi World Cup trophy"), then just the name ("Lionel Messi"): a real photo of
      // the subject beats a generic scene.
      const names: string[] = Array.from(q.match(/\p{Lu}[\p{L}'.-]*(?:\s+\p{Lu}[\p{L}'.-]*)*/gu) ?? []);
      const name = names.sort((a, b) => b.length - a.length)[0] || '';
      if (cue.kind !== 'photo') order.push([q, 'video', ['wikimedia']]);
      order.push([q, 'photo', ['wikimedia', 'openverse']]);
      if (name && name !== q) order.push([name, 'photo', ['wikimedia', 'openverse']]);
      const person = name.split(/\s+/).slice(0, 2).join(' ');
      if (person && person !== name && person !== q) order.push([person, 'photo', ['wikimedia', 'openverse']]);
      if (alt && stockOk && cue.kind !== 'photo') order.push([alt, 'video', ['pexels', 'pixabay']]);
      if (alt) order.push([alt, 'photo', ['wikimedia', 'openverse', 'pexels', 'pixabay']]);
    } else {
      for (const x of [q, alt].filter(Boolean)) {
        if (stockOk && cue.kind !== 'photo') order.push([x, 'video', ['pexels', 'pixabay']]);
        order.push([x, 'photo', ['wikimedia', 'openverse', 'pexels', 'pixabay']]);
      }
    }
    for (const [query, kind, sources] of order) {
      if (Date.now() > deadline) return null;
      const r = await searchStock(query, { kind, orientation: opts.orientation, wantShort: opts.wantShort, perPage: 8, cache: opts.cache, sources }).catch(() => null);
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
