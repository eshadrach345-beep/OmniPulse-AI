import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = fs.readFileSync(new URL('../server/lib/veo.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const veo = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

assert.equal(veo.veoEndpoint('text'), 'fal-ai/veo3.1/fast');
assert.equal(veo.veoEndpoint('image'), 'fal-ai/veo3.1/fast/image-to-video');
assert.equal(veo.veoEndpoint('reference'), 'fal-ai/veo3.1/fast/reference-to-video');
assert.equal(veo.veoAspect('1:1'), '9:16', 'square renders vertical');
assert.equal(veo.veoAspect('16:9'), '16:9');
assert.equal(veo.veoResolution('480P'), '720p');
assert.equal(veo.veoResolution('1080P'), '1080p');
assert.equal(veo.veoDuration(5), '6s');
assert.equal(veo.veoDuration(10), '8s');
assert.equal(veo.veoDuration(4), '4s');

// The generic engine's speech sentences are removed so Veo hears each line exactly once.
const generic = 'Maya slams the ledger shut. Maya, using the same a warm female voice voice, speaks in English with a furious delivery: "You lied to me." The visible action during this line is Maya pointing. Daniel, using the same a grounded male voice voice, speaks in English with a natural and conversational delivery: "I had no choice." The quoted English lines are the complete spoken performance for this clip and occur once in this order. Each named character delivers their own line while the listener remains silent and reacts physically. Speech ends after the final quoted line, leaving a brief quiet beat. Rain taps the window.';
const stripped = veo.stripSpokenLines(generic);
const narrated = veo.stripSpokenLines('A street at night. The off-screen narrator, using deep and raspy, speaks in English with a calm delivery: "It began here." Wind howls.');
assert.equal(narrated, 'A street at night. Wind howls.');
assert.ok(!stripped.includes('You lied to me'), stripped);
assert.ok(!stripped.includes('I had no choice'), stripped);
assert.ok(stripped.includes('Maya slams the ledger shut.'));
assert.ok(stripped.includes('Rain taps the window.'));

const prompt = veo.buildVeoPrompt({
  prompt: generic,
  mode: 'reference',
  aspect: '9:16',
  references: [{ name: 'Maya', url: 'https://x/maya.jpg' }, { name: 'Daniel', url: 'https://x/dan.jpg' }],
  lines: [{ speaker: 'Maya', text: 'You lied to me.', emotion: 'furious' }, { speaker: 'Daniel', text: 'I had "no" choice.' }],
  characters: [{ name: 'Maya', gender: 'female' }, { name: 'Daniel', gender: 'male', voice: 'a low gravelly male voice' }],
});
assert.equal((prompt.match(/You lied to me/g) || []).length, 1, 'each line appears once');
assert.ok(prompt.includes('Maya (a natural female voice) says with a furious delivery: "You lied to me."'), prompt);
assert.ok(prompt.includes(`Daniel (a low gravelly male voice) says: "I had 'no' choice."`), 'inner quotes cannot break the quoted line');
assert.ok(/image 1 is Maya; image 2 is Daniel/.test(prompt));
assert.ok(/vertical 9:16/.test(prompt));
assert.ok(/No subtitles/.test(prompt));
assert.ok(prompt.length <= veo.VEO_PROMPT_MAX + 50);

const long = veo.buildVeoPrompt({ prompt: 'A long action sentence. '.repeat(500), mode: 'text', lines: [{ speaker: 'Narrator', text: 'Three years later, she came back.' }] });
assert.ok(long.length <= veo.VEO_PROMPT_MAX + 50, 'action is shortened, never the dialogue');
assert.ok(long.includes('An off-screen narrator'), 'narration stays');
assert.ok(long.includes('Three years later, she came back.'));

const free = veo.buildVeoPrompt({ prompt: 'A chef says "taste this" to the camera.', mode: 'text' });
assert.ok(free.includes('"taste this"'), 'free-form prompts keep their own quotes');
assert.ok(!free.includes('No one speaks'), 'no silence instruction is invented for free-form prompts');

const silent = veo.buildVeoPrompt({ prompt: 'She runs through the rain.', mode: 'text', lines: [] });
assert.ok(silent.includes('No one speaks'));

const ref = veo.buildVeoBody({ prompt: 'p', mode: 'reference', aspect: '9:16', resolution: '480P', imageUrls: ['https://a', 'https://b', 'https://c', 'https://d', 'data:x'] });
assert.deepEqual(ref.image_urls, ['https://a', 'https://b', 'https://c']);
assert.equal(ref.duration, '8s');
assert.equal(ref.resolution, '720p');
assert.equal(ref.generate_audio, true);
assert.equal(ref.negative_prompt, undefined, 'reference-to-video does not document negative_prompt');
const img = veo.buildVeoBody({ prompt: 'p', mode: 'image', aspect: '16:9', resolution: '1080P', imageUrl: 'data:image/jpeg;base64,AAA', seed: 7 });
assert.equal(img.image_url, 'data:image/jpeg;base64,AAA');
assert.equal(img.seed, 7);
assert.equal(img.aspect_ratio, '16:9');
assert.ok(String(img.negative_prompt).includes('subtitles'));
assert.throws(() => veo.buildVeoBody({ prompt: 'p', mode: 'image', aspect: '9:16', resolution: '480P' }), /first frame/);
assert.throws(() => veo.buildVeoBody({ prompt: 'p', mode: 'reference', aspect: '9:16', resolution: '480P', imageUrls: [] }), /reference image/);

console.log('Veo prompt and request tests passed.');
