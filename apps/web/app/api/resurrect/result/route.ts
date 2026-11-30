/** GET /api/resurrect/result?jobId=...[&repo=...] - returns the final result from the worker. */

import { NextResponse } from 'next/server';
import { isValidJobId, isValidRepo, workerUrl } from '../../../../lib/worker-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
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
    upstream = await fetch(`${workerUrl()}/result/${jobId}`, { cache: 'no-store' });
  } catch {
    return NextResponse.json({ error: 'Worker unavailable.' }, { status: 502 });
  }
  const data: unknown = await upstream.json().catch(() => null);
  if (data === null) return NextResponse.json({ error: 'Worker error.' }, { status: 502 });
  const status = [200, 202, 404].includes(upstream.status) ? upstream.status : 502;
  return NextResponse.json(data, { status });
}
