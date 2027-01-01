/**
 * Files and notes in Sources (F334.3): the list a person sees, worked out from the source records.
 * Pure, so every rule here is tested without a browser.
 *
 * A folder is a path on the source record, not a thing of its own: it exists while something is filed
 * in it. That keeps folders in the saved file with no new kind of record to export or repair.
 */
import type { Source } from '../rdf/types';

export type FileSort = 'newest' | 'name' | 'kind';

/** Records of an AI run are kept as sources too. They are not something a person filed. */
export const isFile = (source: Source) => source.kind !== 'analysis';

/** "  Harbor / 2026/ " -> "Harbor/2026". Empty means not in a folder. */
export function cleanFolder(path: string | undefined): string {
  return (path ?? '').split('/').map((part) => part.trim()).filter((part) => part && part !== '.' && part !== '..').join('/');
}

const inside = (folder: string, parent: string) => parent === '' || folder === parent || folder.startsWith(`${parent}/`);

/** Every folder in use, with the folders that hold them. */
export function allFolders(sources: Source[]): string[] {
  const out = new Set<string>();
  for (const s of sources.filter(isFile)) {
    const parts = cleanFolder(s.folder).split('/').filter(Boolean);
    parts.forEach((_, i) => out.add(parts.slice(0, i + 1).join('/')));
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}

export type FolderView = {
  /** Folders directly inside this one, with how many files are anywhere in each. */
  folders: Array<{ path: string; name: string; count: number }>;
  files: Source[];
};

function sorted(files: Source[], sort: FileSort): Source[] {
  const byName = (a: Source, b: Source) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
  return [...files].sort((a, b) => sort === 'newest' ? b.ingestedAt - a.ingestedAt || byName(a, b)
    : sort === 'kind' ? a.kind.localeCompare(b.kind) || byName(a, b) : byName(a, b));
}

/** What is in one folder. A search looks in every folder below it and answers with files only. */
export function folderView(sources: Source[], at: string, search = '', sort: FileSort = 'newest'): FolderView {
  const files = sources.filter((s) => isFile(s) && inside(cleanFolder(s.folder), at));
  const words = search.trim().toLocaleLowerCase();
  if (words) {
    return { folders: [], files: sorted(files.filter((s) => `${s.title}\n${s.uri}\n${cleanFolder(s.folder)}`.toLocaleLowerCase().includes(words)), sort) };
  }
  const depth = at ? at.split('/').length : 0;
  const counts = new Map<string, number>();
  const here: Source[] = [];
  for (const s of files) {
    const parts = cleanFolder(s.folder).split('/').filter(Boolean);
    if (parts.length <= depth) here.push(s);
    else {
      const path = parts.slice(0, depth + 1).join('/');
      counts.set(path, (counts.get(path) ?? 0) + 1);
    }
  }
  return {
    folders: [...counts].map(([path, count]) => ({ path, name: path.split('/').at(-1)!, count })).sort((a, b) => a.name.localeCompare(b.name)),
    files: sorted(here, sort),
  };
}

/** File sources under a folder ('' takes them out of any). Only records that change are returned. */
export function moveTo(sources: Source[], folder: string): Source[] {
  const to = cleanFolder(folder);
  return sources.filter((s) => cleanFolder(s.folder) !== to).map((s) => withFolder(s, to));
}

/** Rename or move a folder and everything below it. */
export function renameFolder(sources: Source[], from: string, to: string): Source[] {
  const target = cleanFolder(to);
  if (!from || from === target) return [];
  return sources.filter((s) => isFile(s) && inside(cleanFolder(s.folder), from))
    .map((s) => withFolder(s, cleanFolder(target + cleanFolder(s.folder).slice(from.length))));
}

function withFolder(source: Source, folder: string): Source {
  const { folder: _old, ...rest } = source;
  return folder ? { ...rest, folder } : rest;
}

/** The first line a person would call the title, for a note saved without one. */
export function titleFromText(text: string): string {
  const line = text.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) ?? '';
  return line.length > 60 ? `${line.slice(0, 60).replace(/\s+\S*$/, '')}…` : line;
}

/** Said before deleting: exactly what goes, and that statements go with the files. */
export function deletionNotice(files: number, statements: number): string {
  const f = files === 1 ? '1 file' : `${files} files`;
  if (!statements) return `Delete ${f}? No statements came from ${files === 1 ? 'it' : 'them'}.`;
  return `Delete ${f} and the ${statements === 1 ? '1 statement' : `${statements} statements`} that came from ${files === 1 ? 'it' : 'them'}?`;
}

const EXTENSION: Partial<Record<Source['kind'], string>> = { turtle: 'ttl' };
/** A file name for a saved copy: the title, without characters a disk refuses. */
export function copyName(source: Source, originalName?: string): string {
  const base = source.title.replace(/[\s\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 100) || 'note';
  const ext = originalName?.split('.').pop() ?? EXTENSION[source.kind] ?? 'md';
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}
