import { describe, expect, it } from 'vitest';
import type { Source } from '../../rdf/types';
import { allFolders, cleanFolder, copyName, deletionNotice, folderView, moveTo, renameFolder, titleFromText } from '../source-files';
import { readFileForSource } from '../read-file';
import { importTurtleFull } from '../../rdf/import-ttl';
import { toTurtleFull } from '../../rdf/serialize';

const src = (id: string, folder?: string, over: Partial<Source> = {}): Source =>
  ({ id, title: id, uri: `note://${id}`, kind: 'note', ingestedAt: 1, ...(folder ? { folder } : {}), ...over });
const ids = (list: Source[]) => list.map((s) => s.id);

describe('files and notes in Sources (F334.3)', () => {
  const all = [src('loose'), src('a', 'Harbor'), src('b', 'Harbor/2026'), src('c', 'Harbors'), src('run', undefined, { kind: 'analysis' })];

  it('shows one folder at a time and counts everything below each folder', () => {
    const top = folderView(all, '');
    expect(ids(top.files)).toEqual(['loose']); // an AI run is not a file
    expect(top.folders).toEqual([{ path: 'Harbor', name: 'Harbor', count: 2 }, { path: 'Harbors', name: 'Harbors', count: 1 }]);
    expect(folderView(all, 'Harbor')).toMatchObject({ folders: [{ path: 'Harbor/2026', count: 1 }], files: [{ id: 'a' }] });
  });
  it('searches below the open folder, by name, link and folder', () => {
    expect(ids(folderView(all, '', '2026').files)).toEqual(['b']);
    expect(ids(folderView(all, 'Harbors', 'a').files)).toEqual(['c']);
  });
  it('sorts names the way people count', () => {
    const list = [src('Note 10'), src('note 2', undefined, { ingestedAt: 5 }), src('Alpha')];
    expect(ids(folderView(list, '', '', 'name').files)).toEqual(['Alpha', 'note 2', 'Note 10']);
    expect(ids(folderView(list, '', '', 'newest').files)[0]).toBe('note 2');
  });
  it('lists the folders that hold folders', () => {
    expect(allFolders([src('x', 'A/B/C')])).toEqual(['A', 'A/B', 'A/B/C']);
  });
  it('cleans a typed path, and never lets it climb', () => {
    expect(cleanFolder('  Harbor / 2026// ')).toBe('Harbor/2026');
    expect(cleanFolder('../x/./y')).toBe('x/y');
    expect(cleanFolder(undefined)).toBe('');
  });
  it('moves only what changes, and out of every folder', () => {
    expect(ids(moveTo(all.slice(0, 2), 'Harbor'))).toEqual(['loose']);
    expect(moveTo([all[1]], '')[0]).not.toHaveProperty('folder');
  });
  it('renames a folder with what is below it, and not one that only starts the same', () => {
    expect(renameFolder(all, 'Harbor', 'Port').map((s) => [s.id, s.folder])).toEqual([['a', 'Port'], ['b', 'Port/2026']]);
    expect(renameFolder(all, 'Harbor', 'Harbor')).toEqual([]);
  });
  it('says what a deletion takes', () => {
    expect(deletionNotice(1, 0)).toBe('Delete 1 file? No statements came from it.');
    expect(deletionNotice(2, 1)).toBe('Delete 2 files and the 1 statement that came from them?');
  });
  it('names a note from its first line, and a copy so a disk accepts it', () => {
    expect(titleFromText('\n## Ferry times\nmore')).toBe('Ferry times');
    expect(titleFromText('word '.repeat(30)).length).toBeLessThanOrEqual(61);
    expect(copyName(src('x', undefined, { title: 'a/b: c' }))).toBe('a b c.md');
    expect(copyName(src('x', undefined, { title: 'Memo' }), 'original.pdf')).toBe('Memo.pdf');
  });
});

it('the folder travels in the saved file, even for a file nobody has read', async () => {
  const back = await importTurtleFull(toTurtleFull([], [src('memo', 'Harbor/2026'), src('loose')]));
  expect(back.sources.map((s) => [s.id, s.folder])).toEqual([['memo', 'Harbor/2026'], ['loose', undefined]]);
});

describe('reading a file from the computer', () => {
  it('keeps text and the bytes it came from', async () => {
    const read = await readFileForSource(new File(['Ferry leaves at dawn — €5'], 'memo.txt', { type: 'text/plain' }));
    expect(read.text).toBe('Ferry leaves at dawn — €5');
    expect(read.original.filename).toBe('memo.txt');
  });
  it('refuses a picture or an empty file by name, whatever its type says', async () => {
    await expect(readFileForSource(new File([new Uint8Array([137, 80, 78, 71, 0, 0])], 'boat.txt'))).rejects.toThrow(/boat\.txt is not a text or PDF/);
    await expect(readFileForSource(new File([' '], 'blank.md'))).rejects.toThrow(/blank\.md is empty/);
  });
});
