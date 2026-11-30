/** DemoGraves – three one-click demo repos that open their autopsy page (REQ-D4). */

import Link from 'next/link';
import { DEMO_GRAVES, demoAutopsyHref } from '@repo-necromancer/core/demo-graves';

export function DemoGraves() {
  return (
    <section aria-labelledby="demo-graves-heading" className="w-full max-w-xl text-center space-y-3">
      <h2 id="demo-graves-heading" className="font-serif text-stone-300 text-lg">
        Or dig up a demo grave
      </h2>
      <ul className="flex flex-wrap justify-center gap-2">
        {DEMO_GRAVES.map((repo) => (
          <li key={repo}>
            <Link
              href={demoAutopsyHref(repo)}
              className="inline-block px-4 py-2 bg-stone-800 border border-stone-600 hover:bg-stone-700 text-stone-100 rounded font-mono text-sm focus:outline-none focus:ring-2 focus:ring-stone-400"
            >
              {repo}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
