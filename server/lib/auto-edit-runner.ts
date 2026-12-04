// OmniPulse Auto-Edit: the FFmpeg half. Probing, the single analysis pass, part renders and the final join.
import { buildPartCommand, type AeColorStats, type AeMedia, type AePlan, type AeProbe, type AeSpan } from './auto-edit.js';

export async function ffmpegBin(): Promise<string> {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const mod: any = await import('ffmpeg-static');
  const p = mod.default || mod;
  if (typeof p !== 'string' || !p) throw new Error('FFMPEG_NOT_AVAILABLE');
  return p;
}

export async function runFfmpeg(args: string[], timeoutMs: number): Promise<{ code: number; stderr: string; timedOut: boolean }> {
  const bin = await ffmpegBin();
  const { spawn } = await import('node:child_process');
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let timedOut = false;
    child.stderr.on('data', (d: Buffer) => { stderr += d.toString(); if (stderr.length > 400_000) stderr = stderr.slice(-250_000); });
    const timer = setTimeout(() => { timedOut = true; try { child.kill('SIGKILL'); } catch { /* gone */ } }, timeoutMs);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, stderr, timedOut }); });
    child.on('error', () => { clearTimeout(timer); resolve({ code: 1, stderr: 'spawn failed', timedOut }); });
  });
}

/** Reads duration, size, frame rate, rotation and streams from FFmpeg's input report (ffprobe is not bundled). */
export function parseProbe(stderr: string): AeProbe {
  const d = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const videoLine = stderr.split('\n').find((l) => /Stream #\d+:\d+.*Video:/.test(l) && !/attached pic/.test(l)) || '';
  const audioLine = stderr.split('\n').find((l) => /Stream #\d+:\d+.*Audio:/.test(l)) || '';
  const size = videoLine.match(/,\s*(\d{2,5})x(\d{2,5})[\s,\[]/);
  const fps = videoLine.match(/,\s*(\d+(?:\.\d+)?)\s*fps/) || videoLine.match(/,\s*(\d+(?:\.\d+)?)\s*tbr/);
  const codec = videoLine.match(/Video:\s*([a-z0-9_]+)/i);
  const rot = stderr.match(/rotation of (-?\d+(?:\.\d+)?) degrees/) || stderr.match(/rotate\s*:\s*(-?\d+)/);
  let rotation = rot ? Math.round(Number(rot[1]) / 90) * 90 : 0;
  rotation = ((rotation % 360) + 360) % 360;
  return {
    duration: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0,
    width: size ? Number(size[1]) : 0,
    height: size ? Number(size[2]) : 0,
    fps: fps ? Number(fps[1]) : 30,
    hasAudio: !!audioLine,
    hasVideo: !!videoLine,
    rotation,
    videoCodec: codec ? codec[1].toLowerCase() : '',
    hdr: /arib-std-b67|smpte2084/i.test(videoLine),
  };
}

export async function probeMedia(source: string): Promise<AeProbe> {
  const { stderr } = await runFfmpeg(['-hide_banner', '-nostdin', '-i', source], 25_000);
  return parseProbe(stderr);
}

export function parseSilences(stderr: string): AeSpan[] {
  const out: AeSpan[] = [];
  let start: number | null = null;
  for (const line of stderr.split('\n')) {
    const s = line.match(/silence_start:\s*(-?\d+(?:\.\d+)?)/);
    if (s) { start = Math.max(0, Number(s[1])); continue; }
    const e = line.match(/silence_end:\s*(\d+(?:\.\d+)?)/);
    if (e && start != null) { out.push({ s: start, e: Number(e[1]) }); start = null; }
  }
  return out;
}

export function parseLoudness(stderr: string): number | null {
  const all = [...stderr.matchAll(/I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/g)];
  if (!all.length) return null;
  const v = Number(all[all.length - 1][1]);
  return Number.isFinite(v) && v > -70 ? v : null;
}

export function parseSignalStats(text: string): AeColorStats | null {
  const keys = ['YAVG', 'YLOW', 'YHIGH', 'UAVG', 'VAVG', 'SATAVG'] as const;
  const sums: Record<string, number> = {}; const counts: Record<string, number> = {};
  for (const line of text.split('\n')) {
    const m = line.match(/lavfi\.signalstats\.(YAVG|YLOW|YHIGH|UAVG|VAVG|SATAVG)=(-?\d+(?:\.\d+)?)/);
    if (!m) continue;
    sums[m[1]] = (sums[m[1]] || 0) + Number(m[2]);
    counts[m[1]] = (counts[m[1]] || 0) + 1;
  }
  if (!counts.YAVG) return null;
  const avg = (k: typeof keys[number]) => (counts[k] ? sums[k] / counts[k] : 0);
  return { yavg: avg('YAVG'), ylow: avg('YLOW'), yhigh: avg('YHIGH'), uavg: avg('UAVG') || 128, vavg: avg('VAVG') || 128, satavg: avg('SATAVG'), samples: counts.YAVG };
}

/**
 * One pass over the source: a small mono speech track for transcription, measured silences, integrated loudness
 * and colour statistics from key frames only (cheap to decode).
 */
export async function analyzeMedia(source: string, probe: AeProbe, workDir: string, timeoutMs = 42_000): Promise<{ speechFile: string | null; silences: AeSpan[]; loudnessI: number | null; color: AeColorStats | null }> {
  const path = await import('node:path');
  const fs = await import('node:fs/promises');
  const speechFile = path.join(workDir, 'speech.mp3');
  const statsFile = path.join(workDir, 'stats.txt');
  const fc: string[] = [];
  const maps: string[] = [];
  if (probe.hasAudio) {
    fc.push('[0:a:0]asplit=2[a1][a2]', '[a2]silencedetect=noise=-38dB:d=0.3,ebur128=framelog=quiet,anullsink', '[a1]aresample=16000,aformat=channel_layouts=mono[tx]');
    maps.push('-map', '[tx]', '-c:a', 'libmp3lame', '-b:a', '40k', '-ac', '1', speechFile);
  }
  if (probe.hasVideo) fc.push(`[0:v:0]scale=160:-2,signalstats,metadata=mode=print:file=${statsFile},nullsink`);
  if (!fc.length) return { speechFile: null, silences: [], loudnessI: null, color: null };
  // Without an audio output FFmpeg still needs one: write the (tiny) stats-only run to null.
  const args = ['-hide_banner', '-nostdin', '-y', '-skip_frame', 'nokey', '-i', source, '-filter_complex', fc.join(';'), ...maps];
  if (!maps.length) args.push('-f', 'null', '-');
  const { code, stderr, timedOut } = await runFfmpeg(args, timeoutMs);
  if (timedOut) throw new Error('ANALYZE_TIMEOUT');
  if (code !== 0) throw new Error(`ANALYZE_FAILED: ${stderr.slice(-600)}`);
  const stats = await fs.readFile(statsFile, 'utf8').catch(() => '');
  const hasSpeech = probe.hasAudio && (await fs.stat(speechFile).then((s) => s.size > 1000).catch(() => false));
  return { speechFile: hasSpeech ? speechFile : null, silences: parseSilences(stderr), loudnessI: parseLoudness(stderr), color: parseSignalStats(stats) };
}

export async function renderPart(plan: AePlan, partIndex: number, source: string, workDir: string, fontsDir: string, timeoutMs: number, opts: { preview?: boolean; media?: (m: AeMedia) => string } = {}): Promise<{ file: string; frames: number; droppedVisuals?: boolean }> {
  const path = await import('node:path');
  const fs = await import('node:fs/promises');
  const ext = opts.preview ? 'mp4' : 'mov';
  const ass = path.join(workDir, `part-${partIndex}.ass`);
  const output = path.join(workDir, `part-${partIndex}.tmp.${ext}`);
  const started = Date.now();
  const part = plan.parts[partIndex];
  const hasVisuals = (plan.visuals || []).some((v) => part && v.e > part.f0 / 30 && v.s < part.f1 / 30);
  const attempt = async (skipVisuals: boolean, budget: number) => {
    const cmd = buildPartCommand(plan, partIndex, source, { ass, fontsDir, output }, { ...opts, skipVisuals });
    await fs.writeFile(ass, cmd.ass, 'utf8');
    return runFfmpeg(cmd.args, budget);
  };
  let { code, stderr, timedOut } = await attempt(false, timeoutMs);
  let droppedVisuals = false;
  // A cutaway that cannot be fetched (removed from the library, network hiccup) must not sink the whole video:
  // render this part again without its cutaways when there is still time.
  if (!timedOut && code !== 0 && hasVisuals && timeoutMs - (Date.now() - started) > 12_000) {
    console.warn('auto-edit part with cutaways failed; retrying without them', stderr.slice(-400));
    ({ code, stderr, timedOut } = await attempt(true, timeoutMs - (Date.now() - started) - 1000));
    droppedVisuals = true;
  }
  if (timedOut) throw new Error('PART_TIMEOUT');
  if (code !== 0) throw new Error(`PART_FAILED: ${stderr.slice(-900)}`);
  const final = path.join(workDir, `part-${partIndex}.${ext}`);
  await fs.rename(output, final);
  return { file: final, frames: part.f1 - part.f0, droppedVisuals };
}

/** Joins finished parts without re-encoding the picture; audio is encoded once for the whole film. */
export async function concatParts(files: string[], output: string, workDir: string, title: string): Promise<void> {
  const path = await import('node:path');
  const fs = await import('node:fs/promises');
  const list = path.join(workDir, 'parts.txt');
  await fs.writeFile(list, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n') + '\n', 'utf8');
  const safeTitle = String(title || 'OmniPulse Auto-Edit').replace(/[\r\n"]/g, ' ').slice(0, 120);
  const { code, stderr, timedOut } = await runFfmpeg(['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-protocol_whitelist', 'file,http,https,tcp,tls,crypto', '-f', 'concat', '-safe', '0', '-i', list,
    '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart',
    '-metadata', `title=${safeTitle}`, '-metadata', 'comment=Edited with OmniPulse AI Auto-Edit', output], 45_000);
  if (timedOut) throw new Error('CONCAT_TIMEOUT');
  if (code !== 0) throw new Error(`CONCAT_FAILED: ${stderr.slice(-600)}`);
}
