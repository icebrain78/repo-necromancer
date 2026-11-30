/**
 * Landing page – the entry point to Repo Necromancer.
 *
 * Renders the application title, a one-line pitch, the GraveyardInput
 * component and the DemoGraves links. On submit, GraveyardInput navigates to /graveyard?q=<value>.
 */

import { GraveyardInput } from '../components/GraveyardInput';
import { DemoGraves } from '../components/DemoGraves';

export default function HomePage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-8 gap-8">
      <div className="text-center space-y-3">
        <h1 className="font-serif text-5xl text-stone-100 tracking-tight">
          Repo Necromancer
        </h1>
        <p className="text-stone-400 text-lg max-w-md">
          Resurrect abandoned GitHub repositories: diagnose, rebuild, and
          restore them as Kiro context.
        </p>
      </div>

      <GraveyardInput />

      <DemoGraves />

      <footer className="absolute bottom-6 text-stone-600 text-xs">
        Powered by GitHub, npm registry, and endoflife.date
      </footer>
    </main>
  );
}
