/**
 * Veo 3.1 Fast (fal.ai) helpers for DramaBox-style short drama: real-looking actors who speak their lines
 * with lip-synced native audio. Everything here is pure so it can be tested without calling fal.ai.
 *
 * fal endpoints:
 *   fal-ai/veo3.1/fast                     text-to-video
 *   fal-ai/veo3.1/fast/image-to-video      starts from one frame (continuations, opening frames)
 *   fal-ai/veo3.1/fast/reference-to-video  keeps the faces in the cast/location reference images
 * Clips are 4, 6 or 8 seconds, 16:9 or 9:16, 720p/1080p. Price: $0.15 per second with audio.
 */

export type VeoMode = 'text' | 'image' | 'reference';
export const VEO_CLIP_SECONDS = 8;
export const VEO_PROMPT_MAX = 3600;

export interface VeoLine { speaker: string; text: string; emotion?: string }
export interface VeoCharacter { name: string; gender?: string; voice?: string }
export interface VeoReference { name: string; url: string }

export function veoEndpoint(mode: VeoMode): string {
  if (mode === 'image') return 'fal-ai/veo3.1/fast/image-to-video';
  if (mode === 'reference') return 'fal-ai/veo3.1/fast/reference-to-video';
  return 'fal-ai/veo3.1/fast';
}

/** Veo renders only 16:9 or 9:16. Square requests are rendered vertical, the format short-drama apps use. */
export function veoAspect(aspect: string): '9:16' | '16:9' {
  return aspect === '16:9' ? '16:9' : '9:16';
}

/** Plan resolutions map onto Veo's two tiers (same price per second). */
export function veoResolution(resolution: string): '720p' | '1080p' {
  return String(resolution).toUpperCase() === '1080P' ? '1080p' : '720p';
}

export function veoDuration(seconds: number): '4s' | '6s' | '8s' {
  if (seconds <= 4) return '4s';
  if (seconds <= 6) return '6s';
  return '8s';
}

const clean = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const stop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  return (stop > max * 0.6 ? slice.slice(0, stop + 1) : slice).trim();
}

/**
 * Removes the generic engine's speech instructions from a render prompt, so Veo hears each line exactly once
 * (from the dialogue block this module writes) instead of twice.
 */
export function stripSpokenLines(prompt: string): string {
  return String(prompt || '')
    .replace(/(?:The off-screen narrator|[A-Z][\w'-]*(?: [A-Z][\w'-]*){0,3}), using [^"]{0,180}? speaks in English with an? [^"]{0,80}? delivery: "[^"]*"\.?(?: The visible action during this line is [^.]*\.)?/g, '')
    .replace(/The quoted English lines are the complete spoken performance for this clip[^.]*\.(?: Each named character delivers their own line[^.]*\.)?(?: Speech ends after the final quoted line[^.]*\.)?/g, '')
    .replace(/The picture remains a silent performance while\s+The narrator stays off-screen\./g, 'The picture remains a silent performance.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function voiceFor(speaker: string, characters: VeoCharacter[]): string {
  const c = characters.find((x) => x.name.toLowerCase() === speaker.toLowerCase());
  if (c?.voice) return c.voice;
  return c?.gender === 'female' ? 'a natural female voice' : 'a natural male voice';
}

/** One Veo dialogue block. Quoted speech is what Veo lip-syncs; the narrator is a voice-over. */
export function veoDialogue(lines: VeoLine[], characters: VeoCharacter[]): string {
  const spoken = lines.filter((l) => clean(l.text, 400));
  if (!spoken.length) return 'No one speaks in this shot; the story is told through performance, natural sound and a soft score.';
  const said = spoken.map((l) => {
    const words = clean(l.text, 400).replace(/"/g, "'");
    const how = clean(l.emotion, 40).replace(/[.\s]+$/, '');
    if (l.speaker.toLowerCase() === 'narrator') return `An off-screen narrator (${voiceFor('narrator', characters)}) says${how ? ` in a ${how} tone` : ''}: "${words}"`;
    return `${clean(l.speaker, 40)} (${voiceFor(l.speaker, characters)}) says${how ? ` with a ${how} delivery` : ''}: "${words}"`;
  });
  return `Dialogue, spoken aloud in English in this exact order, each line once, with accurate lip sync on the speaking actor: ${said.join(' Then ')}. Lines are delivered at a natural, brisk conversational pace and finish inside the ${VEO_CLIP_SECONDS}-second shot. Listeners stay silent and react with their eyes and posture.`;
}

/** Builds the full Veo prompt: style, reference/continuation guidance, the scene's action, then the dialogue and sound. */
export function buildVeoPrompt(o: {
  prompt: string;
  lines?: VeoLine[];
  characters?: VeoCharacter[];
  mode: VeoMode;
  references?: VeoReference[];
  aspect?: string;
  commercial?: boolean;
}): string {
  const vertical = veoAspect(o.aspect || '9:16') === '9:16';
  const style = o.commercial
    ? `Premium photorealistic ${vertical ? 'vertical 9:16' : 'widescreen 16:9'} brand commercial with real people, polished cinematic lighting and product-accurate detail.`
    : `Photorealistic live-action ${vertical ? 'vertical 9:16' : 'widescreen 16:9'} short drama in the style of premium mobile series apps: real actors with natural skin texture, expressive emotional performances, cinematic lighting, shallow depth of field, film-grade colour.`;
  const refs = (o.references || []).filter((r) => r.name && r.url);
  const guide = o.mode === 'reference' && refs.length
    ? `Reference images: ${refs.map((r, i) => `image ${i + 1} is ${clean(r.name, 90)}`).join('; ')}. Keep these exact faces, hair, wardrobe and set design; do not recast or redesign them.`
    : o.mode === 'image'
      ? 'Begin on the supplied first frame and keep the same people, faces, wardrobe, props and location lighting.'
      : '';
  const sound = 'Native audio: realistic voices, room tone and action foley; any score stays soft beneath the voices. No subtitles, captions, on-screen text, logos or watermarks.';
  // Without structured lines (a free-form prompt) the creator's own words, quotes included, are kept as written.
  const dialogue = o.lines ? veoDialogue(o.lines, o.characters || []) : '';
  const fixed = [style, guide].filter(Boolean).join(' ');
  const budget = Math.max(400, VEO_PROMPT_MAX - fixed.length - dialogue.length - sound.length - 4);
  const action = cut(o.lines ? stripSpokenLines(o.prompt) : String(o.prompt || '').trim(), budget);
  return [fixed, action, dialogue, sound].filter(Boolean).join(' ');
}

/** Request body for the selected Veo endpoint. Only fields each endpoint documents are sent. */
export function buildVeoBody(o: {
  prompt: string;
  mode: VeoMode;
  aspect: string;
  resolution: string;
  seconds?: number;
  imageUrl?: string;
  imageUrls?: string[];
  seed?: number;
  audio?: boolean;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    prompt: o.prompt,
    aspect_ratio: veoAspect(o.aspect),
    duration: veoDuration(o.seconds ?? VEO_CLIP_SECONDS),
    resolution: veoResolution(o.resolution),
    generate_audio: o.audio !== false,
    auto_fix: true,
  };
  if (o.mode === 'image') {
    if (!o.imageUrl) throw new Error('Veo image-to-video needs a first frame.');
    body.image_url = o.imageUrl;
  }
  if (o.mode === 'reference') {
    const urls = (o.imageUrls || []).filter((u) => /^https:\/\//i.test(String(u))).slice(0, 3);
    if (!urls.length) throw new Error('Veo reference-to-video needs at least one reference image.');
    body.image_urls = urls;
  }
  if (o.mode !== 'reference') {
    body.negative_prompt = 'subtitles, captions, on-screen text, watermark, logo, distorted face, extra fingers, duplicated person, cartoon, CGI look';
    if (Number.isInteger(o.seed)) body.seed = o.seed;
  }
  return body;
}
