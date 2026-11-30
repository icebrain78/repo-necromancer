/** GET /api/resurrect/recording?repo=owner/name - 200 `{ recorded, recordedAt, nodeVersion, npmVersion }` or 404 when the worker has no recording. */

import { NextResponse } from 'next/server';
import { isValidRepo, workerUrl } from '../../../../lib/worker-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  const repo = new URL(request.url).searchParams.get('repo');
  if (!isValidRepo(repo)) {
    return NextResponse.json({ error: 'Invalid repo: expected owner/name.' }, { status: 400 });
  }
  const [owner, name] = repo.split('/');

  let upstream: Response;
  try {
    upstream = await fetch(
      `${workerUrl()}/recordings/${encodeURIComponent(owner ?? '')}/${encodeURIComponent(name ?? '')}`,
      { cache: 'no-store' },
    );
  } catch {
    return NextResponse.json({ error: 'Worker unavailable.' }, { status: 502 });
  }
  if (upstream.status === 200) {
    const info = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
    const pick = (k: string): string | null => (typeof info?.[k] === 'string' ? (info[k] as string) : null);
    return NextResponse.json({
      recorded: true,
      recordedAt: pick('recordedAt'),
      nodeVersion: pick('nodeVersion'),
      npmVersion: pick('npmVersion'),
    });
  }
  if (upstream.status === 404) return NextResponse.json({ recorded: false }, { status: 404 });
  return NextResponse.json({ error: 'Worker error.' }, { status: 502 });
}
