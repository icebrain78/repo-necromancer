'use client';

/**
 * KiroPackPreview – client component.
 *
 * Renders the generated Kiro context pack as an indented file tree grouped
 * under `steering/`, `specs/resurrection/` and `hooks/`. Each file name is
 * a button that expands an inline code preview (capped at 20 lines, with a
 * "Show more" control for longer files). Provides a "Download .kiro pack
 * (zip)" anchor built from the decoded base64 zip bytes.
 *
 * REQ-S8.1, REQ-S8.2, REQ-S8.4
 */

import { useEffect, useMemo, useState } from 'react';

/** Preview shows at most this many lines before the "Show more" control. */
const PREVIEW_LINE_CAP = 20;

/** Group keys rendered in this order (directory under `.kiro/`). */
const GROUP_ORDER: readonly string[] = [
  'steering',
  'specs/resurrection',
  'hooks',
];

interface KiroPackPreviewProps {
  /** Serialised KiroPack: path → content. */
  files: Record<string, string>;
  /** Base64-encoded zip of the pack, as returned by /api/soul-restore. */
  zip: string;
  owner: string;
  name: string;
}

interface PackFile {
  /** Full path, e.g. ".kiro/steering/product.md". */
  path: string;
  /** File name only, e.g. "product.md". */
  fileName: string;
  content: string;
}

interface PackGroup {
  /** Directory under `.kiro/`, e.g. "steering". */
  key: string;
  files: PackFile[];
}

// ---------------------------------------------------------------------------
// Grouping helpers
// ---------------------------------------------------------------------------

/**
 * Groups the pack's files by their directory under `.kiro/` (e.g.
 * "steering", "specs/resurrection", "hooks"). Unknown directories are kept
 * as additional groups so nothing is silently dropped. Files are sorted by
 * name within each group; groups are ordered by GROUP_ORDER first, then
 * alphabetically.
 */
function groupFiles(files: Record<string, string>): PackGroup[] {
  const groups = new Map<string, PackFile[]>();

  for (const [path, content] of Object.entries(files)) {
    const withoutPrefix = path.startsWith('.kiro/') ? path.slice('.kiro/'.length) : path;
    const lastSlash = withoutPrefix.lastIndexOf('/');
    const dir = lastSlash === -1 ? '' : withoutPrefix.slice(0, lastSlash);
    const fileName = lastSlash === -1 ? withoutPrefix : withoutPrefix.slice(lastSlash + 1);

    const list = groups.get(dir);
    const entry: PackFile = { path, fileName, content };
    if (list) {
      list.push(entry);
    } else {
      groups.set(dir, [entry]);
    }
  }

  const result: PackGroup[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => a.fileName.localeCompare(b.fileName));
    result.push({ key, files: list });
  }

  result.sort((a, b) => {
    const ai = GROUP_ORDER.indexOf(a.key);
    const bi = GROUP_ORDER.indexOf(b.key);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.key.localeCompare(b.key);
  });

  return result;
}

/** Turns a pack path into a safe HTML id. */
function idForPath(path: string): string {
  return path.replace(/[^a-zA-Z0-9-]/g, '-');
}

// ---------------------------------------------------------------------------
// Code preview (capped at 20 lines, "Show more" for the rest)
// ---------------------------------------------------------------------------

function FilePreview({ content }: { content: string }) {
  const [showAll, setShowAll] = useState(false);
  const lines = useMemo(() => content.split('\n'), [content]);
  const visible = showAll ? lines : lines.slice(0, PREVIEW_LINE_CAP);

  return (
    <div className="mt-1 ml-6 bg-stone-800 border border-stone-700 rounded">
      <pre className="p-3 text-xs leading-relaxed font-mono text-stone-300 overflow-x-auto whitespace-pre">
        {visible.join('\n')}
      </pre>
      {lines.length > PREVIEW_LINE_CAP && (
        <button
          onClick={() => setShowAll(!showAll)}
          className="px-3 pb-2 text-xs text-stone-400 hover:text-stone-200 underline underline-offset-2"
        >
          {showAll
            ? 'Show less'
            : `Show more (${lines.length - PREVIEW_LINE_CAP} more lines)`}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// File row (expandable)
// ---------------------------------------------------------------------------

function FileRow({ file }: { file: PackFile }) {
  const [expanded, setExpanded] = useState(false);
  const previewId = idForPath(`${file.path}-preview`);

  return (
    <li>
      <button
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        aria-controls={previewId}
        className="flex items-center gap-2 text-sm text-stone-100 hover:text-purple-300 transition-colors"
      >
        <span aria-hidden="true" className="text-stone-500 w-3 inline-block">
          {expanded ? '▾' : '▸'}
        </span>
        <span className="font-mono">{file.fileName}</span>
      </button>
      {expanded && (
        <div id={previewId}>
          <FilePreview content={file.content} />
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Download anchor (decoded base64 Blob)
// ---------------------------------------------------------------------------

function useZipDownloadHref(zip: string): string | null {
  const [href, setHref] = useState<string | null>(null);

  useEffect(() => {
    let url: string | null = null;
    try {
      // Decode base64 to bytes (client-only: atob is not available during SSR)
      const binary = atob(zip);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'application/zip' });
      url = URL.createObjectURL(blob);
      setHref(url);
    } catch {
      setHref(null);
    }

    return () => {
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [zip]);

  return href;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function KiroPackPreview({ files, zip, owner, name }: KiroPackPreviewProps) {
  const groups = useMemo(() => groupFiles(files), [files]);
  const downloadHref = useZipDownloadHref(zip);
  const downloadName = `${owner}-${name}-kiro-pack.zip`;

  return (
    <section
      aria-label="Kiro context pack preview"
      className="mt-6 bg-stone-950 border border-stone-700 rounded p-4"
    >
      <h3 className="text-lg font-semibold text-stone-100 mb-2">
        Kiro context pack
      </h3>

      <ul className="space-y-4">
        {groups.map((group) => (
          <li key={group.key}>
            <h4 className="font-mono text-sm text-stone-400 mb-1">
              .kiro/{group.key ? `${group.key}/` : ''}
            </h4>
            <ul className="ml-2 space-y-1">
              {group.files.map((file) => (
                <FileRow key={file.path} file={file} />
              ))}
            </ul>
          </li>
        ))}
      </ul>

      {downloadHref !== null ? (
        <a
          href={downloadHref}
          download={downloadName}
          aria-label={`Download .kiro pack for ${owner}/${name} as zip`}
          className="inline-block mt-4 px-4 py-2 bg-stone-800 border border-stone-700 hover:border-purple-400 text-purple-400 rounded transition-colors"
        >
          Download .kiro pack (zip)
        </a>
      ) : (
        <p role="alert" className="mt-4 text-sm text-stone-400">
          The zip could not be prepared for download.
        </p>
      )}
    </section>
  );
}
