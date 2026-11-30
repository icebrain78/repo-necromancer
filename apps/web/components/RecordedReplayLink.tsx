'use client';

/** Offers "Watch recorded resurrection" when the worker has a recording for the repo. */

import { useEffect, useState } from 'react';
import Link from 'next/link';

export function RecordedReplayLink({ repo }: { repo: string }) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/resurrect/recording?repo=${encodeURIComponent(repo)}`, { cache: 'no-store' })
      .then((res) => {
        if (live) setAvailable(res.status === 200);
      })
      .catch(() => {
        if (live) setAvailable(false);
      });
    return () => {
      live = false;
    };
  }, [repo]);

  if (!available) return null;
  return (
    <Link
      href={`/resurrect?repo=${encodeURIComponent(repo)}&replay=1`}
      className="inline-block text-purple-400 underline"
    >
      Watch recorded resurrection
    </Link>
  );
}
