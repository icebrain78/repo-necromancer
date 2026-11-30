/** POST /api/resurrect/start - validates the repo and starts a job on the worker. */

import { NextResponse } from 'next/server';
import { isValidRepo, workerUrl } from '../../../../lib/worker-proxy';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Malformed request body.' }, { status: 400 });
  }
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const repo = b['repo'];
  if (!isValidRepo(repo)) {
    return NextResponse.json({ error: 'Invalid repo: expected owner/name.' }, { status: 400 });
  }
  const replay = b['replay'] === true;
  if (!replay && (typeof b['autopsyReport'] !== 'object' || b['autopsyReport'] === null)) {
    return NextResponse.json({ error: 'Missing autopsyReport.' }, { status: 400 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${workerUrl()}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(replay ? { repo, replay: true } : { repo, autopsyReport: b['autopsyReport'] }),
      cache: 'no-store',
    });
  } catch {
    return NextResponse.json({ error: 'Worker unavailable.' }, { status: 502 });
  }

  const data: unknown = await upstream.json().catch(() => null);
  const rec = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  if (!upstream.ok) {
    const status = upstream.status === 400 || upstream.status === 404 || upstream.status === 429 ? upstream.status : 502;
    const error = typeof rec['error'] === 'string' ? rec['error'] : 'Worker rejected the request.';
    const code = rec['code'] === 'daily-limit' ? 'daily-limit' : undefined;
    return NextResponse.json(code ? { error, code } : { error }, { status });
  }
  if (typeof rec['jobId'] !== 'string') {
    return NextResponse.json({ error: 'Worker returned no jobId.' }, { status: 502 });
  }
  return NextResponse.json({ jobId: rec['jobId'] });
}
