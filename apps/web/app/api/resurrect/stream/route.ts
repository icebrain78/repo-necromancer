/** GET /api/resurrect/stream?jobId=...[&repo=...] - proxies the worker SSE stream. */

import { NextResponse } from 'next/server';
import { isValidJobId, isValidRepo, workerUrl } from '../../../../lib/worker-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const repo = params.get('repo');
  if (repo !== null && !isValidRepo(repo)) {
    return NextResponse.json({ error: 'Invalid repo: expected owner/name.' }, { status: 400 });
  }
  const jobId = params.get('jobId');
  if (!isValidJobId(jobId)) {
    return NextResponse.json({ error: 'Invalid jobId.' }, { status: 400 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${workerUrl()}/events/${jobId}`, {
      headers: { Accept: 'text/event-stream' },
      cache: 'no-store',
      signal: request.signal,
    });
  } catch {
    return NextResponse.json({ error: 'Worker unavailable.' }, { status: 502 });
  }
  if (!upstream.ok || upstream.body === null) {
    return NextResponse.json(
      { error: upstream.status === 404 ? 'Unknown job.' : 'Worker error.' },
      { status: upstream.status === 404 ? 404 : 502 },
    );
  }

  // Forward verbatim; the response ends when the worker closes the stream,
  // and the client disconnect aborts the upstream fetch via request.signal.
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
