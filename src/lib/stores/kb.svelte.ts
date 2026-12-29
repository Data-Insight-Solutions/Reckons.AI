import { db } from '../storage/db';
import { migrateEntitySetsToCollections } from '../rdf/collections-migration';
import { liveQuery } from 'dexie';
import type { ExtractionRun, Statement, Source, ReviewStatus } from '../rdf/types';
import { isIRI, termKey, hasLeakedTermKey } from '../rdf/types';
import { labelFromIRI } from '../rdf/semantic-diff';
import { gateFactWrite } from '../rdf/agent-edit-boundary';
import { priorOrganizationStatus } from '../rdf/purpose-organization';
import type { ChangeLogEntry, TrustEvent } from '../storage/types';
import { computeTrustScore } from '../storage/trust';
import { scheduleAutoSave } from '../storage/backup';
import { scheduleWorkspaceTtlExport } from './workspace.svelte';
import { scheduleDrivePush } from './drive-sync.svelte';
import { officialKbActive, officialKnowledgeBaseStatements, officialKnowledgeBaseSources, deactivateOfficialKb } from './official-kb.svelte';
import { filterBlockedStatements } from '../safety/content-policy';

/**
 * Module-level reactive state using Svelte 5 runes ($state).
 * Components import the getters; mutating functions update the store and
 * persist to IndexedDB in the same tick.
 */

let _sources = $state<Source[]>([]);
let _statements = $state<Statement[]>([]);
let _loaded = $state(false);

/**
 * Log a change to the changelog table.
 * @internal
 */
async function logChange(entry: Omit<ChangeLogEntry, 'timestamp' | 'id'>) {
  const row = { ...entry, timestamp: Date.now() } as ChangeLogEntry;
  await db.changelog.add(row);
}

/**
 * Record a trust event (affects source trustScore).
 * @internal
 */
async function logTrustEvent(event: Omit<TrustEvent, 'timestamp' | 'id'>) {
  const row = { ...event, timestamp: Date.now() } as TrustEvent;
  await db.trustEvents.add(row);
}

/**
 * Current trust score for a source: its baseline, moved by time-decayed user
 * judgements. The maths lives in storage/trust.ts so it can be tested — see the bug
 * documented there (the old version discarded the baseline the moment any event
 * existed, so CONFIRMING a fact made its source less trusted).
 */
export async function getTrustScore(sourceId: string): Promise<number> {
  const events = await db.trustEvents.where('sourceId').equals(sourceId).toArray();
  const src = _sources.find((s) => s.id === sourceId);
  return computeTrustScore(events, src?.trustLevel);
}

export function sources(): Source[] {
  return officialKbActive() ? officialKnowledgeBaseSources() : _sources;
}
export function statements(): Statement[] {
  return officialKbActive() ? officialKnowledgeBaseStatements() : _statements;
}
/**
 * Existing entities (subject + object IRIs from live statements) as
 * {key,label,iri} for search-while-typing pickers, e.g. filling a partial
 * fact's object (F32). Excludes pending/rejected; label falls back to the
 * IRI's local name.
 */
export function entityChoices(): { key: string; label: string; iri: string }[] {
  const map = new Map<string, { key: string; label: string; iri: string }>();
  for (const st of statements()) {
    if (st.status === 'pending' || st.status === 'rejected' || st.status === 'superseded') continue;
    for (const term of [st.s, st.o]) {
      if (!isIRI(term)) continue;
      const k = termKey(term);
      if (map.has(k)) continue;
      map.set(k, { key: k, label: labelFromIRI(term.value), iri: term.value });
    }
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}
/** The user's own statements (ignores official KB overlay) */
export function userStatements(): Statement[] {
  return _statements;
}
export function loaded(): boolean {
  return _loaded;
}

export async function loadAll() {
  const [srcs, sts] = await Promise.all([
    db.sources.orderBy('ingestedAt').reverse().toArray(),
    db.statements.toArray()
  ]);
  _sources = srcs;
  _statements = await migrateLegacyEntitySets(sts);
  _loaded = true;
}

/**
 * F65 entity sets become skos:Collection (0.2.6). Runs on every load; migrated data has no legacy
 * terms so it is a no-op scan. If the write-back fails the legacy rows stay in storage and are still
 * READ (entity-sets.ts / sets.ts accept both), so a failure costs nothing but a retry next load.
 */
async function migrateLegacyEntitySets(sts: Statement[]): Promise<Statement[]> {
  const { statements, changed } = migrateEntitySetsToCollections(sts);
  if (changed.length === 0) return sts;
  try {
    await db.statements.bulkPut(changed);
    return statements;
  } catch (e) {
    console.warn('[collections] entity-set -> collection migration not persisted:', e);
    return sts;
  }
}

/** Compare storage snapshots by id and content, independent of cursor/local insertion order. */
function sameRows<T extends { id: string }>(current: T[], next: T[]): boolean {
  if (current.length !== next.length) return false;
  const currentById = new Map(current.map((row) => [row.id, row]));
  for (const row of next) {
    const prior = currentById.get(row.id);
    if (!prior || JSON.stringify(prior) !== JSON.stringify(row)) return false;
  }
  return true;
}

/**
 * Keep the in-memory fact store aligned with writes committed by another tab.
 *
 * Dexie's live query invalidation crosses browsing contexts and re-runs only when one of the
 * observed tables changes. The caller owns the subscription lifetime so route teardown and HMR
 * do not accumulate observers.
 */
export function startKbLiveSync(): () => void {
  const subscription = liveQuery(async () => {
    const [srcs, sts] = await Promise.all([
      db.sources.orderBy('ingestedAt').reverse().toArray(),
      db.statements.toArray(),
    ]);
    return { srcs, sts };
  }).subscribe({
    next: ({ srcs, sts }) => {
      // Dexie invalidates live queries in the writing tab as well. Its mutation functions have
      // already updated these arrays, so avoid a second assignment (and a full graph re-layout)
      // when IndexedDB contains the same rows. Compare by id because cursor order and the local
      // append order need not match.
      if (!sameRows(_sources, srcs)) _sources = srcs;
      if (!sameRows(_statements, sts)) _statements = sts;
      _loaded = true;
    },
    error: (error) => console.warn('[graph] live cross-tab sync failed:', error),
  });

  return () => subscription.unsubscribe();
}

/**
 * Refresh the reactive snapshot after a transaction has already replaced rows in the CURRENT DB.
 *
 * This must never be used to switch graphs. The store's `db` singleton and its live query remain
 * bound to the database chosen at module load, so displaying rows from another database here would
 * make the next invalidation overwrite the screen and every subsequent mutation hit the old graph.
 * Cross-graph navigation must use `switchToKb()`, which retargets storage before reloading.
 */
export function hotSwapData(stmts: Statement[], srcs: Source[]) {
  // A same-DB replacement may follow an official read-only overlay. Drop that overlay so the
  // freshly committed user snapshot is visible.
  if (officialKbActive()) deactivateOfficialKb();
  _statements = stmts;
  _sources = srcs;
  _loaded = true;
}

/** Returns true if the official KB is active (mutations should be blocked). */
function isReadOnly(): boolean {
  return officialKbActive();
}

const _afterAddSourceHooks: Array<(src: Source) => void> = [];

/** Register a callback that fires after any source is added. */
export function onAfterAddSource(cb: (src: Source) => void) {
  _afterAddSourceHooks.push(cb);
}

/** The list with this source in it once: put() replaces a stored record, so the list must too (F333). */
function withSource(src: Source): Source[] {
  return _sources.some((s) => s.id === src.id) ? _sources.map((s) => (s.id === src.id ? src : s)) : [src, ..._sources];
}

export async function addSource(src: Source) {
  if (isReadOnly()) return;
  await db.sources.put(src);
  _sources = withSource(src);
  for (const hook of _afterAddSourceHooks) hook(src);
}

export async function deleteSource(id: string) {
  if (isReadOnly()) return;
  await db.transaction('rw', db.sources, db.statements, async () => {
    await db.sources.delete(id);
    await db.statements.where('sourceId').equals(id).delete();
  });
  _sources = _sources.filter((s) => s.id !== id);
  _statements = _statements.filter((s) => s.sourceId !== id);
}

/**
 * Replace several source records at once (rename, file in a folder, new text), and save the space.
 * addSource does not schedule a save, because ingest follows it with statements that do.
 */
export async function updateSources(changed: Source[]) {
  if (isReadOnly() || changed.length === 0) return;
  const plain = JSON.parse(JSON.stringify(changed)) as Source[];
  await db.sources.bulkPut(plain);
  const byId = new Map(plain.map((s) => [s.id, s]));
  _sources = _sources.map((s) => byId.get(s.id) ?? s);
  saveSpaceSoon();
}

/** What a deletion took away, so it can be put back exactly. */
export type RemovedSources = { sources: Source[]; statements: Statement[] };

/** Delete sources and every statement that came from them. Returns what went, for undo. */
export async function deleteSources(ids: string[]): Promise<RemovedSources> {
  const gone = new Set(ids);
  if (isReadOnly() || gone.size === 0) return { sources: [], statements: [] };
  const removed = JSON.parse(JSON.stringify({
    sources: _sources.filter((s) => gone.has(s.id)),
    statements: _statements.filter((s) => gone.has(s.sourceId)),
  })) as RemovedSources;
  await db.transaction('rw', db.sources, db.statements, async () => {
    await db.sources.bulkDelete(ids);
    await db.statements.where('sourceId').anyOf(ids).delete();
  });
  _sources = _sources.filter((s) => !gone.has(s.id));
  _statements = _statements.filter((s) => !gone.has(s.sourceId));
  for (const s of removed.sources) {
    await logChange({ action: 'delete', sourceId: s.id, before: JSON.stringify({ title: s.title, uri: s.uri }),
      note: `source deleted with ${removed.statements.filter((st) => st.sourceId === s.id).length} statement(s)` });
  }
  saveSpaceSoon();
  return removed;
}

/** Undo deleteSources. The statements were already admitted once, so they return as they were. */
export async function restoreSources(taken: RemovedSources) {
  if (isReadOnly()) return;
  const removed = JSON.parse(JSON.stringify(taken)) as RemovedSources; // a component's state proxy cannot be stored
  await db.transaction('rw', db.sources, db.statements, async () => {
    await db.sources.bulkPut(removed.sources);
    await db.statements.bulkPut(removed.statements);
  });
  const sourceIds = new Set(removed.sources.map((s) => s.id));
  const statementIds = new Set(removed.statements.map((s) => s.id));
  _sources = [...removed.sources, ..._sources.filter((s) => !sourceIds.has(s.id))];
  _statements = [..._statements.filter((s) => !statementIds.has(s.id)), ...removed.statements];
  for (const s of removed.sources) await logChange({ action: 'add', sourceId: s.id, note: 'source deletion undone' });
  saveSpaceSoon();
}

/** Write the space to wherever it is saved (browser file, linked folder, Drive), after a source-only change. */
export function saveSpaceSoon() {
  scheduleAutoSave();
  scheduleWorkspaceTtlExport();
  scheduleDrivePush();
}

export async function setSourceTrust(id: string, trustLevel: 'trusted' | 'review') {
  if (isReadOnly()) return;
  const cur = _sources.find((s) => s.id === id);
  if (!cur) return;
  const before = JSON.stringify({ trustLevel: cur.trustLevel });
  const updated = { ...cur, trustLevel };
  await db.sources.put(updated);
  _sources = _sources.map((s) => (s.id === id ? updated : s));

  // Log the change for audit trail
  await logChange({
    action: 'trust_update',
    sourceId: id,
    before,
    after: JSON.stringify({ trustLevel })
  });
}

export async function autoConfirmTrustedSources() {
  if (isReadOnly()) return;
  const trustedSourceIds = _sources
    .filter((s) => s.trustLevel === 'trusted')
    .map((s) => s.id);

  if (trustedSourceIds.length === 0) return;

  const statementsToConfirm = _statements.filter(
    (s) => trustedSourceIds.includes(s.sourceId) && s.status === 'pending'
  );

  await db.transaction('rw', db.statements, async () => {
    for (const st of statementsToConfirm) {
      const confirmed = JSON.parse(
        JSON.stringify({ ...st, status: 'confirmed', updatedAt: Date.now() })
      ) as Statement;
      await db.statements.put(confirmed);
    }
  });

  _statements = _statements.map((s) =>
    trustedSourceIds.includes(s.sourceId) && s.status === 'pending'
      ? JSON.parse(JSON.stringify({ ...s, status: 'confirmed', updatedAt: Date.now() })) as Statement
      : s
  );

  // Log auto-confirmations
  for (const st of statementsToConfirm) {
    await logChange({
      action: 'confirm',
      statementId: st.id,
      sourceId: st.sourceId,
      note: 'auto-confirmed from trusted source',
      before: JSON.stringify({ status: st.status }),
      after: JSON.stringify({ status: 'confirmed' })
    });
  }
}

export type StatementWriteOptions = { origin?: 'manual' | 'current' | 'agent' };

/** The shared write funnel's decision, made before a caller opens its persistence transaction. */
export type PreparedStatementWrite = {
  statements: Statement[];
  blocked: Array<{ statement: Statement; reasons: string[] }>;
  opts?: StatementWriteOptions;
};

/**
 * Apply every existing statement-admission rule without writing a statement row.
 *
 * The separation is intentional: ordinary callers still use addStatements(), while ingest can
 * decide the exact accepted batch, attach those ids to its run, and atomically write source,
 * statement rows, changelog rows and terminal ExtractionRun. Archive prompts remain deliberately
 * outside a transaction because they await a later human decision.
 */
export async function prepareStatementsForWrite(
  sts: Statement[],
  sourceId?: string,
  opts?: StatementWriteOptions,
): Promise<PreparedStatementWrite> {
  if (isReadOnly() || sts.length === 0) return { statements: [], blocked: [], opts };

  // Currents type gate (F29) — only batches originating from a current are
  // gated, and only NEW entity creation is blocked; facts on entities already
  // in the graph always pass (still pending review).
  if (opts?.origin === 'current') {
    const { readCurrentsSettings, applyTypeGate } = await import('$lib/rdf/currents');
    const settings = readCurrentsSettings(_statements);
    const existing = new Set<string>();
    for (const st of _statements) {
      if (st.status !== 'rejected' && st.status !== 'superseded') existing.add(st.s.value);
    }
    const gate = applyTypeGate(sts, existing, settings);
    if (gate.gatedStatementCount > 0) {
      console.info(
        `[Currents] Type gate dropped ${gate.gatedStatementCount} statement(s) for ` +
        `${Object.keys(gate.gatedEntities).length} disallowed new entit(y/ies):`,
        gate.gatedEntities
      );
    }
    sts = gate.allowed;
    if (sts.length === 0) return { statements: [], blocked: [], opts };
  }

  // Node-key leak guard: an IRI shaped like a graph node key ("l:high||") can never be exported
  // as parseable Turtle, so refuse to store it. Loud, and per-statement (the rest still lands).
  const leaked = sts.filter(hasLeakedTermKey);
  if (leaked.length > 0) {
    console.error(
      `[write-guard] Refused ${leaked.length} statement(s) whose IRI is a leaked graph node key ` +
      `(e.g. <l:...|...|...>); a literal cannot be a subject.`,
      leaked.map((st) => st.id),
    );
    sts = sts.filter((st) => !hasLeakedTermKey(st));
    if (sts.length === 0) return { statements: [], blocked: [], opts };
  }

  // Content safety gate — block extreme content before save
  const { allowed, blocked, blockReasons } = filterBlockedStatements(sts);
  if (blocked.length > 0) {
    console.warn(`[ContentPolicy] Blocked ${blocked.length} statement(s):`,
      blocked.map(s => ({ id: s.id, reasons: blockReasons[s.id] })));
  }
  const held = blocked.map((statement) => ({
    statement,
    reasons: blockReasons[statement.id] ?? ['blocked'],
  }));
  if (allowed.length === 0) return { statements: [], blocked: held, opts };

  // F52 agent-edit boundary (kb:control-model): the human holds the fact-edit right; an agent may
  // only PROPOSE. When this batch is agent-originated, run every status through the boundary so a
  // settled write (confirmed/refined) is downgraded to a proposal. Today the agent paths already
  // write 'pending', so this is a no-op in practice — but it moves the rule from CONVENTION to an
  // enforced WALL in the code path: a future change that tried to land an agent-settled fact
  // would be caught here, not trusted to remember the convention.
  let gated = allowed;
  if (opts?.origin === 'agent') {
    let coercedCount = 0;
    gated = allowed.map((st) => {
      const decision = gateFactWrite('agent', st.status);
      if (decision.coerced) coercedCount++;
      return decision.coerced ? { ...st, status: decision.status } : st;
    });
    if (coercedCount > 0) {
      console.warn(`[F52] agent-edit boundary: downgraded ${coercedCount} settled write(s) to pending — agents propose, they do not settle.`);
    }
  }

  // F97.3 ARCHIVE RESTORE GUARD — do not silently duplicate what is merely archived.
  //
  // The detector (archive-store.findArchivedReferencesForParent) and the restore action
  // (restoreArchivedEntityForParent) both existed and were unreachable, because nothing called
  // the detector at a commit boundary. This is that call. addStatements is the single funnel
  // for every write — 32 call sites reach it — so one hook covers every ingest path rather
  // than each path remembering to check.
  //
  // Only the MATCHING statements are held: a 200-fact import that mentions one archived entity
  // writes 199 and pauses one. Holding the batch would punish the user for having archived
  // anything. And it PAUSES rather than auto-restoring, because the match is a conservative
  // label/IRI heuristic, not proof of identity — auto-restoring on a label collision would
  // resurrect something deliberately archived. Agents propose, humans settle (F52).
  //
  // Best-effort: any failure here writes the batch unchanged. A guard that could block an
  // ingest when the archive is unreadable would be worse than the duplicate it prevents.
  try {
    const { getCurrentKbId, getRegistry } = await import('$lib/storage/kb-registry');
    const parentStableId = getRegistry().find((e) => e.id === getCurrentKbId())?.stableId;
    if (parentStableId) {
      const [{ findArchivedReferencesForParent }, { guardIncoming, describePrompt }] = await Promise.all([
        import('$lib/storage/archive-store'),
        import('$lib/rdf/archive-guard'),
      ]);
      const matches = await findArchivedReferencesForParent(parentStableId, gated);
      const decision = guardIncoming(gated, matches);
      if (decision.prompts.length > 0) {
        const { pushNotification } = await import('./notifications.svelte');
        for (const prompt of decision.prompts) {
          pushNotification({
            id: `archive-restore-${prompt.entity}`,
            type: 'warn',
            title: 'Archived entity mentioned',
            body: describePrompt(prompt),
            action: {
              label: 'restore it',
              onclick: () => {
                void (async () => {
                  const { restoreArchivedEntityForParent } = await import('$lib/storage/archive-store');
                  await restoreArchivedEntityForParent({
                    workingKbId: getCurrentKbId(),
                    parentStableId,
                    entity: prompt.entity,
                    actor: 'human',
                  });
                  await addStatements(prompt.statements, sourceId, opts);
                  await loadAll();
                })();
              },
            },
            // Dismissing is the "keep separate" branch: the held facts are written as they
            // arrived, minting the new node. Silence must not DISCARD the user's ingest.
            ondismiss: () => { void addStatements(prompt.statements, sourceId, opts); },
          });
        }
        gated = decision.write;
        if (gated.length === 0) return { statements: [], blocked: held, opts };
      }
    }
  } catch (e) {
    console.warn('[F97.3] archive guard skipped:', e);
  }

  return {
    // Clean statements via JSON round-trip to ensure IndexedDB compatibility.
    statements: gated.map(st => JSON.parse(JSON.stringify(st)) as Statement),
    blocked: held,
    opts,
  };
}

function changeLogRow(entry: Omit<ChangeLogEntry, 'timestamp' | 'id'>): ChangeLogEntry {
  return { ...entry, timestamp: Date.now() } as ChangeLogEntry;
}

async function writeStatementChangeLog(plan: PreparedStatementWrite, sourceId?: string) {
  const rows: ChangeLogEntry[] = [];
  for (const { statement, reasons } of plan.blocked) {
    rows.push(changeLogRow({
      action: 'reject',
      statementId: statement.id,
      sourceId: statement.sourceId,
      note: `content-policy: ${reasons.join(', ')}`,
      after: JSON.stringify({ s: statement.s, p: statement.p, o: statement.o, status: 'rejected' }),
    }));
  }
  for (const statement of plan.statements) {
    rows.push(changeLogRow({
      action: sourceId ? 'ingest' : 'add',
      statementId: statement.id,
      sourceId: statement.sourceId,
      after: JSON.stringify({ s: statement.s, p: statement.p, o: statement.o, status: statement.status }),
    }));
  }
  // One IndexedDB request instead of one awaited request per fact. The old 221-row starter import
  // spent 600ms+ in IDBTransaction completion callbacks and dropped a full second-long frame.
  if (rows.length > 0) await db.changelog.bulkAdd(rows);
}

function afterStatementsPersisted(plan: PreparedStatementWrite, sourceId?: string) {
  const cleanedSts = plan.statements;
  _statements = [..._statements, ...cleanedSts];
  scheduleAutoSave();
  scheduleWorkspaceTtlExport();
  scheduleDrivePush();

  // "Email me when there's something to review" (F73): one best-effort n8n
  // webhook per batch of new PENDING facts — grant scrapes (currents), pod
  // arrivals, and any ingest all funnel through here. Fire-and-forget so a
  // slow/absent n8n never blocks the edit; no-ops unless the user opted in.
  const newPending = cleanedSts.filter((st) => st.status === 'pending');
  if (newPending.length > 0) {
    void import('$lib/integrations/n8n/notify')
      .then(({ reviewNotifyEnabled, notifyReview }) => {
        if (!reviewNotifyEnabled()) return;
        return notifyReview({
          count: newPending.length,
          kind: plan.opts?.origin === 'current' ? 'pod' : 'ingest',
          samples: newPending.slice(0, 5).map((st) => st.s.value.split('/').pop() ?? st.s.value),
        });
      })
      .catch(() => { /* best-effort notification */ });
  }
}

export async function addStatements(
  sts: Statement[],
  sourceId?: string,
  opts?: StatementWriteOptions,
) {
  const plan = await prepareStatementsForWrite(sts, sourceId, opts);
  if (plan.statements.length === 0 && plan.blocked.length === 0) return;
  await db.transaction('rw', db.statements, db.changelog, async () => {
    if (opts?.origin === 'current') {
      // A retry must not turn a confirmed/rejected arrival back into pending. Check inside the
      // write transaction: another tab may have reviewed it since our reactive snapshot loaded.
      const existing = await db.statements.bulkGet(plan.statements.map((st) => st.id));
      const seen = new Set<string>();
      plan.statements = plan.statements.filter((st, i) => {
        if (existing[i] || seen.has(st.id)) return false;
        seen.add(st.id);
        return true;
      });
    }
    if (plan.statements.length > 0) await db.statements.bulkPut(plan.statements);
    await writeStatementChangeLog(plan, sourceId);
  });
  if (plan.statements.length > 0) afterStatementsPersisted(plan, sourceId);
}

/**
 * Persist a source and its already-admitted statements as one durable batch.
 *
 * Workspace queue imports use this boundary before acknowledging their source JSONL rows. Keeping
 * the source, statements, and audit records in one IndexedDB transaction means a failed statement
 * write cannot leave an orphan source or make the filesystem queue look delivered.
 */
export async function persistSourceBatch(
  source: Source,
  plan: PreparedStatementWrite,
): Promise<Statement[]> {
  if (isReadOnly()) throw new Error('Cannot persist a source batch while the official graph is active');
  let sourceInserted = false;
  let committedPlan: PreparedStatementWrite = { ...plan, statements: [] };
  await db.transaction('rw', db.sources, db.statements, db.changelog, async () => {
    // Stable queue ids make this boundary an idempotency receipt across tabs,
    // not only within one module instance. Dexie serializes these read/write
    // transactions, so the later tab observes what the first committed.
    const [existingSource, existingStatements] = await Promise.all([
      db.sources.get(source.id),
      db.statements.bulkGet(plan.statements.map((statement) => statement.id)),
    ]);
    sourceInserted = !existingSource;
    committedPlan = {
      ...plan,
      statements: plan.statements.filter((_, index) => !existingStatements[index]),
      // A blocked row intentionally has no durable statement receipt and remains in the queue.
      // The stable source is its batch receipt instead: once that source exists, retrying the same
      // snapshot must not append the identical content-policy rejection audit forever.
      blocked: sourceInserted ? plan.blocked : [],
    };
    if (sourceInserted) await db.sources.put(source);
    if (committedPlan.statements.length > 0) await db.statements.bulkPut(committedPlan.statements);
    await writeStatementChangeLog(committedPlan, source.id);
  });

  if (sourceInserted) {
    _sources = [source, ..._sources.filter((existing) => existing.id !== source.id)];
    for (const hook of _afterAddSourceHooks) {
      try { hook(source); }
      catch (error) { console.error('[source-batch] after-add-source hook failed:', error); }
    }
  }
  if (committedPlan.statements.length > 0) afterStatementsPersisted(committedPlan, source.id);
  else if (sourceInserted) {
    scheduleAutoSave();
    scheduleWorkspaceTtlExport();
    scheduleDrivePush();
  }
  return committedPlan.statements;
}

/** Atomically replace only the organization produced by purpose-based Analyze. */
export async function persistPurposeOrganization(source: Source, changes: Statement[], initial: Statement[]) {
  if (isReadOnly() || !source.uri.startsWith('analysis://purpose/')) throw new Error('Cannot apply purpose organization here.');
  const plan = await prepareStatementsForWrite(changes, source.id);
  if (plan.blocked.length || plan.statements.length !== changes.length) throw new Error('Organization did not pass statement admission; nothing changed.');
  await db.transaction('rw', db.sources, db.statements, db.changelog, async () => {
    if (isReadOnly()) throw new Error('The active space changed; nothing was applied.');
    const current = await db.statements.bulkGet(initial.map(s => s.id));
    if (current.some((s, i) => !s || JSON.stringify(s) !== JSON.stringify(initial[i]))) throw new Error('Statements changed while Analyze was running. Please retry.');
    const priorSources = new Set((await db.sources.toArray()).filter(s => s.uri.startsWith('analysis://purpose/')).map(s => s.id));
    const previous = (await db.statements.toArray()).filter(s => priorSources.has(s.sourceId) && priorOrganizationStatus(s.status) !== null);
    await db.sources.put(source);
    await db.statements.bulkPut(plan.statements);
    await writeStatementChangeLog(plan, source.id);
    for (const statement of previous) {
      const next = priorOrganizationStatus(statement.status)!;
      await db.statements.put({ ...statement, status: next, updatedAt: Date.now() });
      await logChange({ action: next === 'superseded' ? 'supersede' : 'propose-removal', statementId: statement.id, sourceId: statement.sourceId, before: JSON.stringify({ status: statement.status }), after: JSON.stringify({ status: next }) });
    }
  });
  await loadAll(); scheduleAutoSave(); scheduleWorkspaceTtlExport(); scheduleDrivePush();
}

/**
 * Ingest's terminal write boundary. It deliberately consumes a plan produced by the same
 * admission funnel as addStatements(), so content and archive policy cannot be bypassed merely
 * to obtain atomic source/run persistence. A transaction failure updates no reactive state and
 * commits none of source, accepted statements, changelog entries, or the terminal run.
 */
export async function persistIngestBatch(
  source: Source,
  plan: PreparedStatementWrite,
  terminalRun: ExtractionRun,
): Promise<Statement[]> {
  // A graph switch between preflight and commit must be visible to ingest. Silently returning
  // would leave the already-recorded persist stage looking successful while neither the source
  // nor terminal run was committed.
  if (isReadOnly()) throw new Error('Cannot persist an ingest while the official graph is active');
  const persistedRun = JSON.parse(JSON.stringify(terminalRun)) as ExtractionRun;
  await db.transaction('rw', db.sources, db.statements, db.extractionRuns, db.changelog, async () => {
    await db.sources.put(source);
    if (plan.statements.length > 0) await db.statements.bulkPut(plan.statements);
    await db.extractionRuns.put(persistedRun);
    await writeStatementChangeLog(plan, source.id);
  });

  _sources = withSource(source);
  for (const hook of _afterAddSourceHooks) {
    try {
      hook(source);
    } catch (error) {
      // Post-commit observers are not part of the durable ingest boundary. Re-throwing here would
      // falsely turn a committed run into a failed one.
      console.error('[ingest] after-add-source hook failed:', error);
    }
  }
  if (plan.statements.length > 0) {
    afterStatementsPersisted(plan, source.id);
  } else {
    // A source retained with every candidate policy-held is still a durable ingest result and must
    // reach the same backup/export path, even though it has no pending-review notification.
    scheduleAutoSave();
    scheduleWorkspaceTtlExport();
    scheduleDrivePush();
  }
  return plan.statements;
}

export async function updateStatement(id: string, patch: Partial<Statement>) {
  if (isReadOnly()) return;
  const cur = _statements.find((s) => s.id === id);
  if (!cur) return;
  // Merge and ensure clean object by JSON round-trip
  const merged = { ...cur, ...patch, updatedAt: Date.now() };
  const next = JSON.parse(JSON.stringify(merged)) as Statement;
  await db.statements.put(next);
  _statements = _statements.map((s) => (s.id === id ? next : s));
}

export async function setStatus(id: string, status: ReviewStatus) {
  await setStatuses([{ id, status }]);
}

/**
 * Set several review statuses as one decision and one IndexedDB transaction.
 *
 * Conflict settlement is semantically indivisible: confirming the chosen side while leaving a
 * losing side pending (because a later write failed) asks the human to make the same decision
 * again. Statement rows, audit rows, and trust events therefore commit or roll back together, and
 * reactive state changes only after that durable boundary succeeds.
 */
export async function setStatuses(
  updates: readonly {
    id: string;
    status: ReviewStatus;
    /**
     * Who settled it and through which channel (F199). Optional because the app's own review
     * screen is the settler by default and needs no stamp; a verdict arriving from a terminal or
     * an MCP client MUST carry one, because that is the only thing that keeps "Matt settling
     * through the CLI" distinguishable from "an agent settling its own proposal" (Statement.settledBy).
     */
    settledBy?: { actor: string; channel: string; at: number };
    settledByDecision?: string;
  }[],
) {
  if (isReadOnly()) return;
  const requested = new Map<string, ReviewStatus>();
  const provenance = new Map<string, { settledBy?: { actor: string; channel: string; at: number }; settledByDecision?: string }>();
  for (const update of updates) {
    const prior = requested.get(update.id);
    if (prior && prior !== update.status) {
      throw new Error(`Conflicting statuses requested for statement ${update.id}`);
    }
    requested.set(update.id, update.status);
    if (update.settledBy || update.settledByDecision) {
      provenance.set(update.id, { settledBy: update.settledBy, settledByDecision: update.settledByDecision });
    }
  }
  if (requested.size === 0) return;

  let changed: Array<{ before: Statement; after: Statement }> = [];

  await db.transaction('rw', db.statements, db.changelog, db.trustEvents, async () => {
    // Read inside the transaction. Another tab may have edited the durable row
    // since this module last loaded; replacing it from _statements would erase
    // unrelated fields such as gloss, confidence, or provenance.
    const ids = [...requested.keys()];
    const durable = await db.statements.bulkGet(ids);
    const missing = ids.filter((_, index) => !durable[index]);
    if (missing.length > 0) {
      throw new Error(`Cannot settle missing statement${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}`);
    }

    const now = Date.now();
    changed = durable.flatMap((before, index) => {
      if (!before) return [];
      const status = requested.get(ids[index])!;
      if (before.status === status) return [];
      // Provenance travels with the status, in the same durable write. A settled fact whose
      // settler is unknown is worse than an unsettled one, because it looks accounted for.
      const stamp = provenance.get(ids[index]) ?? {};
      const after = JSON.parse(JSON.stringify({
        ...before, status, updatedAt: now,
        ...(stamp.settledBy ? { settledBy: stamp.settledBy } : {}),
        ...(stamp.settledByDecision ? { settledByDecision: stamp.settledByDecision } : {}),
      })) as Statement;
      return [{ before, after }];
    });
    if (changed.length === 0) return;

    await db.statements.bulkPut(changed.map(({ after }) => after));
    for (const { before, after } of changed) {
      const logAction = after.status === 'confirmed' || after.status === 'refined' ? 'confirm'
        : after.status === 'rejected' ? 'reject'
        : after.status === 'superseded' ? 'supersede'
        : 'confirm'; // pending-removal and others treated as non-destructive
      await logChange({
        action: logAction,
        statementId: before.id,
        sourceId: before.sourceId,
        before: JSON.stringify({ status: before.status }),
        after: JSON.stringify({ status: after.status, ...(after.settledByDecision ? { note: after.settledByDecision } : {}) }),
      });

      if ((after.status === 'confirmed' || after.status === 'refined') && before.status === 'pending') {
        await logTrustEvent({
          sourceId: before.sourceId,
          delta: 0.05,
          reason: 'confirm',
          statementId: before.id,
        });
      } else if (after.status === 'rejected' && before.status === 'pending') {
        await logTrustEvent({
          sourceId: before.sourceId,
          delta: -0.1,
          reason: 'reject',
          statementId: before.id,
        });
      }
    }
  });

  if (changed.length === 0) return;

  const changedById = new Map(changed.map(({ after }) => [after.id, after]));
  const localIds = new Set(_statements.map((statement) => statement.id));
  _statements = [
    ..._statements.map((statement) => changedById.get(statement.id) ?? statement),
    ...changed.map(({ after }) => after).filter((statement) => !localIds.has(statement.id)),
  ];
  scheduleAutoSave();
  scheduleWorkspaceTtlExport();
  scheduleDrivePush();
}

export async function supersede(oldId: string, newSt: Statement) {
  if (isReadOnly()) return;
  const oldSt = _statements.find(s => s.id === oldId);

  await db.transaction('rw', db.statements, async () => {
    const old = await db.statements.get(oldId);
    if (old) {
      const updated = JSON.parse(JSON.stringify({ ...old, status: 'superseded', updatedAt: Date.now() })) as Statement;
      await db.statements.put(updated);
    }
    const cleanNewSt = JSON.parse(JSON.stringify({ ...newSt, supersedes: oldId })) as Statement;
    await db.statements.put(cleanNewSt);
  });

  _statements = _statements.map((s) =>
    s.id === oldId ? JSON.parse(JSON.stringify({ ...s, status: 'superseded', updatedAt: Date.now() })) as Statement : s
  );
  _statements = [..._statements, JSON.parse(JSON.stringify({ ...newSt, supersedes: oldId })) as Statement];

  // Log the supersession
  await logChange({
    action: 'supersede',
    statementId: oldId,
    sourceId: oldSt?.sourceId,
    before: JSON.stringify({ s: oldSt?.s, p: oldSt?.p, o: oldSt?.o }),
    after: JSON.stringify({ s: newSt.s, p: newSt.p, o: newSt.o })
  });
  scheduleAutoSave();
  scheduleWorkspaceTtlExport();
  scheduleDrivePush();
}

export async function deleteStatement(id: string) {
  if (isReadOnly()) return;
  const st = _statements.find(s => s.id === id);
  await db.statements.delete(id);
  _statements = _statements.filter((s) => s.id !== id);

  // Log the deletion
  await logChange({
    action: 'delete',
    statementId: id,
    sourceId: st?.sourceId,
    before: JSON.stringify({ s: st?.s, p: st?.p, o: st?.o })
  });
  scheduleAutoSave();
  scheduleWorkspaceTtlExport();
  scheduleDrivePush();
}

/** Statements awaiting add-confirmation (excludes meta/operation statements). */
export function pendingStatements(): Statement[] {
  return _statements.filter(
    (s) => s.status === 'pending' && s.p.value !== 'urn:kbase:meta/suggests-merge'
  );
}

/** Statements suggested for deletion, awaiting confirmation to reject. */
export function pendingRemovalStatements(): Statement[] {
  return _statements.filter((s) => s.status === 'pending-removal');
}

/** Pending merge-operation statements (special meta-predicate). */
export function pendingMergeStatements(): Statement[] {
  return _statements.filter(
    (s) => s.status === 'pending' && s.p.value === 'urn:kbase:meta/suggests-merge'
  );
}

export function confirmedStatements(): Statement[] {
  return statements().filter((s) => s.status === 'confirmed' || s.status === 'refined');
}

export function statementsForSource(sourceId: string): Statement[] {
  return statements().filter((s) => s.sourceId === sourceId);
}
