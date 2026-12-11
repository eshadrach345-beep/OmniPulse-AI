// Builds the text sent to the video model for each 10 second clip of a scene. It lives in its own file so that a scene can be rebuilt
// after the person has edited its script, in exactly the same way as when the script was first written.
import { GENRES, INTENSITIES, PART_SECONDS } from './prompts.js';

export const RENDER_PROMPT_MAX = 2380;

export type SceneLine = { speaker: string; text: string; half: 1 | 2; emotion?: string; doing?: string };
export type Presentation = 'movie' | 'dialogue' | 'narrated' | 'shortdrama';

const cut = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/**
 * Convert the silent two-shot coverage prompts into one chronological prose prompt.
 * LTX-2.5 performs its cuts from the prompt itself; no extra generation or API request is made.
 */
export function toNativeMultiShotPrompt(shots: { prompt: string; duration: number }[]): string {
  const valid = shots
    .filter((shot) => shot && String(shot.prompt || '').trim() && Number.isFinite(shot.duration) && shot.duration > 0)
    .slice(0, 4);
  if (!valid.length) return '';
  const globalRule = /^Vertical 9:16 premium live-action short drama\.\s*Preserve the same actors, faces, wardrobe, props, set geometry, light direction and screen direction across both shots\.\s*/i;
  const prose = valid.map((shot, index) => {
    const description = String(shot.prompt)
      .replace(globalRule, '')
      .replace(/^Continue from the exact action and body positions in Shot 1\.\s*/i, '')
      .replace(/\b(?:First|Second) shot:\s*/i, '')
      .trim();
    const duration = Math.max(1, Math.round(shot.duration));
    return index === 0
      ? `The opening shot lasts about ${duration} seconds. ${description}`
      : `A hard cut transitions to the next shot, which lasts about ${duration} seconds. ${description}`;
  });
  return prose.join(' ') + ' Keep the same named cast, exact faces, hair, wardrobe, props, location geometry, light direction and screen direction consistent across every cut.';
}

/**
 * LTX cannot really cut between shots. Asked to "hard cut" inside one render it improvises its own
 * cuts, repeats close-ups of the same prop and lets faces drift. This builds ONE continuous take that
 * walks through the same beats in order, which keeps cast, location and props stable.
 */
export function toContinuousTakePrompt(shots: { prompt: string; duration: number }[]): string {
  const valid = shots
    .filter((shot) => shot && String(shot.prompt || '').trim() && Number.isFinite(shot.duration) && shot.duration > 0)
    .slice(0, 4);
  if (!valid.length) return '';
  const globalRule = /^Vertical 9:16 premium live-action short drama\.\s*Preserve the same actors, faces, wardrobe, props, set geometry, light direction and screen direction across both shots\.\s*/i;
  const ordinals = ['First', 'Next', 'Then', 'Finally'];
  const beats = valid.map((shot, index) => {
    const description = String(shot.prompt)
      .replace(globalRule, '')
      .replace(/^Continue from the exact action and body positions in Shot 1\.\s*/i, '')
      .replace(/\b(?:First|Second) shot:\s*/i, '')
      .trim();
    const duration = Math.max(1, Math.round(shot.duration));
    return `${ordinals[index] || 'Then'}, for about ${duration} seconds: ${description}`;
  });
  return 'ONE CONTINUOUS TAKE with no cuts. A single unbroken camera movement follows the same actors in the same location through these beats in order. '
    + beats.join(' ')
    + ' Every beat shows new action. Never repeat a framing, a close-up or an object insert that already appeared. Keep every actor’s face, hair, wardrobe, props, location geometry and light direction identical from the first frame to the last.';
}

/** `single_take` (default) avoids repeated clips and identity drift on DeAPI; `prose` restores the old hard-cut prose. */
export function toDeapiShotPrompt(shots: { prompt: string; duration: number }[], mode?: string): string {
  return String(mode || '').trim().toLowerCase() === 'prose' ? toNativeMultiShotPrompt(shots) : toContinuousTakePrompt(shots);
}


/**
 * DeAPI's current video endpoints accept one first-frame image, not a set of cast
 * reference images. Preserve the saved cast descriptions as explicit text guidance
 * instead of silently dropping them when the DeAPI provider is selected.
 */
export function addDeapiCastNotes(
  prompt: string,
  multiPrompt: { prompt: string; duration: number }[] | undefined,
  cast: { name: string; description?: string }[],
): { prompt: string; multiPrompt?: { prompt: string; duration: number }[] } {
  const notes = cast
    .filter((c) => String(c.name || '').trim() && String(c.description || '').trim())
    .slice(0, 4)
    .map((c) => `${cut(c.name, 40)}: ${cut(c.description, 220)}`);
  if (!notes.length) return { prompt, multiPrompt };
  const lock = `ESTABLISHED CAST APPEARANCE NOTES (text guidance only; no extra image inputs): ${notes.join(' | ')}. These describe the existing named characters, not additional people. Keep their faces, hair, skin tone, build and wardrobe consistent; do not reinterpret or recast them.`;
  return {
    prompt: `${lock} ${prompt}`,
    multiPrompt: multiPrompt?.map((shot) => ({ ...shot, prompt: `${lock} ${shot.prompt}` })),
  };
}


/**
 * Split a commercial clip into two independently directed five-second shots.
 * A real supplied brand/product image anchors the subject while the prompts vary camera coverage.
 */
export function buildCommercialShotPrompts(input: {
  visual: string;
  action?: string;
  cameraMotion?: string;
  spokenLines?: { speaker?: string; text: string }[];
}): { prompt: string; duration: number }[] {
  const visual = cut(input.visual, 1050);
  const action = cut(input.action, 420);
  const motion = cut(input.cameraMotion, 180) || 'a slow, controlled camera move';
  const lines = (input.spokenLines || []).filter((line) => String(line.text || '').trim());
  const split = Math.ceil(lines.length / 2);
  const voice = (slice: { speaker?: string; text: string }[]) => slice.map((line) =>
    String(line.speaker || '').toLowerCase() === 'narrator'
      ? `The off-screen narrator says exactly once: "${cut(line.text, 220)}".`
      : `${cut(line.speaker, 40)} says exactly once: "${cut(line.text, 220)}".`
  ).join(' ');
  const shared = [
    visual,
    action,
    'Keep the exact supplied product, package, device silhouette, materials, proportions and brand colors unchanged.',
    'One clear subject, stable physical geometry, realistic movement, consistent lighting and perspective.',
    'No generated logos, readable lettering, captions, watermarks, screen-within-screen, phone status bars or collage.',
    'Avoid hand close-ups, crowds, duplicate people, extra fingers, fused hands, warped faces, ghosting, melting and morphing.',
  ].filter(Boolean).join(' ');
  const firstVoice = voice(lines.slice(0, split));
  const secondVoice = voice(lines.slice(split));
  return [
    {
      prompt: `Opening five-second commercial shot. ${shared} Use a clean medium-wide hero composition to establish the product and context; ${motion}. Keep the product fully recognizable. ${firstVoice}`,
      duration: 5,
    },
    {
      prompt: `Hard cut to a distinct five-second three-quarter product-detail shot. ${shared} Show a meaningful visual detail or benefit without zooming into hands or tiny screen text; use a smooth controlled lateral move. Maintain the exact same product identity, location and lighting. ${secondVoice}`,
      duration: 5,
    },
  ];
}

export interface AssembleInput {
  presentation: Presentation;
  brief: { genre: keyof typeof GENRES; intensity: keyof typeof INTENSITIES };
  mood: { render: string };
  look: string;
  aspect: string;
  cameraMotion: string;
  halves: number;
  lines: SceneLine[];
  visualBase: string;
  second: string;
  soundText: string;
  characters: { name: string; voice?: string; gender?: string }[];
  continuesPrevious?: boolean;
  /** Use the previous scene's final frame as a visual anchor across a motivated cut. */
  referencePrevious?: boolean;
  /** 1-based storyboard scene number, used to rotate editorial coverage deliberately. */
  sceneNumber?: number;
}

export function assembleParts(o: AssembleInput) {
  const { presentation, brief, mood, look, aspect, cameraMotion, halves, lines, visualBase, second, soundText, characters, continuesPrevious, referencePrevious } = o;
  const sceneNumber = Math.max(1, Math.floor(o.sceneNumber || 1));
  const spokenFor = (ls: SceneLine[]) => ls.map((line) => {
    const character = characters.find((item) => item.name.toLowerCase() === line.speaker.toLowerCase());
    const voice = character?.voice || (character?.gender === 'female' ? 'a warm female voice' : 'a grounded male voice');
    const words = line.text.replace(/"/g, "'");
    const delivery = line.emotion ? line.emotion.replace(/[.\s]+$/, '') : 'natural and conversational';
    if (line.speaker.toLowerCase() === 'narrator') {
      return 'The off-screen narrator, using ' + voice + ', speaks in English with a ' + delivery + ' delivery: "' + words + '".';
    }
    const acting = line.doing ? ' The visible action during this line is ' + line.speaker + ' ' + line.doing.replace(/[.\s]+$/, '') + '.' : '';
    return line.speaker + ', using the same ' + voice + ' voice, speaks in English with a ' + delivery + ' delivery: "' + words + '".' + acting;
  }).join(' ');

  const coverage = [
    {
      primary: 'a medium-wide side-angle master with clear foreground and background depth',
      first: "a medium-wide side-angle master that reveals the room geography and the characters' starting positions",
      second: 'a close insert of the consequential object or hand movement, keeping the active character identifiable',
    },
    {
      primary: 'an over-the-shoulder composition with the listener in a distinct depth plane and both eyelines readable',
      first: 'an over-the-shoulder view of the protagonist, with the other character in a separate depth plane',
      second: "a reverse over-the-shoulder view of the listener's genuine reaction from the same action axis",
    },
    {
      primary: 'a moving profile composition that tracks the subject through the environment',
      first: 'a lateral profile shot that follows the subject through the space and keeps nearby landmarks visible',
      second: 'a low-angle medium view of the decision or physical consequence, preserving travel direction',
    },
    {
      primary: 'a subjective point-of-view composition framed through a doorway or foreground object',
      first: 'a subjective point-of-view shot that reveals the discovery or threat from the protagonist’s eyeline',
      second: 'a three-quarter reaction close-up with the eyes fixed on the discovery',
    },
    {
      primary: 'a motivated high-angle geography shot with a strong diagonal composition',
      first: 'a high-angle view that maps the characters, exits and important props in the space',
      second: 'a tight detail insert on the clue, object or physical choice that changes the scene',
    },
    {
      primary: 'a low, slightly off-axis reveal with a distinct foreground silhouette',
      first: 'a low reveal as the character or threat enters the frame, establishing scale through movement',
      second: 'a wider reaction composition showing the character and the environment changing around them',
    },
    {
      primary: 'a compressed profile two-shot with a natural foreground edge separating the characters',
      first: 'a compressed profile two-shot that preserves personal space and clearly separates the characters',
      second: 'a moving three-quarter medium close-up that follows the affected character’s turn or withdrawal',
    },
  ][(sceneNumber - 1) % 7];

  // Clips that start from the previous final frame would otherwise repeat that frame's size, angle and expression.
  // Each continuation therefore asks for a different, face-preserving framing and a different beat of performance.
  const reframes = [
    'a wider medium shot that shows the full body and the surrounding space',
    'an over-the-shoulder shot where the other person’s whole face stays fully visible inside the frame, never cropped by the edge',
    'a low-angle medium shot that gives the character weight',
    'a profile medium close-up as the character turns toward something new',
    'a pulled-back wide shot that shows the whole environment and where everyone stands',
    'a high-angle medium shot looking down on the character and the space around them',
  ];
  const reframeFor = (half: number) => reframes[(Math.max(1, sceneNumber) + half) % reframes.length];

  const hasOnScreenDialogue = lines.some((line) => line.speaker.toLowerCase() !== 'narrator');
  const frame = aspect === '9:16'
    ? 'Compose for a vertical 9:16 frame, keeping faces, hands and story-critical props inside the central safe area.'
    : aspect === '1:1' ? 'Compose for a square frame.' : 'Compose for a wide 16:9 frame.';
  // Hit short-drama apps share one polished look: flattering faces, glossy sets, a clean commercial grade.
  const dramaFinish = presentation === 'shortdrama'
    ? ' Premium short-drama cinematography: soft flattering key light on faces with a gentle rim light, eyes in crisp focus, natural skin texture and true skin tones, glossy well-dressed sets, clean commercial colour grade, shallow depth of field with smooth bokeh.'
    : '';
  const visualStyle = 'The camera ' + cameraMotion.replace(/,\s*no cuts?\.?$/i, '') + '. Lighting: ' + mood.render + '. Finish: ' + (GENRES[brief.genre]?.render || 'natural cinematic detail') + ', ' + look + '.' + dramaFinish + ' ' + frame;

  const shotDirection = hasOnScreenDialogue
    ? 'Hold one uninterrupted ' + coverage.primary + ' for the entire speaking performance. Keep the current speaker’s face and mouth readable while the listener stays in frame and reacts through eye movement, breathing and posture. Let gestures and blocking create visual variation within the take.'
    : 'Begin with ' + coverage.first + '. A clear hard cut transitions to ' + coverage.second + '; the second composition reveals the consequence of the first action. Carry the same characters, props, light direction and screen geography across the edit.';

  const soundscape = soundText
    ? 'The close soundscape is ' + soundText.replace(/[.\s]+$/, '') + '.'
    : 'The close soundscape follows the visible action with natural room or outdoor ambience and clear action foley.';
  const audioFor = (spokenLines: SceneLine[]) => {
    const dialogue = spokenFor(spokenLines);
    if (presentation === 'narrated') {
      return spokenLines.length
        ? soundscape + ' The picture remains a silent performance while ' + dialogue + ' The narrator stays off-screen.'
        : soundscape + ' The picture is a silent performance.';
    }
    if (spokenLines.length) {
      const score = presentation === 'shortdrama' || presentation === 'movie'
        ? 'A restrained cinematic score stays low beneath the voices.'
        : 'Subtle room tone remains beneath the voices.';
      return dialogue + ' The quoted English lines are the complete spoken performance for this clip and occur once in this order. Each named character delivers their own line while the listener remains silent and reacts physically. Speech ends after the final quoted line, leaving a brief quiet beat. ' + soundscape + ' ' + score;
    }
    return 'There is no spoken dialogue; all story information is carried by the visible performance. ' + soundscape + ' Natural action sounds lead, with a restrained score only when it suits the moment.';
  };

  const parts = [];
  for (let h = 1; h <= halves; h++) {
    const mine = lines.filter((line) => line.half === h);
    const tail = audioFor(mine);
    const frameReference = h === 1 && referencePrevious === true && continuesPrevious !== true;
    const imageContinuation = h > 1 || (h === 1 && continuesPrevious) || frameReference;
    const actionForClip = h > 1 ? (second || 'Continue the same physical action to a clear end state.') : visualBase;
    const lead = imageContinuation
      ? (h > 1
        ? 'Continue from the exact supplied final frame. The next physical beat is: ' + actionForClip.replace(/[.\s]+$/, '') + '.'
        : frameReference
          ? 'Use the exact supplied final frame of the preceding scene as the visual starting anchor. Preserve the same people, faces, hair, wardrobe, carried props, object designs and time of day. If the screenplay calls for a new angle or adjacent room, make one motivated cut or reframe without changing those identities or possessions. The next scene action is: ' + actionForClip.replace(/[.\s]+$/, '') + '.'
          : 'Continue from the exact supplied final frame of the preceding scene. The next visible action is: ' + actionForClip.replace(/[.\s]+$/, '') + '.')
      : '';
    const visual = imageContinuation
      ? (frameReference
        ? actionForClip
        : 'The supplied frame already establishes the people, faces, wardrobe, location, lighting and prop positions; preserve them as they are.')
      : actionForClip;
    const reframe = reframeFor(h);
    const fixed = imageContinuation
      ? (frameReference
        ? 'Preserve the established character identities, exact wardrobe, prop designs, location geometry, light direction and screen geography. Follow the new shot composition without duplicating anyone or reversing the 180-degree action axis. Natural stable faces and anatomy; two arms, five distinct fingers, believable grips; no extra limbs, fused fingers, warped faces or duplicate people. ' + frame
        : 'Keep the same location, people, wardrobe, props and screen direction, but open on a NEW framing: ' + reframe + '. Make the shot size and angle clearly different from the supplied frame so the edit feels directed, keep every person who is speaking or reacting fully inside the frame with their whole face visible and never cut off by the edge, keep each person in exactly the outfit and layers shown in the supplied frame (no sleeves appearing or disappearing, no garment changing), and give the character a different expression and a new physical action from the supplied frame, never the same stare or pose held again. Continue with natural body movement and a clear final position. Natural stable faces and anatomy; two arms, five distinct fingers, believable grips; no extra limbs, fused fingers, warped faces or duplicate people. ' + frame)
      : 'Natural stable faces and anatomy; two arms, five distinct fingers, believable grips; no extra limbs, fused fingers, warped faces or duplicate people. ' + shotDirection + ' ' + visualStyle + ' Preserve the established faces, wardrobe, room geography and carried props.';

    // Protect the story action and approved dialogue first. Style detail is the first material shortened
    // when a prompt approaches the provider limit; action and spoken lines are never cut to make room for adjectives.
    const safeLead = cut(lead, 520);
    const maxVisual = Math.max(0, Math.min(1320, RENDER_PROMPT_MAX - safeLead.length - tail.length - 260));
    const safeVisual = cut(visual, maxVisual);
    const fixedBudget = Math.max(0, RENDER_PROMPT_MAX - safeLead.length - safeVisual.length - tail.length - 3);
    const safeFixed = cut(fixed, fixedBudget);
    const prompt = [safeLead, safeVisual, safeFixed, tail].filter(Boolean).join(' ');
    let multiPrompt: { prompt: string; duration: number }[] | undefined;

    // Use explicit multi-shot coverage only for silent short-drama clips. Dialogue stays in one take
    // so the active speaker remains visible for the whole synchronized performance.
    if (presentation === 'shortdrama' && !hasOnScreenDialogue && !imageContinuation) {
      const medium = /anim|anime|cartoon|3d/i.test(look) ? look.replace(/[.\s]+$/, '') : 'premium live-action';
      const globalContinuity = (aspect === '9:16' ? 'Vertical 9:16 ' : aspect === '1:1' ? 'Square ' : 'Widescreen ') + medium + ' short drama. Preserve the same actors, faces, wardrobe, props, set geometry, light direction and screen direction across both shots.';
      const shotOne = globalContinuity + ' ' + visual + ' ' + visualStyle + ' First shot: ' + coverage.first + '. ' + soundscape;
      const shotTwo = globalContinuity + ' Continue from the exact action and body positions in Shot 1. Second shot: ' + coverage.second + '. Preserve the prop positions and show the physical consequence. ' + soundscape;
      multiPrompt = [{ prompt: shotOne, duration: 5 }, { prompt: shotTwo, duration: 5 }];
    }
    parts.push({ seconds: PART_SECONDS, kind: h === 1 ? 'text' : 'continue', prompt, multiPrompt, lines: mine.map((line) => ({ speaker: line.speaker, text: line.text })) });
  }
  return parts;
}
