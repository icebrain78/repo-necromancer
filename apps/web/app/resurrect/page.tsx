/**
 * /resurrect?repo=owner/name[&jobId=<uuid>] - RSC shell for the live resurrection view.
 * Without a jobId the client launcher starts the job from the stored autopsy report.
 */

import Link from 'next/link';
import { ResurrectPage } from '../../components/ResurrectPage';
import { ResurrectLauncher } from '../../components/ResurrectLauncher';
import { isValidJobId, isValidRepo } from '../../lib/worker-proxy';

interface PageProps {
  searchParams: Promise<{ repo?: string | string[]; jobId?: string | string[]; replay?: string | string[] }>;
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function Page({ searchParams }: PageProps) {
  const sp = await searchParams;
  const repo = first(sp.repo);
  const jobId = first(sp.jobId);

  if (isValidRepo(repo) && jobId === undefined) {
    const replay = first(sp.replay) === '1';
    return <ResurrectLauncher key={`${repo}|${replay ? 'replay' : 'live'}`} repo={repo} replay={replay} />;
  }

  if (!isValidRepo(repo) || !isValidJobId(jobId)) {
    return (
      <div className="min-h-screen text-stone-100 p-8">
        <p role="alert" className="text-red-400">
          Invalid resurrection link: expected ?repo=owner/name.
        </p>
        <Link href="/graveyard" className="text-purple-400 underline">
          Back to the graveyard
        </Link>
      </div>
    );
  }

  return <ResurrectPage repo={repo} jobId={jobId} />;
}
