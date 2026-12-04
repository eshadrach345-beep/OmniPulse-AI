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
  'api.openverse.org': { results: [{ id: 'ov1', url: 'https://live.staticflickr.com/1/ov1.jpg', thumbnail: 'https://api.openverse.org/v1/images/ov1/thumb/', width: 800, height: 1200, creator: 'Eve', license: 'by', license_version: '2.0', foreign_landing_url: 'https://flickr.com/p/ov1' },
    { id: 'ov2', url: 'https://example.org/ov2.jpg', thumbnail: '', width: 800, height: 1200, creator: 'Mal', license: 'cc0' }] },
};
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), auth: init?.headers?.Authorization });
  const key = Object.keys(answers).find((k) => String(url).includes(k));
  if (process.env.FAIL_PIXABAY && String(url).includes('pixabay')) return new Response('{}', { status: 429 });
  return new Response(JSON.stringify(key ? answers[key] : {}), { status: 200, headers: { 'content-type': 'application/json' } });
};

try {
  // No keys: videos explain how to enable them; photos come from Openverse only.
  delete process.env.PEXELS_API_KEY; delete process.env.PIXABAY_API_KEY;
  const none = await S.searchStock('football stadium', { kind: 'video', orientation: 'portrait' });
  assert.equal(none.items.length, 0); assert.match(none.note, /PEXELS_API_KEY/);
  const ov = await S.searchStock('football stadium', { kind: 'photo', orientation: 'portrait' });
  assert.deepEqual(ov.items.map((m) => m.id), ['openverse-ov1'], 'hosts outside the allow-list are dropped');
  assert.equal(ov.items[0].attribution, true, 'CC BY needs a credit');
  assert.match(calls.at(-1).url, /license=cc0,pdm,by/, 'only licences that allow commercial use and editing');

  process.env.PEXELS_API_KEY = 'test-key'; process.env.PIXABAY_API_KEY = 'pix-key';
  calls.length = 0;
  const vids = await S.searchStock('Football Stadium!!', { kind: 'video', orientation: 'portrait', wantShort: 720 });
  assert.equal(calls[0].auth, 'test-key', 'Pexels key sent as Authorization');
  assert.ok(calls.some((c) => /orientation=portrait/.test(c.url)));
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

  // Filling the director's cutaways: video first, no clip used twice, unsearched cues stay undefined when out of time.
  const direction = { ...AE.fallbackDirection([]), visuals: [
    { word: 1, query: 'soccer goal', alt: '', label: '', display: 'auto', kind: 'video' },
    { word: 5, query: 'soccer goal', alt: '', label: '', display: 'auto', kind: 'video' },
    { word: 9, query: 'trophy', alt: '', label: '', display: 'auto', kind: 'photo' },
    { word: 12, query: 'x', alt: '', label: '', display: 'auto', kind: 'video', off: true },
  ] };
  const changed = await S.fillVisualMedia(direction, { orientation: 'portrait', wantShort: 720 });
  assert.equal(changed, true);
  const [a, b, c, d] = direction.visuals;
  assert.equal(a.media.kind, 'video');
  assert.ok(b.media && b.media.id !== a.media.id, 'the same clip is not used twice');
  assert.equal(c.media.kind, 'photo', 'photo cues get photos');
  assert.equal(d.media, undefined, 'hidden cues are not searched');
  assert.equal(await S.fillVisualMedia(direction, { orientation: 'portrait', wantShort: 720 }), false, 'nothing left to search');
  console.log('Footage search tests passed.');
} finally {
  await fs.rm(out, { force: true });
  await AE.cleanup();
}
