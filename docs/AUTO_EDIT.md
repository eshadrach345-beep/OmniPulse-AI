# Auto-Edit

Raw footage in, finished edit out. The creator reviews every decision before anything is rendered.

## Flow (all routes require an active subscription)

| Step | Route | What happens |
| --- | --- | --- |
| 1 | `POST /api/auto-edit/analyze` `{assetId}` | One FFmpeg pass over the private upload: length, size, frame rate, rotation, HDR, measured silences, integrated loudness, key-frame colour stats. A 16 kHz mono speech track is saved to `autoedit/<user>/<job>/speech.mp3`. |
| 2 | `POST /api/auto-edit/transcribe` `{jobId, language?}` | Groq Whisper (`whisper-large-v3`) word timestamps. The prompt keeps "um/uh" in the transcript so they can be cut. Without `GROQ_API_KEY` the edit still runs on silences only. |
| 3 | `POST /api/auto-edit/plan` `{jobId, assetId, analysis, settings, direction?, goal, platform}` | The AI director (configured writer, Gemini fallback) reads the transcript and returns the message, hook, callouts, emphasis words, suspense window, retakes, CTA, publish kit and critique. Every reference is located in the real transcript; anything that cannot be found is dropped. The cut list itself is deterministic (`server/lib/auto-edit.ts`). Passing a previous `direction` re-plans instantly without another AI call. |
| 4 | `POST /api/auto-edit/render-part` `{plan, index}` | Renders one frame-exact part (≈3–12 s of output, sized by how heavy the source is to decode) and stores it at `autoedit/<user>/<job>/part-<f0>-<f1>.mov`. The browser runs three at a time; a part that times out is split in two and retried. |
| 5 | `POST /api/auto-edit/finish` `{plan, title}` | Joins the parts without re-encoding the picture, encodes AAC once, saves the MP4 to the Media Library and deletes the temporary files. |
| – | `POST /api/auto-edit/repurpose` `{kind, transcript, …}` | Blog post, thread or newsletter in Markdown from the video's words. |

## What a render applies

- Cuts: fillers, stutters/repeats/fragments, AI-confirmed retakes, pauses longer than the chosen pace, long measured silences.
- Camera: alternating punch-in on jump cuts, quick zooms on emphasis words, a push-in through the suspense window, a shake on the reveal.
- Graphics (libass): hook title, key-point callouts, word-by-word captions, suspense letterbox + darkening + teaser, reveal flash, CTA, progress bar. Fonts: Montserrat and Anton (OFL) in `server/assets/fonts`.
- Picture: exposure/white balance/contrast from measured stats, a look (natural, vibrant, cinematic, moody, warm), edge-preserving skin smoothing, light sharpening, HDR (HLG/PQ) tone-mapped to SDR.
- Sound: high-pass, FFT denoise, EQ, de-esser, gain to a measured target, compression, limiter; synthesized whoosh, pop, riser and impact.

Every number and string in a plan sent back by the browser is re-validated (`sanitizePlan`) before it reaches FFmpeg, and the asset must belong to the caller.

## Limits

- Source up to 8 minutes; MP4, MOV, WebM, MKV.
- Editing your own footage does not consume AI video seconds.
- Tests: `node scripts/test-auto-edit.mjs` (part of `npm run build`), including real tiny renders.
