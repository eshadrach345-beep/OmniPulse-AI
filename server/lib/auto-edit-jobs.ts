// Auto-Edit jobs in the database: drafts that can be reopened, and server-side renders that keep going
// when the creator leaves the page. Parts are claimed with single-statement SQL so the browser and the
// server's own workers can share the work without ever rendering the same part twice at once.
// `q` is the Neon tagged-template client (rows are returned as an array).
export type Q = (strings: TemplateStringsArray, ...values: any[]) => Promise<any[]>;

export type JobStatus = 'draft' | 'rendering' | 'joining' | 'done' | 'failed' | 'cancelled';
export interface JobRow {
  id: string; user_id: string; asset_id: string; source_name: string; title: string; status: JobStatus;
  analysis: any; state: any; plan: any; result: any; error: string; created_at: string; updated_at: string;
}
export type Unit = { kind: 'part'; f0: number; f1: number; tries: number; token: string } | { kind: 'join' } | { kind: 'none'; status: JobStatus | 'missing' };

/** A part claimed this long ago without finishing is assumed lost (its worker died) and can be claimed again. */
export const PART_LEASE_SECONDS = 80;
/** A join that has not finished in this time is assumed lost. */
export const JOIN_LEASE_SECONDS = 100;
export const MAX_PART_TRIES = 3;

export async function createDraft(q: Q, d: { id: string; userId: string; assetId: string; sourceName: string; analysis: any }) {
  await q`INSERT INTO auto_edit_jobs (id, user_id, asset_id, source_name, status, analysis)
    VALUES (${d.id}, ${d.userId}, ${d.assetId}, ${d.sourceName}, 'draft', ${JSON.stringify(d.analysis)}::jsonb)
    ON CONFLICT (id) DO NOTHING`;
}

export async function mergeAnalysis(q: Q, id: string, userId: string, patch: any) {
  await q`UPDATE auto_edit_jobs SET analysis = COALESCE(analysis, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb, updated_at = now()
    WHERE id = ${id} AND user_id = ${userId}`;
}

/** Saves the creator's choices (settings, AI direction, goal) so the edit can be reopened exactly as left. */
export async function saveState(q: Q, id: string, userId: string, state: any, title: string) {
  await q`UPDATE auto_edit_jobs SET state = ${JSON.stringify(state)}::jsonb, title = ${title}, updated_at = now()
    WHERE id = ${id} AND user_id = ${userId}`;
}

export async function getJob(q: Q, id: string, userId?: string): Promise<JobRow | null> {
  const rows = userId
    ? await q`SELECT * FROM auto_edit_jobs WHERE id = ${id} AND user_id = ${userId} LIMIT 1`
    : await q`SELECT * FROM auto_edit_jobs WHERE id = ${id} LIMIT 1`;
  return (rows[0] as JobRow) || null;
}

/** Starts (or restarts) the server-side render. Parts that already exist from an identical plan are not redone by the caller. */
export async function startRender(q: Q, j: { id: string; userId: string; plan: any; title: string; parts: { f0: number; f1: number }[] }): Promise<boolean> {
  const updated = await q`UPDATE auto_edit_jobs SET status = 'rendering', plan = ${JSON.stringify(j.plan)}::jsonb, title = ${j.title},
      result = NULL, error = '', updated_at = now()
    WHERE id = ${j.id} AND user_id = ${j.userId} AND status <> 'joining' RETURNING id`;
  if (!updated.length) return false;
  await q`DELETE FROM auto_edit_parts WHERE job_id = ${j.id}`;
  const f0s = j.parts.map((p) => p.f0);
  const f1s = j.parts.map((p) => p.f1);
  await q`INSERT INTO auto_edit_parts (job_id, f0, f1, state, tries)
    SELECT ${j.id}, a.f0, a.f1, 'todo', 0 FROM unnest(${f0s}::int[], ${f1s}::int[]) AS a(f0, f1)`;
  return true;
}

/** Takes the next piece of work: a part to render, the final join, or nothing. */
export async function claimUnit(q: Q, id: string): Promise<Unit> {
  const claimed = await q`UPDATE auto_edit_parts p SET state = 'run', claimed_at = now(), tries = p.tries + 1, token = gen_random_uuid()::text
    FROM (
      SELECT job_id, f0 FROM auto_edit_parts
      WHERE job_id = ${id}
        AND EXISTS (SELECT 1 FROM auto_edit_jobs j WHERE j.id = ${id} AND j.status = 'rendering')
        AND (state = 'todo' OR (state = 'run' AND claimed_at < now() - make_interval(secs => ${PART_LEASE_SECONDS})))
      ORDER BY f0 LIMIT 1 FOR UPDATE SKIP LOCKED
    ) c
    WHERE p.job_id = c.job_id AND p.f0 = c.f0
    RETURNING p.f0, p.f1, p.tries, p.token`;
  if (claimed.length) return { kind: 'part', f0: Number(claimed[0].f0), f1: Number(claimed[0].f1), tries: Number(claimed[0].tries), token: String(claimed[0].token) };
  const joining = await q`UPDATE auto_edit_jobs SET status = 'joining', updated_at = now()
    WHERE id = ${id}
      AND (status = 'rendering' OR (status = 'joining' AND updated_at < now() - make_interval(secs => ${JOIN_LEASE_SECONDS})))
      AND EXISTS (SELECT 1 FROM auto_edit_parts WHERE job_id = ${id})
      AND NOT EXISTS (SELECT 1 FROM auto_edit_parts WHERE job_id = ${id} AND state <> 'done')
    RETURNING id`;
  if (joining.length) return { kind: 'join' };
  const job = await q`SELECT status FROM auto_edit_jobs WHERE id = ${id} LIMIT 1`;
  return { kind: 'none', status: (job[0]?.status as JobStatus) || 'missing' };
}

/** Marks a part rendered. Ignored (returns false) if the claim was taken over or the render was restarted meanwhile. */
export async function completePart(q: Q, id: string, part: { f0: number; token: string }): Promise<boolean> {
  const rows = await q`UPDATE auto_edit_parts SET state = 'done' WHERE job_id = ${id} AND f0 = ${part.f0} AND token = ${part.token} AND state = 'run' RETURNING f0`;
  if (rows.length) await q`UPDATE auto_edit_jobs SET updated_at = now() WHERE id = ${id}`;
  return rows.length > 0;
}

/** A part that was too heavy is replaced by its two halves; other failures are retried, then fail the job. */
export async function failPart(q: Q, id: string, part: { f0: number; f1: number; tries: number; token: string }, reason: 'timeout' | 'error', message: string): Promise<'split' | 'retry' | 'failed' | 'stale'> {
  const mid = part.f0 + Math.floor((part.f1 - part.f0) / 2);
  if (reason === 'timeout' && part.f1 - part.f0 >= 60) {
    const rows = await q`WITH old AS (DELETE FROM auto_edit_parts WHERE job_id = ${id} AND f0 = ${part.f0} AND token = ${part.token} RETURNING f0, f1)
      INSERT INTO auto_edit_parts (job_id, f0, f1, state, tries)
      SELECT ${id}, f0, ${mid}, 'todo', 0 FROM old UNION ALL SELECT ${id}, ${mid}, f1, 'todo', 0 FROM old RETURNING f0`;
    return rows.length ? 'split' : 'stale';
  }
  if (part.tries < MAX_PART_TRIES) {
    const rows = await q`UPDATE auto_edit_parts SET state = 'todo', claimed_at = NULL, token = NULL WHERE job_id = ${id} AND f0 = ${part.f0} AND token = ${part.token} RETURNING f0`;
    return rows.length ? 'retry' : 'stale';
  }
  const still = await q`SELECT 1 FROM auto_edit_parts WHERE job_id = ${id} AND f0 = ${part.f0} AND token = ${part.token}`;
  if (!still.length) return 'stale';
  await failJob(q, id, message);
  return 'failed';
}

export async function finishJob(q: Q, id: string, result: any) {
  await q`UPDATE auto_edit_jobs SET status = 'done', result = ${JSON.stringify(result)}::jsonb, error = '', updated_at = now() WHERE id = ${id}`;
  await q`DELETE FROM auto_edit_parts WHERE job_id = ${id}`;
}

export async function failJob(q: Q, id: string, message: string) {
  await q`UPDATE auto_edit_jobs SET status = 'failed', error = ${message.slice(0, 300)}, updated_at = now() WHERE id = ${id} AND status IN ('rendering', 'joining')`;
}

export async function cancelJob(q: Q, id: string, userId: string) {
  await q`UPDATE auto_edit_jobs SET status = 'cancelled', updated_at = now() WHERE id = ${id} AND user_id = ${userId} AND status IN ('rendering', 'joining')`;
}

export async function orderedParts(q: Q, id: string): Promise<{ f0: number; f1: number; state: string }[]> {
  const rows = await q`SELECT f0, f1, state FROM auto_edit_parts WHERE job_id = ${id} ORDER BY f0`;
  return rows.map((r: any) => ({ f0: Number(r.f0), f1: Number(r.f1), state: String(r.state) }));
}

export async function progress(q: Q, id: string) {
  const rows = await q`SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE state = 'done')::int AS done,
      COUNT(*) FILTER (WHERE state = 'run' AND claimed_at >= now() - make_interval(secs => ${PART_LEASE_SECONDS}))::int AS running,
      COALESCE(SUM(f1 - f0) FILTER (WHERE state = 'done'), 0)::int AS frames_done,
      COALESCE(SUM(f1 - f0), 0)::int AS frames
    FROM auto_edit_parts WHERE job_id = ${id}`;
  const r = rows[0] || {};
  return { total: Number(r.total) || 0, done: Number(r.done) || 0, running: Number(r.running) || 0, framesDone: Number(r.frames_done) || 0, frames: Number(r.frames) || 0 };
}

export async function listJobs(q: Q, userId: string, limit = 12) {
  return q`SELECT id, asset_id, source_name, title, status, error, result, created_at, updated_at,
      (state ? 'settings') AS has_state
    FROM auto_edit_jobs WHERE user_id = ${userId} AND status <> 'cancelled'
      AND (status <> 'draft' OR state ? 'settings')
    ORDER BY updated_at DESC LIMIT ${limit}`;
}

/** Renders that stopped moving (every worker died or the browser left before the server chain started). */
export async function stalledJobs(q: Q, limit = 3) {
  return q`SELECT id FROM auto_edit_jobs WHERE status IN ('rendering', 'joining') AND updated_at < now() - interval '2 minutes'
    AND updated_at > now() - interval '1 day' ORDER BY updated_at LIMIT ${limit}`;
}
