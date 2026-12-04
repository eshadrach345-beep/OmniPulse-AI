// Footage search tests: Pexels, Pixabay and Openverse answers are mapped, filtered and cached correctly (fetch is mocked).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { loadAutoEdit } from './ae-compile.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const AE = await loadAutoEdit();
const src = (await fs.readFile(new URL('../server/lib/stock.ts', import.meta.url), 'utf8')).replace("from './auto-edit.js'", "from './.tmp-auto-edit.mjs'");
const out = path.resolve('scripts/.tmp-stock.mjs');
await fs.writeFile(out, ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
const S = await import(pathToFileURL(out).href);

const calls = [];
const answers = {
  'api.pexels.com/v1/videos': { videos: [{ id: 11, url: 'https://www.pexels.com/video/11/', image: 'https://images.pexels.com/videos/11/a.jpeg', duration: 14, user: { name: 'Ana', url: 'https://www.pexels.com/@ana' },
    video_files: [{ quality: 'uhd', file_type: 'video/mp4', width: 2160, height: 3840, link: 'https://videos.pexels.com/video-files/11/uhd.mp4' }, { quality: 'hd', file_type: 'video/mp4', width: 720, height: 1280, link: 'https://videos.pexels.com/video-files/11/hd.mp4' }, { quality: 'sd', file_type: 'video/mp4', width: 360, height: 640, link: 'https://videos.pexels.com/video-files/11/sd.mp4' }] },
    { id: 12, image: 'x', duration: 3, user: {}, video_files: [{ file_type: 'video/mp4', width: 720, height: 1280, link: 'https://evil.example.com/v.mp4' }] }] },
  'api.pexels.com/v1/search': { photos: [{ id: 21, width: 3000, height: 4000, url: 'https://www.pexels.com/photo/21/', photographer: 'Ben', photographer_url: 'https://www.pexels.com/@ben', src: { large2x: 'https://images.pexels.com/photos/21/l2.jpeg', medium: 'https://images.pexels.com/photos/21/m.jpeg', large: 'https://images.pexels.com/photos/21/l.jpeg' } }] },
  'pixabay.com/api/videos': { hits: [{ id: 31, pageURL: 'https://pixabay.com/videos/id-31/', duration: 9, user: 'cara', user_id: 7, videos: { large: { url: 'https://cdn.pixabay.com/video/31_large.mp4', width: 1920, height: 1080, thumbnail: 'https://cdn.pixabay.com/video/31_large.jpg' }, medium: { url: 'https://cdn.pixabay.com/video/31_medium.mp4', width: 1280, height: 720, thumbnail: 'https://cdn.pixabay.com/video/31_medium.jpg' }, tiny: { url: 'https://cdn.pixabay.com/video/31_tiny.mp4', width: 640, height: 360, thumbnail: 'https://cdn.pixabay.com/video/31_tiny.jpg' } } }] },
  'pixabay.com/api/?': { hits: [{ id: 41, pageURL: 'https://pixabay.com/photos/41/', largeImageURL: 'https://pixabay.com/get/41_1280.jpg', webformatURL: 'https://pixabay.com/get/41_640.jpg', imageWidth: 4000, imageHeight: 6000, user: 'dan', user_id: 8 }] },
  'api.openverse.org': { results: [{ id: 'ov1', title: 'Lionel Messi at Camp Nou', tags: [{ name: 'football' }], url: 'https://live.staticflickr.com/1/ov1.jpg', thumbnail: 'https://api.openverse.org/v1/images/ov1/thumb/', width: 800, height: 1200, creator: 'Eve', license: 'by', license_version: '2.0', foreign_landing_url: 'https://flickr.com/p/ov1' },
    { id: 'ov2', url: 'https://example.org/ov2.jpg', thumbnail: '', width: 800, height: 1200, creator: 'Mal', license: 'cc0' }] },
};
const ii = (o) => ({ thumburl: o.url.replace('/commons/', '/commons/thumb/') + '/1280px.jpg', thumbwidth: 1280, thumbheight: 853, width: 3000, height: 2000, mime: 'image/jpeg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:x', ...o });
const commonsPhotos = { query: { pages: [
  { pageid: 101, index: 2, title: 'File:Lionel Messi 2018.jpg', imageinfo: [ii({ url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Messi2018.jpg', extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<a href="https://x">Jane Doe</a>' } } })] },
  { pageid: 102, index: 1, title: 'File:FC Barcelona logo.png', imageinfo: [ii({ url: 'https://upload.wikimedia.org/wikipedia/commons/b/bc/logo.png', mime: 'image/png', extmetadata: { LicenseShortName: { value: 'CC BY-SA 3.0' } } })] },
  { pageid: 103, index: 3, title: 'File:Messi gfdl.jpg', imageinfo: [ii({ url: 'https://upload.wikimedia.org/wikipedia/commons/c/cd/gfdl.jpg', extmetadata: { LicenseShortName: { value: 'GFDL' } } })] },
  { pageid: 104, index: 4, title: 'File:Messi Kremlin 2018.jpg', imageinfo: [ii({ url: 'https://upload.wikimedia.org/wikipedia/commons/d/de/kremlin.jpg', extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, Artist: { value: 'Kremlin.ru' }, Categories: { value: 'Lionel Messi|2018 FIFA World Cup' } } })] },
  { pageid: 105, index: 5, title: 'File:Lionel Messi public domain portrait.jpg', imageinfo: [ii({ url: 'https://upload.wikimedia.org/wikipedia/commons/e/ef/pd.jpg', extmetadata: { LicenseShortName: { value: 'Public domain' } } })] },
  { pageid: 106, index: 6, title: 'File:Pink festival fan dance.jpg', imageinfo: [ii({ url: 'https://upload.wikimedia.org/wikipedia/commons/9/9a/fan.jpg', extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, ImageDescription: { value: 'A mesmerizing play of colours at the carnival' } } })] },
  { pageid: 107, index: 7, title: 'File:YouTube comment section (2020).png', imageinfo: [ii({ url: 'https://upload.wikimedia.org/wikipedia/commons/f/fd/yt.png', mime: 'image/png', extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Categories: { value: 'Lionel Messi' } } })] },
] } };
const commonsVideos = { query: { pages: [
  { pageid: 201, index: 1, title: 'File:Messi training.webm', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/f/f0/train.webm', thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f0/train.webm/640px.jpg', width: 1280, height: 720, size: 9e6, duration: 21, mime: 'video/webm', descriptionurl: 'https://commons.wikimedia.org/wiki/File:train.webm', extmetadata: { LicenseShortName: { value: 'CC BY 3.0' }, Artist: { value: 'Club TV' }, Categories: { value: 'Lionel Messi|Training' } } }] },
  { pageid: 203, index: 3, title: 'File:Lionel Messi pronunciation.webm', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/2/23/say.webm', width: 0, height: 0, size: 2e4, duration: 1, mime: 'video/webm', extmetadata: { LicenseShortName: { value: 'CC0' } } }] },
  { pageid: 202, index: 2, title: 'File:Old.ogv', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/1/12/old.ogv', width: 640, height: 480, mime: 'video/ogg', extmetadata: { LicenseShortName: { value: 'Public domain' } } }] },
] } };
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), auth: init?.headers?.Authorization, ua: init?.headers?.['User-Agent'] });
  if (String(url).includes('commons.wikimedia.org')) {
    const body = decodeURIComponent(String(url)).includes('filetype:video') ? commonsVideos : commonsPhotos;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const key = Object.keys(answers).find((k) => String(url).includes(k));
  if (process.env.FAIL_PIXABAY && String(url).includes('pixabay')) return new Response('{}', { status: 429 });
  return new Response(JSON.stringify(key ? answers[key] : {}), { status: 200, headers: { 'content-type': 'application/json' } });
};

try {
  // No keys at all: real archives still give real photos and clips of named subjects.
  delete process.env.PEXELS_API_KEY; delete process.env.PIXABAY_API_KEY;
  const real = await S.searchStock('Lionel Messi', { kind: 'photo', orientation: 'portrait' });
  assert.deepEqual(real.items.filter((m) => m.provider === 'wikimedia').map((m) => m.id), ['wikimedia-101', 'wikimedia-104', 'wikimedia-105'], 'order kept; logos, GFDL-only, screenshots and off-topic results skipped');
  const messi = real.items.find((m) => m.id === 'wikimedia-101');
  assert.equal(messi.credit, 'Jane Doe', 'artist HTML stripped'); assert.equal(messi.license, 'CC BY-SA 4.0'); assert.equal(messi.attribution, true);
  assert.match(messi.src, /^https:\/\/upload\.wikimedia\.org\/.*1280px/, 'a 1280 px rendition, not the 20 MP original');
  assert.equal(real.items.find((m) => m.id === 'wikimedia-105').attribution, false, 'public domain needs no credit');
  assert.ok(calls.some((c) => c.url.includes('commons.wikimedia.org') && /OmniPulse/.test(c.ua || '')), 'Commons asks for an identifying User-Agent');
  assert.ok(real.items.some((m) => m.id === 'openverse-ov1') && !real.items.some((m) => m.id === 'openverse-ov2'), 'Openverse: hosts outside the allow-list are dropped');
  assert.ok(calls.some((c) => /license=cc0,pdm,by,by-sa/.test(c.url)), 'only licences that allow reuse');
  const clips = await S.searchStock('Lionel Messi', { kind: 'video', orientation: 'portrait' });
  assert.deepEqual(clips.items.map((m) => m.id), ['wikimedia-201'], 'only WebM clips with a picture (Ogg and audio-only skipped)');
  // Relevance: the subject must really be there.
  assert.equal(S.relevance('Lionel Messi mesmerizing play', 'Pink festival fan dance, a mesmerizing play of colours'), 0, 'a name in the query must be in the result');
  assert.ok(S.relevance('Lionel Messi free kick', 'Lionel Messi takes a free kick against Iceland') >= 0.5);
  assert.ok(S.relevance('soccer player free kick', 'American football players huddle') < 0.5, 'wrong sport is rejected');
  assert.ok(S.relevance('Camp Nou stadium', 'Camp Nou, Barcelona: the stadium at night') >= 0.5);
  assert.ok(S.relevance('Atlético Madrid', 'Atletico Madrid players') > 0, 'accents do not matter');
  assert.equal(clips.items[0].duration, 21);

  process.env.PEXELS_API_KEY = 'test-key'; process.env.PIXABAY_API_KEY = 'pix-key';
  calls.length = 0;
  const vids = await S.searchStock('Football Stadium!!', { kind: 'video', orientation: 'portrait', wantShort: 720 });
  assert.equal(calls.find((c) => c.url.includes('api.pexels.com')).auth, 'test-key', 'Pexels key sent as Authorization');
  assert.ok(calls.some((c) => /orientation=portrait/.test(c.url)));
  assert.ok(!vids.items.some((m) => m.provider === 'wikimedia'), 'an off-topic archive clip is not offered for "football stadium"');
  const pex = vids.items.find((m) => m.provider === 'pexels');
  assert.equal(pex.src, 'https://videos.pexels.com/video-files/11/hd.mp4', 'right-sized file, never 4K');
  assert.equal(pex.preview, 'https://videos.pexels.com/video-files/11/sd.mp4', 'small file for the in-app preview');
  assert.equal(pex.credit, 'Ana'); assert.equal(pex.attribution, false);
  assert.ok(!vids.items.some((m) => m.id === 'pexels-v-12'), 'a clip on a foreign host is dropped');
  const pix = vids.items.find((m) => m.provider === 'pixabay');
  assert.equal(pix.src, 'https://cdn.pixabay.com/video/31_medium.mp4');
  assert.deepEqual(vids.items.map((m) => m.provider), ['pexels', 'pixabay'], 'providers interleaved');
  // Cached for the day: the same search makes no new requests.
  const before = calls.length;
  await S.searchStock('football stadium', { kind: 'video', orientation: 'portrait', wantShort: 720 });
  assert.equal(calls.length, before, 'second identical search is served from cache');
  // A provider outage only removes that provider.
  process.env.FAIL_PIXABAY = '1';
  const photos = await S.searchStock('city night', { kind: 'photo', orientation: 'portrait' });
  assert.ok(photos.items.some((m) => m.provider === 'pexels') && !photos.items.some((m) => m.provider === 'pixabay'));
  delete process.env.FAIL_PIXABAY;

  // Filling the director's cutaways: named subjects come from the real archive, generic scenes from stock,
  // no clip is used twice, hidden cues are not searched.
  const direction = { ...AE.fallbackDirection([]), visuals: [
    { word: 1, query: 'soccer goal', alt: '', label: '', display: 'auto', kind: 'video', named: false },
    { word: 5, query: 'soccer goal', alt: '', label: '', display: 'auto', kind: 'video', named: false },
    { word: 9, query: 'Lionel Messi', alt: 'soccer player', label: '', display: 'auto', kind: 'photo', named: true },
    { word: 12, query: 'x', alt: '', label: '', display: 'auto', kind: 'video', off: true },
    { word: 14, query: 'Lionel Messi training', alt: 'athlete training', label: '', display: 'auto', kind: 'video', named: true },
  ] };
  const changed = await S.fillVisualMedia(direction, { orientation: 'portrait', wantShort: 720 });
  assert.equal(changed, true);
  const [a, b, c, d, e] = direction.visuals;
  assert.equal(a.media.kind, 'video'); assert.equal(a.media.provider, 'pexels', 'generic scene: stock video');
  assert.ok(b.media && b.media.id !== a.media.id, 'the same clip is not used twice');
  assert.equal(c.media.provider, 'wikimedia', 'named subject: real archive photo'); assert.equal(c.media.kind, 'photo');
  assert.equal(d.media, undefined, 'hidden cues are not searched');
  assert.equal(e.media.provider, 'wikimedia'); assert.equal(e.media.kind, 'video', 'named action: real clip first');
  assert.equal(await S.fillVisualMedia(direction, { orientation: 'portrait', wantShort: 720 }), false, 'nothing left to search');
  console.log('Footage search tests passed.');
} finally {
  await fs.rm(out, { force: true });
  await AE.cleanup();
}
