// Auto-Edit tests: cut detection, planning, request guards, subtitle output and a small real FFmpeg render.
// CPU only: no API keys, uploads or network calls.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadAutoEdit } from './ae-compile.mjs';

const AE = await loadAutoEdit();
const W = (w, s, e) => ({ w, s, e });
try {
  // ---- disfluencies
  const words = [W('So', 0.5, 0.7), W('um', 0.8, 1.1), W('I', 1.2, 1.3), W('I', 1.4, 1.5), W('want', 1.55, 1.8), W('to', 1.85, 1.95), W('w-', 2.0, 2.1), W('win', 2.15, 2.5),
    W('I', 2.6, 2.7), W('want', 2.75, 2.95), W('I', 3.0, 3.1), W('want', 3.15, 3.4), W('this', 3.45, 3.7), W('you', 3.9, 4.0), W('know', 4.05, 4.25), W('today', 4.5, 4.9)];
  const marks = AE.detectDisfluencies(words, { fillers: true, stutters: true, aggressive: false });
  assert.equal(marks.get(1), 'filler', 'um is a filler');
  assert.equal(marks.get(2), 'stutter', 'first of a repeated word is cut');
  assert.equal(marks.has(3), false, 'last repeat is kept');
  assert.equal(marks.get(6), 'stutter', 'broken fragment before the word is cut');
  assert.equal(marks.get(8), 'stutter', 'repeated phrase: first copy cut');
  assert.equal(marks.has(13), false, '"you know" is kept unless aggressive');
  const aggressive = AE.detectDisfluencies(words, { fillers: true, stutters: true, aggressive: true });
  assert.equal(aggressive.get(13), 'filler');
  const none = AE.detectDisfluencies(words, { fillers: false, stutters: false, aggressive: false });
  assert.equal(none.size, 0);
  // Numbers repeated on purpose ("one one") are not stutters.
  assert.equal(AE.detectDisfluencies([W('10', 0, 0.2), W('10', 0.3, 0.5)], { fillers: true, stutters: true, aggressive: false }).size, 0);

  // ---- keep ranges
  const probe = { duration: 12, width: 1080, height: 1920, fps: 30, hasAudio: true, hasVideo: true, rotation: 0, videoCodec: 'h264' };
  const speech = [W('hello', 1.0, 1.4), W('um', 1.5, 1.9), W('world', 2.0, 2.4), W('this', 5.0, 5.3), W('is', 5.35, 5.5), W('great', 5.55, 6.0)];
  const kr = AE.buildKeepRanges({ words: speech, silences: [], probe }, new Set([1]), 'tight');
  assert.ok(kr.keep.length >= 3, 'filler and long pause both create cuts');
  assert.ok(kr.keep.every((k) => !(k.s < 1.85 && k.e > 1.55)), 'filler audio is never kept');
  assert.ok(kr.keep[0].s > 0.8, 'leading dead air is removed');
  assert.ok(kr.pauses.length >= 1, 'the 2.6 s pause is reported');
  const noSpeech = AE.buildKeepRanges({ words: [], silences: [{ s: 3, e: 7 }], probe }, new Set(), 'tight');
  assert.ok(noSpeech.keep.length === 2 && noSpeech.keep[0].e < 3.5 && noSpeech.keep[1].s > 6.5, 'without speech only long silences are cut');

  // ---- plan
  const long = [];
  let t = 0.4;
  const script = 'so um today I I want to show you the biggest mistake most creators make and it costs them views wait for it the answer is consistency follow for more'.split(' ');
  for (const w of script) { long.push(W(w, t, t + 0.25)); t += w === 'mistake' ? 2.2 : 0.32; }
  const analysis = { probe: { ...probe, duration: t + 1 }, words: long, silences: [], loudnessI: -22, color: { yavg: 80, ylow: 30, yhigh: 150, uavg: 134, vavg: 126, satavg: 30, samples: 10 }, language: 'en', text: '' };
  const lines = AE.transcriptLines(long);
  const raw = {
    hookTitle: 'The #1 creator mistake #viral', keyPoints: [{ line: 1, phrase: 'biggest mistake', label: 'The mistake' }, { line: 9, phrase: 'nope', label: 'ghost' }],
    emphasis: [{ line: 1, phrase: 'biggest' }, { line: 2, phrase: 'consistency' }],
    suspense: { startLine: 2, startPhrase: 'wait for it', revealLine: 2, revealPhrase: 'consistency', teaser: 'WAIT FOR IT' },
    retakes: [{ fromLine: 1, fromPhrase: 'so', toLine: 2, toPhrase: 'more', reason: 'everything' }], cta: 'Follow for more',
  };
  assert.ok(lines.length >= 1);
  const direction = AE.sanitizeDirection(raw, long);
  assert.equal(direction.hookTitle, 'The #1 creator mistake', 'numbers survive, hashtags do not');
  assert.equal(direction.keyPoints.length, 1, 'phrases that are not in the transcript are dropped');
  assert.equal(direction.retakes.length, 0, 'a "retake" that would delete the whole video is refused');
  assert.ok(direction.suspense && direction.suspense.revealWord > direction.suspense.startWord);
  const plan = AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis, settings: AE.DEFAULT_AE_SETTINGS, direction, partSeconds: 4 });
  const frameSum = plan.segments.reduce((a, s) => a + s.n, 0);
  assert.equal(frameSum, plan.frames);
  assert.equal(plan.parts[0].f0, 0);
  assert.equal(plan.parts[plan.parts.length - 1].f1, plan.frames);
  for (let i = 1; i < plan.parts.length; i++) assert.equal(plan.parts[i].f0, plan.parts[i - 1].f1, 'parts are contiguous');
  assert.ok(plan.stats.fillers >= 1 && plan.stats.stutters >= 1 && plan.stats.secondsRemoved > 1);
  assert.ok(plan.segments.some((s) => s.zoom > 1), 'jump cuts get a punch-in');
  assert.ok(plan.captions.every((c) => c.s >= 0 && c.e <= plan.frames / 30 + 1e-6 && c.e > c.s));
  assert.ok(!plan.captions.some((c) => c.t.toLowerCase() === 'um'), 'cut words never appear in captions');
  assert.ok(plan.fx.some((f) => f.kind === 'suspense') && plan.fx.some((f) => f.kind === 'reveal'));
  const cta = plan.overlays.find((o) => o.kind === 'cta');
  const reveal = plan.fx.find((f) => f.kind === 'reveal');
  if (cta && reveal) assert.ok(cta.s >= reveal.e, 'CTA never covers the reveal');
  assert.ok(plan.grade.gamma > 1, 'dark footage is lifted');
  assert.ok(plan.grade.b < 0, 'a blue cast is pulled back');
  assert.ok(plan.gainDb > 0, 'quiet voice is raised');

  // ---- request guards
  const roundTrip = AE.sanitizePlan(JSON.parse(JSON.stringify(plan)));
  assert.equal(roundTrip.frames, plan.frames);
  assert.throws(() => AE.sanitizePlan({ ...plan, jobId: '../../etc' }), /PLAN_INVALID/);
  assert.throws(() => AE.sanitizePlan({ ...plan, parts: [{ f0: 0, f1: 3 }] }), /PLAN_INVALID/, 'parts must cover the whole film');
  assert.throws(() => AE.sanitizePlan({ ...plan, parts: [{ f0: 0, f1: plan.frames }].concat([]), segments: [{ s: 0, n: 30 * 3600 * 2, zoom: 1 }] }), /PLAN_INVALID/);
  const hostile = AE.sanitizePlan({ ...plan, segments: plan.segments.map((s) => ({ ...s, zoom: 99 })), overlays: [{ kind: 'hook', text: '{\\p1}m 0 0 l 9999 9999', s: 0, e: 2 }], settings: { ...plan.settings, accent: "red';rm" } });
  assert.ok(hostile.segments.every((s) => s.zoom <= 1.3));
  assert.equal(hostile.settings.accent, AE.DEFAULT_AE_SETTINGS.accent);
  const ass = AE.buildAss(hostile, hostile.parts[0]);
  assert.ok(!ass.includes('{\\p1}m 0 0 l 9999'), 'override tags in user text are neutralised');
  assert.match(ass, /Style: Cap,Montserrat Black/);
  assert.equal(AE.sanitizeSettings({ pace: 'warp', look: 'cinematic' }).pace, 'tight');
  assert.equal(AE.sanitizeSettings({ look: 'cinematic' }).look, 'cinematic');
  const stored = AE.sanitizeStoredDirection({ ...direction, emphasis: [1, 99999, -3] }, long.length);
  assert.deepEqual(stored.emphasis, [1]);

  // ---- FFmpeg command
  const cmd = AE.buildPartCommand(roundTrip, 0, 'https://blob.example/video.mp4?sig=1', { ass: '/tmp/x/part-0.ass', fontsDir: '/var/task/server/assets/fonts', output: '/tmp/x/part-0.mov' });
  const fc = cmd.args[cmd.args.indexOf('-filter_complex') + 1];
  assert.ok(cmd.args.includes(String(roundTrip.parts[0].f1 - roundTrip.parts[0].f0)), 'exact frame count is enforced');
  assert.match(fc, /concat=n=\d+:v=1:a=1/);
  assert.match(fc, /atrim=end_sample=\d+\[aout\]/);
  assert.throws(() => AE.buildPartCommand(roundTrip, 0, 'x', { ass: "/tmp/a'b.ass", fontsDir: '/f', output: '/o.mov' }), /UNSAFE_PATH/);
  // Preview sample: small, browser-playable MP4 of one window of the edit.
  const small540 = AE.scalePlan({ ...roundTrip, width: 1080, height: 1920 }, 540);
  assert.deepEqual([small540.width, small540.height], [540, 960]);
  assert.equal(AE.scalePlan({ ...roundTrip, width: 480, height: 480 }, 540).width, 480, 'never upscales');
  const win = AE.withSinglePart(roundTrip, 15, 15 + 240);
  assert.deepEqual(win.parts, [{ f0: 15, f1: Math.min(roundTrip.frames, 255) }]);
  assert.deepEqual(AE.withSinglePart(roundTrip, roundTrip.frames + 50, roundTrip.frames + 90).parts.length, 1, 'clamped inside the edit');
  const pv = AE.buildPartCommand(win, 0, 'https://blob.example/video.mp4?sig=1', { ass: '/tmp/x/p.ass', fontsDir: '/f', output: '/tmp/x/p.mp4' }, { preview: true });
  assert.ok(pv.args.includes('libx264') && pv.args.includes('aac') && pv.args.includes('+faststart'), 'preview is H.264/AAC MP4');
  assert.ok(!pv.args.includes('pcm_s16le'), 'preview has no PCM audio');

  // ---- probe parsing
  const probeText = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'in.mov':\n  Duration: 00:01:02.50, start: 0.000000, bitrate: 9000 kb/s\n  Stream #0:0[0x1](und): Video: hevc (Main) (hvc1 / 0x31637668), yuv420p(tv, bt709), 3840x2160, 8000 kb/s, 29.97 fps, 29.97 tbr, 600 tbn (default)\n    Side data:\n      displaymatrix: rotation of -90.00 degrees\n  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 128 kb/s (default)`;
  const parsed = AE.parseProbe(probeText);
  assert.deepEqual([parsed.duration, parsed.width, parsed.height, parsed.fps, parsed.rotation, parsed.hasAudio, parsed.videoCodec], [62.5, 3840, 2160, 29.97, 270, true, 'hevc']);
  assert.deepEqual(AE.outputSize(parsed, 'original'), { width: 1080, height: 1920 }, 'rotated phone footage stays vertical');
  assert.ok(AE.partSecondsFor(parsed) <= 4, '4K HEVC renders in small parts');
  assert.equal(parsed.hdr, false);
  const hdrProbe = AE.parseProbe(probeText.replace('yuv420p(tv, bt709)', 'yuv420p10le(tv, bt2020nc/bt2020/arib-std-b67, progressive)'));
  assert.equal(hdrProbe.hdr, true, 'HLG phone footage is detected');
  assert.ok(AE.partSecondsFor(hdrProbe) < AE.partSecondsFor(parsed) + 1e-9);
  assert.deepEqual(AE.parseSilences('[silencedetect @ 0x1] silence_start: 1.5\n[silencedetect @ 0x1] silence_end: 3.25 | silence_duration: 1.75'), [{ s: 1.5, e: 3.25 }]);
  assert.equal(AE.parseLoudness('  Integrated loudness:\n    I:         -19.4 LUFS\n'), -19.4);

  // ---- real-footage cutaways: placement, labels, guards
  const media = (id, kind = 'video', duration = 12) => ({ provider: 'pexels', id, kind, src: `https://videos.pexels.com/video-files/${id}.mp4`, thumb: '', preview: '', w: 720, h: 1280, duration, credit: 'Tester', creditUrl: '', pageUrl: '', license: 'Pexels License', attribution: false });
  // A longer talk (about 30 s) so the rhythm has room: hook, several ideas, suspense, call to action.
  const talk = [];
  let tt = 0.3;
  const talkScript = ('so um today I want to show you the biggest mistake most creators make every single day on their phone ' +
    'and it quietly costs them views and money because people scroll away in seconds when nothing changes on screen ' +
    'here is what the best editors do instead they change the picture every few seconds wait for it the answer is consistency follow for more').split(' ');
  for (const w of talkScript) { talk.push(W(w, tt, tt + 0.3)); tt += 0.42; }
  const talkAnalysis = { ...analysis, probe: { ...probe, duration: tt + 1 }, words: talk };
  const wi = (word) => talk.findIndex((x) => x.w === word);
  const talkDirection = { ...direction, suspense: { startWord: wi('wait'), revealWord: wi('consistency'), teaser: 'WAIT FOR IT' }, retakes: [], emphasis: [] };
  const withVisuals = { ...talkDirection, keyPoints: [{ word: wi('scroll'), label: 'People scroll away' }], visuals: [
    { word: 0, query: 'too early', alt: '', label: '', display: 'auto', kind: 'video', media: media('a') },
    { word: wi('phone'), query: 'phone screen', alt: '', label: '', display: 'auto', kind: 'video', media: media('b') },
    { word: wi('scroll'), query: 'scrolling phone', alt: '', label: '', display: 'split', kind: 'video', media: media('c') },
    { word: wi('editors'), query: 'video editor at work', alt: '', label: 'Do this instead', display: 'card', kind: 'photo', media: media('d', 'photo', 0) },
    { word: wi('answer'), query: 'reveal', alt: '', label: '', display: 'full', kind: 'video', media: media('e') },
    { word: wi('more'), query: 'end', alt: '', label: '', display: 'full', kind: 'video', media: null },
    { word: wi('phone') + 1, query: 'too close', alt: '', label: '', display: 'full', kind: 'video', media: media('g') },
  ], corrections: [] };
  const vPlan = AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis: talkAnalysis, settings: { ...AE.DEFAULT_AE_SETTINGS, style: 'business' }, direction: withVisuals, partSeconds: 4 });
  const vDur = vPlan.frames / 30;
  assert.ok(vPlan.visuals.length >= 3, `cutaways with footage are placed (${vPlan.visuals.length})`);
  assert.ok(vPlan.visuals.every((v) => v.s >= 3), 'never inside the hook');
  assert.ok(!vPlan.visuals.some((v) => v.cue === 0), 'a cue in the first seconds is skipped');
  assert.ok(!vPlan.visuals.some((v) => v.cue === 5), 'a cue without footage is skipped');
  assert.ok(!vPlan.visuals.some((v) => v.cue === 6), 'a cue too close to the previous cutaway is skipped');
  assert.ok(!vPlan.visuals.some((v) => v.cue === 4), 'a cue inside the suspense build is skipped');
  const vReveal = vPlan.fx.find((f) => f.kind === 'reveal'); const vSus = vPlan.fx.find((f) => f.kind === 'suspense');
  if (vReveal && vSus) assert.ok(vPlan.visuals.every((v) => v.e <= vSus.s + 1e-6 || v.s >= vReveal.e), 'cutaways stay off the suspense build and reveal');
  for (let i = 1; i < vPlan.visuals.length; i++) assert.ok(vPlan.visuals[i].s >= vPlan.visuals[i - 1].e, 'cutaways never overlap');
  const vCta = vPlan.overlays.find((o) => o.kind === 'cta');
  if (vCta) assert.ok(vPlan.visuals.every((v) => v.e <= vCta.s + 1e-6), 'the call to action stays clear');
  const split = vPlan.visuals.find((v) => v.cue === 2);
  assert.ok(split, 'the split cue is placed');
  assert.equal(split.display, 'split', 'a chosen display is kept');
  assert.equal(split.label, 'People scroll away', 'the callout becomes the cutaway title');
  assert.equal(vPlan.visuals.find((v) => v.cue === 3)?.label, 'Do this instead', 'a cutaway keeps its own title');
  assert.ok(!vPlan.overlays.some((o) => o.kind === 'point'), 'no second text box');
  assert.ok(vPlan.fx.some((f) => f.kind === 'whoosh' && f.s > 2), 'full cutaways get a whoosh');
  assert.equal(AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis: talkAnalysis, settings: { ...AE.DEFAULT_AE_SETTINGS, broll: 'off' }, direction: withVisuals, partSeconds: 4 }).visuals.length, 0, 'B-roll off means none');
  const userCue = { ...withVisuals, visuals: [{ word: 0, query: '', alt: '', label: '', display: 'pip', kind: 'video', media: media('u'), user: true }] };
  assert.equal(AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis: talkAnalysis, settings: AE.DEFAULT_AE_SETTINGS, direction: userCue, partSeconds: 4 }).visuals.length, 1, 'a cutaway the creator added is always kept');
  const heavyCount = AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis: talkAnalysis, settings: { ...AE.DEFAULT_AE_SETTINGS, broll: 'heavy' }, direction: withVisuals, partSeconds: 4 }).visuals.length;
  const lightCount = AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis: talkAnalysis, settings: { ...AE.DEFAULT_AE_SETTINGS, broll: 'light' }, direction: withVisuals, partSeconds: 4 }).visuals.length;
  assert.ok(heavyCount >= lightCount, 'heavy B-roll adds at least as many cutaways as light');
  const vTrip = AE.sanitizePlan(JSON.parse(JSON.stringify(vPlan)));
  assert.equal(vTrip.visuals.length, vPlan.visuals.length, 'cutaways survive the round trip');
  const evil = AE.sanitizePlan({ ...JSON.parse(JSON.stringify(vPlan)), visuals: [{ ...vPlan.visuals[0], media: { ...vPlan.visuals[0].media, src: 'https://169.254.169.254/latest' } }, { ...vPlan.visuals[0], media: { ...vPlan.visuals[0].media, src: 'file:///etc/passwd' } }] });
  assert.equal(evil.visuals.length, 0, 'footage only from the stock libraries or the creator uploads');
  assert.ok(AE.sanitizeMedia({ provider: 'library', src: 'asset:med_abc123', kind: 'photo' }), 'own uploads are allowed');
  assert.equal(AE.sanitizeMedia({ provider: 'library', src: 'asset:../x' }), null);
  const vAss = AE.buildAss(vPlan, { f0: 0, f1: vPlan.frames });
  assert.match(vAss, /People scroll away/, 'cutaway titles are drawn');
  const vPartIdx = vPlan.parts.findIndex((p) => vPlan.visuals.some((v) => v.s < p.f1 / 30 && v.e > p.f0 / 30));
  const vCmd = AE.buildPartCommand(vPlan, vPartIdx, 'https://blob.example/v.mp4', { ass: '/tmp/x/p.ass', fontsDir: '/f', output: '/tmp/x/p.mov' });
  assert.ok(vCmd.args.some((a) => /videos\.pexels\.com/.test(a)), 'a part fetches its cutaway footage');
  assert.ok(!AE.buildPartCommand(vPlan, vPartIdx, 'x', { ass: '/tmp/x/p.ass', fontsDir: '/f', output: '/tmp/x/p.mov' }, { skipVisuals: true }).args.some((a) => /pexels/.test(a)), 'cutaways can be skipped');
  // A cutaway that only grazes a part edge adds no input, and every overlay refers to an input that exists.
  for (let pi = 0; pi < vPlan.parts.length; pi++) {
    const edge = { ...vPlan, visuals: [{ ...vPlan.visuals[0], s: vPlan.parts[pi].f0 / 30 - 2, e: vPlan.parts[pi].f0 / 30 + 0.02 }, ...vPlan.visuals] };
    const c = AE.buildPartCommand(edge, pi, 'x', { ass: '/tmp/x/p.ass', fontsDir: '/f', output: '/tmp/x/p.mov' });
    const inputs = c.args.filter((_, i) => c.args[i - 1] === '-i').length;
    const refs = [...c.args[c.args.indexOf('-filter_complex') + 1].matchAll(/\[(\d+):v:0\]/g)].map((m) => Number(m[1]));
    assert.ok(refs.every((r) => r < inputs), `part ${pi}: overlay inputs line up`);
  }
  // A landscape photo in a vertical frame is shown whole over a blurred fill, and CC footage carries an on-screen credit.
  const landscape = { ...vPlan.visuals[0], display: 'full', media: { ...vPlan.visuals[0].media, kind: 'photo', w: 1600, h: 900, attribution: true, credit: 'Jane Doe', license: 'CC BY-SA 4.0' } };
  const lPlan = { ...vPlan, visuals: [landscape] };
  const lPart = lPlan.parts.findIndex((p) => landscape.s < p.f1 / 30 && landscape.e > p.f0 / 30);
  const lCmd = AE.buildPartCommand(lPlan, lPart, 'x', { ass: '/tmp/x/p.ass', fontsDir: '/f', output: '/tmp/x/p.mov' });
  assert.match(lCmd.args[lCmd.args.indexOf('-filter_complex') + 1], /boxblur/, 'blurred fill behind a landscape photo');
  assert.match(lCmd.ass, /Style: Credit/); assert.match(lCmd.ass, /Photo: Jane Doe · CC BY-SA 4\.0/, 'credit on screen');
  const pd = { ...lPlan, visuals: [{ ...landscape, media: { ...landscape.media, attribution: false, w: 720, h: 1280 } }] };
  const pdCmd = AE.buildPartCommand(pd, lPart, 'x', { ass: '/tmp/x/p.ass', fontsDir: '/f', output: '/tmp/x/p.mov' });
  assert.ok(!/boxblur/.test(pdCmd.args[pdCmd.args.indexOf('-filter_complex') + 1]) && !/Photo: /.test(pdCmd.ass), 'same-shape public-domain photo: full bleed, no credit');
  assert.ok(AE.sanitizeMedia({ provider: 'wikimedia', src: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/x.jpg', kind: 'photo' }), 'Wikimedia footage is allowed');

  // Speaker moves down for split and (vertical) card, captions go to the seam meanwhile; archive downloads identify us.
  const cardV = { ...vPlan.visuals[0], display: 'card' };
  const cPlan = { ...vPlan, visuals: [cardV] };
  const cPart = cPlan.parts.findIndex((p) => cardV.s < p.f1 / 30 && cardV.e > p.f0 / 30);
  const cCmd = AE.buildPartCommand(cPlan, cPart, 'x', { ass: '/tmp/x/p.ass', fontsDir: '/f', output: '/tmp/x/p.mov' });
  assert.match(cCmd.args[cCmd.args.indexOf('-filter_complex') + 1], /crop=\d+:\d+:0:\d+\[sp0\]/, 'card: the speaker moves to the lower half');
  assert.ok(cCmd.args.includes('-user_agent'), 'footage downloads send an identifying User-Agent');
  const seamY = Math.round(cPlan.height * 0.5);
  if (cPlan.captions.some((c) => c.s >= cardV.s && c.s < cardV.e)) assert.ok(cCmd.ass.includes(`\\an5\\pos(${Math.round(cPlan.width / 2)},${seamY})`), 'captions sit on the seam while the face is lower');
  const pinSrc = `pin:autoedit/usr_1/${'a'.repeat(24)}/media-${'b'.repeat(24)}.jpg`;
  assert.ok(AE.sanitizeMedia({ provider: 'wikimedia', kind: 'photo', src: pinSrc }), 'a pinned copy in the job folder is accepted');
  assert.equal(AE.sanitizeMedia({ provider: 'wikimedia', kind: 'photo', src: 'pin:../../etc/passwd' }), null);

  // AI direction: visuals and corrections are validated against the transcript.
  const dir2 = AE.sanitizeDirection({ ...raw, niche: 'sports', visuals: [{ line: 1, phrase: 'biggest mistake', query: 'Lionel Messi!!! <script>', display: 'warp', kind: 'gif' }, { line: 1, phrase: 'not here', query: 'x' }], corrections: [{ from: 'costs', to: 'boosts' }, { from: 'absent', to: 'x' }, { from: 'two words', to: 'y' }] }, long);
  assert.equal(dir2.visuals.length, 1); assert.equal(dir2.visuals[0].display, 'auto'); assert.equal(dir2.visuals[0].kind, 'video'); assert.ok(!/[<>!]/.test(dir2.visuals[0].query));
  assert.deepEqual(dir2.corrections, [{ from: 'costs', to: 'boosts' }], 'only single words that are in the transcript');
  assert.equal(dir2.niche, 'sports');
  const fixed = AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis, settings: AE.DEFAULT_AE_SETTINGS, direction: { ...dir2, retakes: [] }, partSeconds: 4 });
  assert.ok(fixed.captions.some((c) => c.t === 'boosts') && !fixed.captions.some((c) => c.t === 'costs'), 'misheard words are fixed in the captions');
  assert.equal(AE.correctWord('Mercy,', new Map([['mercy', 'messi']])), 'Messi,', 'case and punctuation are kept');
  assert.equal(AE.correctWord('MERCY', new Map([['mercy', 'Messi']])), 'MESSI');
  // Small sources are lifted to 720p so text is crisp.
  const lifted = AE.outputSize({ ...probe, width: 464, height: 832 }, 'original');
  assert.ok(Math.min(lifted.width, lifted.height) >= 720 && lifted.width % 2 === 0 && lifted.height % 2 === 0, `464x832 → ${lifted.width}x${lifted.height}`);

  // ---- real render (tiny, fast)
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'omnipulse-ae-test-'));
  try {
    const src = path.join(work, 'src.mp4');
    const vol = long.map((x) => `between(t,${x.s.toFixed(2)},${x.e.toFixed(2)})`).join('+');
    const made = await AE.runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=s=288x512:r=30:d=${analysis.probe.duration.toFixed(2)}`,
      '-f', 'lavfi', '-i', `aevalsrc='0.3*sin(2*PI*200*t)*gt(${vol},0)':s=48000:d=${analysis.probe.duration.toFixed(2)}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src], 60000);
    assert.equal(made.code, 0, made.stderr);
    const realProbe = await AE.probeMedia(src);
    assert.ok(realProbe.hasAudio && realProbe.width === 288);
    const an = await AE.analyzeMedia(src, realProbe, work);
    assert.ok(an.speechFile && an.color && an.silences.length > 0);
    const small = AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis: { ...analysis, probe: realProbe, silences: an.silences, color: an.color, loudnessI: an.loudnessI }, settings: { ...AE.DEFAULT_AE_SETTINGS, format: '1:1' }, direction, partSeconds: 3 });
    const tiny = AE.sanitizePlan({ ...JSON.parse(JSON.stringify(small)), width: 240, height: 240 });
    const files = [];
    for (let i = 0; i < tiny.parts.length; i++) files.push((await AE.renderPart(tiny, i, src, work, path.resolve('server/assets/fonts'), 60000)).file);
    const out = path.join(work, 'final.mp4');
    // Parts are joined straight from (signed) HTTPS URLs in production: serve them over HTTP here.
    const http = await import('node:http');
    const { createReadStream } = await import('node:fs');
    const server = http.createServer((req, res) => { const f = path.join(work, path.basename(req.url || '')); createReadStream(f).on('error', () => { res.statusCode = 404; res.end(); }).pipe(res); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try { await AE.concatParts(files.map((f) => `http://127.0.0.1:${port}/${path.basename(f)}`), out, work, 'Test'); }
    finally { server.close(); }
    const final = await AE.probeMedia(out);
    assert.ok(Math.abs(final.duration - tiny.frames / 30) < 0.08, `final length ${final.duration} matches the plan ${tiny.frames / 30}`);
    assert.ok(final.hasAudio && final.width === 240 && final.height === 240);
    // HDR source: tone-mapped render still produces the exact frame count.
    const hdrSrc = path.join(work, 'hdr.mp4');
    const hdrMade = await AE.runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=192x320:r=30:d=3', '-f', 'lavfi', '-i', 'sine=f=300:d=3', '-pix_fmt', 'yuv420p10le', '-c:v', 'libx265', '-x265-params', 'log-level=error', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-c:a', 'aac', '-shortest', hdrSrc], 60000);
    assert.equal(hdrMade.code, 0, hdrMade.stderr);
    const hdrInfo = await AE.probeMedia(hdrSrc);
    assert.equal(hdrInfo.hdr, true);
    const hdrPlan = AE.sanitizePlan({ ...JSON.parse(JSON.stringify(AE.planAutoEdit({ jobId: 'abcdef0123456789abcd', assetId: 'med_1', analysis: { probe: hdrInfo, words: [], silences: [], loudnessI: null, color: null, language: '', text: '' }, settings: AE.DEFAULT_AE_SETTINGS, direction: AE.fallbackDirection([]), partSeconds: 3 }))), width: 192, height: 320 });
    const hdrOut = await AE.renderPart(hdrPlan, 0, hdrSrc, work, path.resolve('server/assets/fonts'), 60000);
    const hdrRendered = await AE.probeMedia(hdrOut.file);
    assert.ok(Math.abs(hdrRendered.duration - hdrOut.frames / 30) < 0.08 && !hdrRendered.hdr, 'HDR footage renders to SDR with the planned length');
    // Preview sample renders as a playable MP4.
    const sample = await AE.renderPart(AE.withSinglePart(AE.scalePlan(tiny, 160), 0, 60), 0, src, work, path.resolve('server/assets/fonts'), 60000, { preview: true });
    assert.match(sample.file, /\.mp4$/);
    const sampleInfo = await AE.probeMedia(sample.file);
    assert.ok(sampleInfo.hasAudio && sampleInfo.videoCodec === 'h264' && Math.abs(sampleInfo.duration - 2) < 0.1, 'preview sample is a 2 s H.264 clip');

    // Cutaways render for real: a red photo and a blue clip, in every display style, fetched through the resolver.
    const photo = path.join(work, 'red.jpg'), clip = path.join(work, 'blue.mp4');
    assert.equal((await AE.runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=640x480', '-frames:v', '1', photo], 30000)).code, 0);
    assert.equal((await AE.runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=360x640:r=30:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', clip], 30000)).code, 0);
    const vert = AE.sanitizePlan({ ...JSON.parse(JSON.stringify(small)), width: 180, height: 320 });
    const D = vert.frames / 30;
    const m = (id, kind) => ({ provider: 'pexels', id, kind, src: `https://images.pexels.com/${id}`, thumb: '', preview: '', w: 0, h: 0, duration: kind === 'video' ? 2 : 0, credit: '', creditUrl: '', pageUrl: '', license: '', attribution: false });
    const slots = ['full', 'split', 'card', 'pip', 'flash'];
    vert.visuals = slots.map((display, i) => ({ s: 0.4 + i * (D - 0.8) / 5, e: 0.4 + i * (D - 0.8) / 5 + (display === 'flash' ? 0.5 : 1.2), display, label: display === 'flash' ? '' : 'Title', media: m(`v${i}`, i % 2 ? 'video' : 'photo'), cue: i, start: 0 }))
      .filter((v) => v.e < D - 0.1);
    // The full-screen slot uses a landscape photo, so it renders whole over a blurred fill.
    vert.visuals = vert.visuals.map((v) => (v.display === 'full' ? { ...v, media: { ...v.media, w: 640, h: 480 } } : v));
    const resolve = (mm) => (mm.kind === 'photo' ? photo : clip);
    const vfiles = [];
    for (let i = 0; i < vert.parts.length; i++) {
      const r = await AE.renderPart(vert, i, src, work, path.resolve('server/assets/fonts'), 60000, { media: resolve });
      assert.ok(!r.droppedVisuals, `part ${i} rendered with its cutaways`);
      vfiles.push(r.file);
    }
    const vfinal = path.join(work, 'visuals.mp4');
    await AE.concatParts(vfiles, vfinal, work, 'cutaways');
    const pixel = async (t, x, y) => {
      const out = path.join(work, `px-${t}-${x}-${y}.rgb`);
      const r = await AE.runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-ss', t.toFixed(3), '-i', vfinal, '-frames:v', '1', '-vf', `crop=8:8:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', out], 30000);
      assert.equal(r.code, 0, r.stderr);
      return [...(await fs.readFile(out))];
    };
    const full = vert.visuals.find((v) => v.display === 'full');
    const [r1, g1, b1] = await pixel(full.s + 0.6, 86, 250);
    assert.ok(r1 > 150 && g1 < 90 && b1 < 90, `full cutaway shows the photo (got ${r1},${g1},${b1})`);
    const sp = vert.visuals.find((v) => v.display === 'split');
    if (sp) { const [r2, g2, b2] = await pixel(sp.s + 0.6, 86, 110); assert.ok(b2 > 150 && r2 < 90, `split screen: footage in the top half (got ${r2},${g2},${b2})`); }
    const [r3, g3, b3] = await pixel(D - 0.05, 86, 40);
    assert.ok(!(r3 > 150 && g3 < 90 && b3 < 90) && !(b3 > 150 && r3 < 90), 'the speaker is back after the cutaways');
    // A cutaway that cannot be fetched does not sink the part.
    const broken = { ...vert, visuals: [{ ...vert.visuals[0], media: m('missing', 'photo') }] };
    const rb = await AE.renderPart(broken, 0, src, work, path.resolve('server/assets/fonts'), 60000, { media: () => path.join(work, 'nope.jpg') });
    assert.ok(rb.droppedVisuals && rb.file, 'missing footage: the part renders without it');
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
  console.log('Auto-Edit planning, guards, subtitles and render tests passed.');
} finally {
  await AE.cleanup();
}
