<script lang="ts">
  /**
   * A Reckoning — STP workflow (Situation · Target · Proposal)
   *
   * The user briefly describes their situation and target goal.
   * Reckons.AI consults the full graph and produces a traceable proposal:
   * options with graph citations, source trust levels, and a recommendation.
   *
   * Two modes:
   *   form  — text areas, structured step-by-step (desktop/tablet)
   *   voice — minimal input, conversational refinement (mobile/voice-first)
   */

  import OutputList from '$lib/outputs/OutputList.svelte';
  import AiOffNote from '$lib/components/AiOffNote.svelte';
  import AiPermission from '$lib/components/AiPermission.svelte';
  import { aiOn, settings } from '$lib/stores/settings.svelte';
  import { confirmedStatements, statements, sources } from '$lib/stores/kb.svelte';
  import { allTypes } from '$lib/stores/entity-types.svelte';
  import { needsAiPermission, turtleChat, resolveChatProvider, type TurtleChatProvider } from '$lib/integrations/llm/turtle-chat';
  import type { KBContext } from '$lib/types/turtle-chat';
  import { RDF_TYPE } from '$lib/rdf/entity-types';
  import { fade } from 'svelte/transition';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { loaded } from '$lib/stores/kb.svelte';
  import { groupByStanding, newReckoningId, readReckoning, startedReckonings, targetGroups, TARGET_ASSET_TYPES, type ReckoningTarget } from '$lib/rdf/reckoning-entity';
  import { cleanAspects, describeReferences, referenceProblem, type TargetReference } from '$lib/rdf/reckoning-references';
  import ReferencePicker from '$lib/components/ReferencePicker.svelte';
  import { labelFromIRI } from '$lib/rdf/semantic-diff';
  import TrackRecord from '$lib/components/TrackRecord.svelte';
  import { readVersions } from '$lib/rdf/track-record';
  import { judgeVersion, saveReckoning, saveProposal } from '$lib/stores/reckoning.svelte';
  import { onMount } from 'svelte';
  import { useGenerationJobs } from '$lib/stores/generation-jobs.svelte';
  import OptionDecision from '$lib/components/OptionDecision.svelte';
  import { readStoredProposal } from '$lib/rdf/reckoning-accept';
  import { ACTION_STATUS } from '$lib/rdf/proposal';
  import { decisionNav, storedDecisions, writtenOptions } from '$lib/rdf/reckoning-written';
  import { icon2dOverrides } from '$lib/stores/icon2d-overrides.svelte';
  import { parseProposalReply, PROPOSAL_SYSTEM_PROMPT, PROPOSAL_PURPOSE } from '$lib/rdf/reckoning-proposal';

  type Step = 'situation' | 'target' | 'confirm' | 'proposal' | 'done' | 'technical';
  type Mode = 'form' | 'voice';

  let mode = $state<Mode>('form');
  let step = $state<Step>('situation');

  let situation = $state('');

  // F223.12.1: the situation is chosen from facts (here, or on the canvas) and a sentence is added.
  // The choice is kept as a Reckoning entity, named in the address as ?r=, so a reload restores it.
  let chosen = $state<string[]>([]);
  let reckoningId = $state<string | null>(null);
  let search = $state('');
  let saveNote = $state<string | null>(null);
  let restoredFor: string | null = null;

  // F336.1: the target is any of these together, and each part is optional: facts that must hold, an asset to
  // make, real examples to be like, and a written outcome. Kept on the same entity.
  let wants = $state({ statements: false, asset: false, references: false });
  let targetIds = $state<string[]>([]);
  let targetAssetType = $state<string | null>(null);
  let targetEntity = $state<string | null>(null);
  let references = $state<TargetReference[]>([]);
  let targetSearch = $state('');
  let target = $state('');

  const entityLabels = $derived.by(() => {
    const m = new Map<string, string>();
    for (const st of statements()) {
      if (st.p.value === 'http://www.w3.org/2000/01/rdf-schema#label' && st.s.kind === 'iri' && st.status !== 'rejected') m.set(st.s.value, st.o.value);
    }
    return m;
  });
  const labelOf = (iri: string) => entityLabels.get(iri) ?? labelFromIRI(iri);
  const groups = $derived(groupByStanding(statements(), search, labelOf, new Set(chosen)));
  const chosenRows = $derived(chosen.map((id) => statements().find((st) => st.id === id)).filter((st) => !!st));
  const describe = (st: (typeof chosenRows)[number]) =>
    `${labelOf(st.s.value)} ${labelOf(st.p.value)} ${st.o.kind === 'iri' ? labelOf(st.o.value) : st.o.value}`;
  const canContinue = $derived(chosen.length > 0 || situation.trim().length >= 10);
  /** The situation as the proposal prompt reads it: the chosen facts, then the sentence. */
  const situationText = $derived(
    [...chosenRows.map((st) => `- ${describe(st)}`), situation.trim()].filter(Boolean).join('\n')
  );

  const targetPicks = $derived(targetGroups(statements(), targetSearch, labelOf, new Set(targetIds)));
  const targetRows = $derived(wants.statements ? targetIds.map((id) => statements().find((st) => st.id === id)).filter((st) => !!st) : []);
  const assetLabel = $derived(wants.asset ? (TARGET_ASSET_TYPES.find((a) => a.iri === targetAssetType)?.label ?? '') : '');
  /** What the situation is about: one of these is what gets made or changed. */
  const situationEntities = $derived([...new Set(chosenRows.filter((st) => st.s.kind === 'iri').map((st) => st.s.value))].map((iri) => ({ iri, label: labelOf(iri) })));
  /** Names here that a real example can be linked to: documents first, then entities. */
  const knownNames = $derived.by(() => {
    const m = new Map<string, string>();
    for (const x of sources()) if (!x.id.startsWith('reckoning-') && !m.has(x.title)) m.set(x.title, `urn:kbase:source/${x.id}`);
    for (const [iri, name] of entityLabels) if (!iri.startsWith('urn:kbase:concept/reckoning-') && !m.has(name)) m.set(name, iri);
    return m;
  });
  const targetChoice = $derived<ReckoningTarget>({
    statementIds: wants.statements ? targetIds : [],
    assetType: wants.asset ? targetAssetType : null,
    note: target.trim(),
    entity: wants.references ? targetEntity : null,
    references: wants.references ? references.map((x) => ({ ...x, aspects: cleanAspects(x.aspects) })) : [],
  });
  const targetReady = $derived.by(() => {
    const has = [targetRows.length > 0, !!assetLabel, wants.references && references.length > 0, target.trim().length >= 10];
    return has.some(Boolean) && !(wants.references && references.some(referenceProblem));
  });
  /** The target as the proposal prompt reads it. */
  const targetText = $derived(
    [
      ...targetRows.map((st) => st.needsObject ? `Answer this open question: ${st.question ?? describe(st)}` : `This must be true: ${describe(st)}`),
      assetLabel ? `Make this asset: ${assetLabel}` : '',
      targetChoice.entity ? `This is about: ${labelOf(targetChoice.entity)}` : '',
      describeReferences(targetChoice.references),
      target.trim(),
    ].filter(Boolean).join('\n')
  );
  const pickTarget = (id: string) => { targetIds = targetIds.includes(id) ? targetIds.filter((x) => x !== id) : [...targetIds, id]; };
  function openReferences(on: boolean) {
    if (on && !targetEntity && situationEntities.length === 1) targetEntity = situationEntities[0].iri;
  }

  function toggle(id: string) {
    chosen = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
  }

  async function keepSituation() {
    saveNote = null;
    if (chosen.length === 0) return;
    const id = reckoningId ?? newReckoningId();
    try {
      const ok = await saveReckoning(id, chosen, situation, targetChoice);
      if (!ok) { saveNote = 'This data is read-only, so the Reckoning was not saved.'; return; }
      reckoningId = id;
      // SvelteKit 3 renamed goto's options: replaceState -> replace, and keepFocus/noScroll are
      // gone, folded into one `reset` flag (true resets scroll AND focus; false leaves both alone).
      await goto(`?r=${id}`, { replace: true, reset: false });
    } catch (e) {
      saveNote = `The Reckoning could not be saved: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  async function continueToConfirm() {
    if (reckoningId) await keepSituation();
    step = 'confirm';
  }

  async function continueToTarget() {
    await keepSituation();
    step = 'target';
  }

  // Restore from the entity once your facts have loaded (the canvas action and a reload both arrive here).
  $effect(() => {
    const id = page.url.searchParams.get('r');
    if (!id && restoredFor !== null) {
      restoredFor = null;
      reckoningId = null;
      written = null;
      saveNote = null;
      step = 'situation';
    }
    if (!id || restoredFor === id || !loaded()) return;
    restoredFor = id;
    const found = readReckoning(statements(), id);
    if (!found) { saveNote = 'That Reckoning was not found.'; return; }
    reckoningId = id;
    chosen = found.statementIds.filter((sid) => statements().some((st) => st.id === sid));
    situation = found.note;
    target = found.target.note;
    targetIds = found.target.statementIds.filter((sid) => statements().some((st) => st.id === sid));
    targetAssetType = found.target.assetType;
    targetEntity = found.target.entity;
    references = found.target.references;
    wants = { statements: targetIds.length > 0, asset: !!targetAssetType, references: references.length > 0 };
    if (wants.statements || wants.asset || wants.references || found.target.note) step = 'target';
    // F312: a Reckoning that already holds a proposal (written by a generator or an earlier session) shows it.
    const options = writtenOptions(statements(), id, icon2dOverrides());
    if (options.length > 0) {
      written = { options, blocked: [], warnings: [], rows: 0 };
      step = 'done';
    }
    const missing = found.statementIds.length - chosen.length + found.target.statementIds.length - targetIds.length;
    if (missing > 0) saveNote = `${missing} chosen statement${missing === 1 ? ' is' : 's are'} no longer here.`;
  });
  // Accepting an option may queue jobs: find the local runner while this page is open.
  onMount(() => useGenerationJobs());
  let proposal = $state('');
  /** F312: the decisions of this knowledge base that already hold a proposal, offered before a new Reckoning is started. */
  const openDecisions = $derived(storedDecisions(statements()));
  /** Started here or on the canvas, and not yet proposed on. */
  const started = $derived(startedReckonings(statements(), new Set(openDecisions.map((d) => d.id))));
  /**
   * F312: move between decisions in ONE tab (Matt, 2026-11-26: "could not navigate between them. So, I right click
   * open in new tab all of the different proposals ... my Ubuntu went OOM"). Settled = accepted (active) or completed.
   */
  const isSettled = (status: string) => status === ACTION_STATUS.active || status === ACTION_STATUS.completed;
  const nav = $derived(reckoningId ? decisionNav(openDecisions, reckoningId, isSettled) : null);
  const openDecision = (id: string | null) => { if (id) goto(`?r=${encodeURIComponent(id)}`); };
  // Once this decision is settled, the way on is lit: one click to the next undecided decision.
  const settledHere = $derived(!!(reckoningId && openDecisions.find((x) => x.id === reckoningId && isSettled(x.status))));
  /** F312: each option's picture (its candidate entity's icon), read live so it appears once its icons have loaded. */
  const optionImages = $derived(reckoningId ? new Map(writtenOptions(statements(), reckoningId, icon2dOverrides()).map((o) => [o.id, o.image])) : new Map<string, string>());
  /** The proposal's own state, read from its stored rows so it stays right after a reload and after each decision. */
  const proposalLine = $derived.by(() => {
    const stored = reckoningId ? readStoredProposal(statements(), reckoningId) : null;
    const n = written?.options.length ?? 0;
    if (stored?.proposal.status === ACTION_STATUS.completed) return 'Completed: the target is reached by statements you confirmed.';
    if (stored?.proposal.status === ACTION_STATUS.active) return 'You accepted an option. This proposal is active until its target is reached.';
    return `${n} options are now in your data as proposals. Nothing is confirmed and no job has been queued.`;
  });
  /** F223.12.3: what the structured proposal wrote into the knowledge base, kept so the card can point at it. */
  type WrittenOption = { id: string; image?: string; label: string; rationale: string; recommended: boolean; statements: number; jobs: number; missing: number; cites: string[] };
  let written = $state<{ options: WrittenOption[]; blocked: string[]; warnings: string[]; rows: number } | null>(null);
  /** Filled when the structured path was not usable and the prose below is the fallback. */
  let proseReason = $state<string | null>(null);
  let technicalDetail = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);

  // Conversational voice mode state
  type VoiceMsg = { role: 'user' | 'assistant'; text: string };
  let conversation = $state<VoiceMsg[]>([]);
  let voiceInput = $state('');
  let voiceStep = $state<'situation' | 'target' | 'proposal'>('situation');

  const RECKONING_SYSTEM_PROMPT = `You are Reckons.AI's decision advisor. Generate a Proposal from the user's Situation and Target using ONLY facts in their personal graph.

OUTPUT RULES:
- Start with an OVERVIEW in plain, everyday language — no jargon, no technical terms, no raw URIs or IRI strings.
- Use the entity LABEL (e.g. "Shared Notes", "Company Alpha") never the raw IRI (e.g. "urn:kbase:...") in the main proposal text.
- Each option must state a concrete next action the user can take, not just a graph citation.
- Do NOT include <kb-actions> blocks in this response.
- Cite only facts in the graph snapshot. Do not invent.
- Keep total response under 450 words. Plain text only — no markdown, no asterisks.
- End with a prompt inviting the user to ask for technical depth.

FORMAT (use these exact section labels):

OVERVIEW
[2-3 sentences. In plain language: what does your graph tell you about this situation and what is the bottom-line recommendation?]

Option A: [plain-language title]
Basis: [which graph knowledge supports this, described in plain language] — Source: [source name]
Action: [specific first step the user should take]
Consideration: [one practical risk or tradeoff]

Option B: [plain-language title]
Basis: [plain-language graph support] — Source: [source name]
Action: [specific first step]
Consideration: [practical tradeoff]

Recommendation: [2-3 sentences, direct and practical. If the graph doesn't cover relevant areas, note what additional sources could strengthen the analysis — but remember that absence of a fact in this graph doesn't mean it's untrue, just not yet captured.]

Confidence: [high / medium / low] — [brief reason, noting if confidence is limited by graph scope rather than contradictory evidence]

Ask for more: Reply "show technical details" to see the full graph entity references, predicate names, and IRI citations behind this proposal.`;

  const VOICE_RECKONING_PROMPT = `You are a concise AI decision advisor for Reckons.AI.

You are in VOICE MODE — conversational, brief, spoken language only.
No markdown, no bullet points, no asterisks. Short sentences.

Current conversation state will be provided. Your job:
1. If situation is not confirmed: ask "What's your situation in one sentence?"
2. If target is not confirmed: ask "What are you trying to achieve?"
3. When both are confirmed: generate a brief spoken proposal (under 120 words) citing graph facts.

After proposing, ask: "Does that work for you, or should I adjust?"`;

  function buildKBContext(): KBContext {
    const stmts = confirmedStatements();
    const allStmts = statements();
    const tm = allTypes();

    const bySubject = new Map<string, typeof stmts>();
    const typedIris = new Set<string>();
    const typeDefIris = new Set<string>();

    for (const st of stmts) {
      if (st.s.kind === 'iri') {
        if (!bySubject.has(st.s.value)) bySubject.set(st.s.value, []);
        bySubject.get(st.s.value)!.push(st);
        if (st.p.value === RDF_TYPE) typedIris.add(st.s.value);
      }
      if (st.o.kind === 'iri' && st.p.value === RDF_TYPE) typeDefIris.add(st.o.value);
    }

    const untypedEntityCount = [...bySubject.keys()].filter(iri => !typedIris.has(iri)).length;
    const manualStatementCount = allStmts.filter(s =>
      (s.status === 'confirmed' || s.status === 'refined') && s.sourceId === 'manual'
    ).length;

    const typesPresent = new Set<string>();
    const sampleEntities: KBContext['sampleEntities'] = [];

    const sorted = [...bySubject.entries()]
      .sort(([iriA, a], [iriB, b]) => {
        const aU = !typedIris.has(iriA) ? -1 : 0;
        const bU = !typedIris.has(iriB) ? -1 : 0;
        return aU - bU || b.length - a.length;
      })
      .slice(0, 30); // more context for reckoning

    for (const [iri, sts] of sorted) {
      const typeStmt = sts.find(s => s.p.value === RDF_TYPE);
      const typeIri = typeStmt?.o.value ?? null;
      const typeDef = typeIri ? tm.find(t => t.iri === typeIri) : null;
      if (typeDef) typesPresent.add(typeDef.label);

      const labelStmt = sts.find(s => s.p.value === 'http://www.w3.org/2000/01/rdf-schema#label');
      const label = labelStmt?.o.value ?? iri.split('/').pop() ?? iri;

      sampleEntities.push({
        iri,
        label,
        type: typeDef?.label ?? null,
        predicates: sts
          .filter(s => s.p.value !== RDF_TYPE)
          .slice(0, 5)
          .map(s => `${s.p.value.split('/').pop()} → ${s.o.value.slice(0, 60)}`)
      });
    }

    return {
      statementCount: stmts.length,
      sourceCount: sources().length,
      typesPresent: [...typesPresent],
      untypedEntityCount,
      manualStatementCount,
      sampleEntities
    };
  }

  function getProvider(): { provider: TurtleChatProvider; apiKey: string; model?: string; ollamaBaseUrl?: string; reckonsBaseUrl?: string; consent: 'granted' | 'declined' | undefined } {
    const s = settings();
    return {
      ...resolveChatProvider(s),
      ollamaBaseUrl: s.ollamaBaseUrl,
      reckonsBaseUrl: s.reckonsBaseUrl,
      consent: s.aiUsageConsent,
    };
  }

  // What the person asked for while no model may see their facts yet. The question shows where they asked, and yes carries on.
  let waiting = $state<(() => void) | null>(null);
  function askFirst(then: () => void): boolean {
    const p = getProvider();
    if (!needsAiPermission(p.provider, p.consent)) return false;
    error = null;
    waiting = then;
    return true;
  }
  function carryOn() { const go = waiting; waiting = null; go?.(); }

  async function generateProposal() {
    if (askFirst(generateProposal)) return;
    busy = true;
    error = null;
    proposal = '';
    written = null;
    proseReason = null;
    step = 'proposal';

    try {
      const prov = getProvider();
      const kbContext = buildKBContext();

      // The structured path: ask for JSON, refuse anything malformed, write pending rows.
      const numbered = chosenRows.map((st) => `{{${st.id}}} ${describe(st)}`).join('\n');
      const structured = await turtleChat({
        ...prov,
        messages: [{
          role: 'user',
          content: `SITUATION STATEMENTS:\n${numbered || '(none chosen)'}\n\nSITUATION NOTE:\n${situation.trim() || '(none)'}\n\nTARGET:\n${targetText}\n\nReply with the JSON object only.`
        }],
        kbContext,
        customPrompt: PROPOSAL_SYSTEM_PROMPT,
        purpose: PROPOSAL_PURPOSE,
      });
      const parsed = parseProposalReply(structured.message, chosen);
      let reason: string | null = null;
      if (parsed.ok) {
        const id = reckoningId ?? newReckoningId();
        if (!reckoningId) {
          const saved = await saveReckoning(id, chosen, situation, targetChoice);
          if (saved) reckoningId = id;
        }
        const result = reckoningId ? await saveProposal(reckoningId, parsed.proposal, parsed.warnings) : null;
        if (result) {
          written = {
            options: parsed.proposal.options.map((o, i) => {
              const po = result.proposal.options[i];
              return { id: po.id, label: o.label, rationale: o.rationale, recommended: po.id === result.proposal.recommendedId,
                statements: o.statements.length, jobs: o.jobs.length, missing: o.missingInputs.length, cites: o.citations };
            }),
            blocked: result.blocked.map((b) => `${b.what}: ${b.reasons.join(', ')}`),
            warnings: result.warnings.map((w) => w.message),
            rows: result.written,
          };
          step = 'done';
          return;
        }
        reason = 'This data is read-only, so nothing could be written.';
      } else {
        reason = parsed.reason;
      }

      // Fallback: the model's reply could not be used as a proposal, so say why and offer the prose summary instead.
      proseReason = reason;
      const result = await turtleChat({
        ...prov,
        messages: [{
          role: 'user',
          content: `SITUATION:\n${situationText}\n\nTARGET:\n${targetText}\n\nPlease generate a structured proposal based on my graph.`
        }],
        kbContext,
        customPrompt: RECKONING_SYSTEM_PROMPT
      });

      proposal = result.message;
      step = 'done';
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      step = 'confirm';
    } finally {
      busy = false;
    }
  }

  async function generateTechnicalDetail() {
    if (askFirst(generateTechnicalDetail)) return;
    busy = true;
    error = null;
    step = 'technical';

    const TECHNICAL_PROMPT = `The user has asked for the technical details behind the proposal you just generated.

Provide a TECHNICAL ADDENDUM that lists, for each option and the recommendation:
- The exact entity IRIs referenced (e.g. <urn:kbase:person/shelly>)
- The predicate IRIs used (e.g. <urn:kbase:predicate/has-note>)
- The object values (IRI or literal)
- The source IRI or ID

Format each reference as:
  Entity: <iri> — Label: "label"
  Predicate: <iri>
  Object: <value>
  Source: <source name or id>

Keep it concise. This is a technical reference appendix to the plain-language proposal.
Do NOT include <kb-actions> blocks.`;

    try {
      const prov = getProvider();
      const kbContext = buildKBContext();
      const result = await turtleChat({
        ...prov,
        messages: [
          {
            role: 'user',
            content: `SITUATION:\n${situationText}\n\nTARGET:\n${targetText}\n\nPlease generate a structured proposal based on my graph.`
          },
          { role: 'assistant', content: proposal },
          { role: 'user', content: 'show technical details' }
        ],
        kbContext,
        customPrompt: TECHNICAL_PROMPT
      });
      technicalDetail = result.message;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      step = 'done';
    } finally {
      busy = false;
    }
  }

  async function sendVoiceMessage() {
    const text = voiceInput.trim();
    if (!text) return;
    if (askFirst(sendVoiceMessage)) return;
    voiceInput = '';
    conversation = [...conversation, { role: 'user', text }];

    // Update S or T from conversation based on current step
    if (voiceStep === 'situation') situation = text;
    else if (voiceStep === 'target') target = text;

    busy = true;
    error = null;

    try {
      const prov = getProvider();
      const kbContext = buildKBContext();

      const msgs = conversation.map(m => ({ role: m.role, content: m.text }));
      // Append context about current S/T state
      msgs.push({
        role: 'user',
        content: `[Current state: situation="${situation}", target="${target}", step="${voiceStep}"]`
      });

      const result = await turtleChat({
        ...prov,
        messages: msgs,
        kbContext,
        customPrompt: VOICE_RECKONING_PROMPT,
        voiceMode: true
      });

      conversation = [...conversation, { role: 'assistant', text: result.message }];

      // Advance step based on content
      if (voiceStep === 'situation' && situation.length > 5) voiceStep = 'target';
      else if (voiceStep === 'target' && target.length > 5) voiceStep = 'proposal';
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  function reset() {
    waiting = null;
    situation = '';
    chosen = [];
    reckoningId = null;
    target = '';
    wants = { statements: false, asset: false, references: false };
    targetIds = [];
    targetAssetType = null;
    targetEntity = null;
    references = [];
    proposal = '';
    written = null;
    proseReason = null;
    technicalDetail = '';
    conversation = [];
    voiceInput = '';
    voiceStep = 'situation';
    step = 'situation';
    error = null;
  }

  const kbSize = $derived(confirmedStatements().length);
  const hasKB = $derived(kbSize > 0);
  // F336.3: what is being made has versions with pictures, so they are shown beside the examples.
  const versions = $derived(targetEntity ? readVersions(statements(), targetEntity).filter((v) => v.pictures.length > 0) : []);
  let others = $state(false);
  /** What a new meme, picture or document is about: the target's own thing, or the one that was selected in the view. */
  const makeAbout = $derived(targetEntity || page.url.searchParams.get('about') || '');
  const compared = $derived(references.filter((r) => !referenceProblem(r)));
</script>

<header class="head">
  <p class="kicker mono">STP framework</p>
  <h1>A Reckoning</h1>
  <p class="sub">Describe your situation and target. Reckons.AI consults your knowledge graph and proposes a traceable path forward.</p>

  <!-- F58.14: an answer in words is one kind of output. The others open their own editor beside the canvas, as a story step does. -->
  <nav class="outputs" aria-label="What should come out?"><span>What should come out?</span><span class="mode-btn active" aria-current="true">A proposal</span><button type="button" class="mode-btn" aria-expanded={others} onclick={() => (others = !others)}>Make something new {others ? '▴' : '▾'}</button>
    {#if others}<div class="kinds"><OutputList href={(o) => `/?make=${o}${makeAbout ? `&sel=${encodeURIComponent(`i:${makeAbout}`)}` : ''}`} /></div>{/if}</nav>

  <div class="mode-toggle">
    <button class="mode-btn" class:active={mode === 'form'}  onclick={() => { mode = 'form';  reset(); }}>form</button>
    {#if aiOn('reckon')}<button class="mode-btn" class:active={mode === 'voice'} onclick={() => { mode = 'voice'; reset(); }}>voice / chat</button>{/if}
  </div>
</header>

{#if !hasKB}
  <div class="empty-kb">
    <span class="empty-icon">☷</span>
    <p>Your graph is empty.</p>
    <p class="hint">Ingest at least one source before running a Reckoning — the proposal draws only on facts you've verified.</p>
    <a href="/ingest" class="btn-ingest">Ingest a source →</a>
  </div>

{:else if mode === 'form'}
  <!-- FORM MODE: structured step-by-step -->

  <div class="steps-indicator">
    {#each [['situation','S','01'], ['target','T','02'], ['confirm','','03'], ['proposal','','→'], ['done','','✓']] as [s, abbr, num]}
      <div class="step-dot" class:active={step === s} class:done={['done'].includes(step) && s !== 'done' || step === 'proposal' && s === 'confirm'}></div>
    {/each}
  </div>

  {#if reckoningId && targetEntity && versions.length > 0 && compared.length > 0}
    <section class="card">
      <h3>How close is it?</h3>
      <p class="stp-desc track-desc">Every version beside the real example it should be like. What the checks read and what you say are kept apart, and only what you say counts.</p>
      <TrackRecord reckoning={reckoningId} references={compared} {versions} onjudge={(v, aspect, verdict) => judgeVersion(reckoningId!, targetEntity!, v.iri, aspect, verdict)} />
    </section>
  {/if}

  {#if step === 'situation' && !reckoningId && openDecisions.length > 0}
    <section class="card" data-testid="open-decisions">
      <div class="stp-header">
        <span class="stp-num mono">?</span>
        <div>
          <h3>Decisions waiting here</h3>
          <p class="stp-desc">Each one already holds options. Open one to look at them and accept one.</p>
        </div>
      </div>
      <ul class="pick-list">
        {#each openDecisions as d (d.id)}
          <li><a data-testid="open-decision" href={`?r=${encodeURIComponent(d.id)}`}>{d.label}</a> <span class="mono">{d.status.replace(/^.*\//, '')}</span></li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if step === 'situation' && !reckoningId && started.length > 0}
    <section class="card" data-testid="started-reckonings">
      <h3>Started here, with no proposal yet</h3>
      <ul class="pick-list">
        {#each started.slice(0, 8) as d (d.id)}<li class="pick-row"><a href={`?r=${encodeURIComponent(d.id)}`}>{d.label}</a></li>{/each}
      </ul>
    </section>
  {/if}

  {#if step === 'situation' || step === 'target' || step === 'confirm'}
    <section class="card">
      <div class="stp-header">
        <span class="stp-num mono">01</span>
        <div>
          <h3>Situation</h3>
          <p class="stp-desc">Where are you now? What's the context?</p>
        </div>
      </div>
      {#if step === 'situation'}
        <div class="pick" data-testid="situation-picker">
          <input class="pick-search" type="search" placeholder="Search statements…" aria-label="Search statements" bind:value={search} />
          {#each groups as g (g.standing)}
            <h4 class="pick-head mono">{g.label} ({g.rows.length})</h4>
            <ul class="pick-list">
              {#each g.rows.slice(0, 40) as st (st.id)}
                <li>
                  <label class="pick-row">
                    <input type="checkbox" checked={chosen.includes(st.id)} onchange={() => toggle(st.id)} />
                    <span>{describe(st)}</span>
                  </label>
                </li>
              {/each}
            </ul>
            {#if g.rows.length > 40}<p class="stp-desc">Showing 40 of {g.rows.length}. Search to narrow them.</p>{/if}
          {/each}
          {#if groups.length === 0}<p class="stp-desc">No statements match.</p>{/if}
        </div>
        <p class="stp-desc" data-testid="chosen-count">{chosen.length} statement{chosen.length === 1 ? '' : 's'} chosen. Add a sentence below if it helps.</p>
      {:else if chosenRows.length > 0}
        <ul class="pick-list">{#each chosenRows as st (st.id)}<li class="pick-row"><span>{describe(st)}</span></li>{/each}</ul>
      {/if}
      <textarea
        class="stp-input"
        bind:value={situation}
        placeholder="e.g. I'm evaluating two ML frameworks for a production recommendation system. Team has 3 engineers, deadline is 6 weeks."
        rows="4"
        data-testid="situation-text"
        disabled={step === 'confirm'}
      ></textarea>
      {#if step === 'situation'}
        <button class="btn-next" data-testid="situation-next" disabled={!canContinue} onclick={continueToTarget}>
          Next: Target →
        </button>
        {#if saveNote}<p class="error-msg">{saveNote}</p>{/if}
      {/if}
    </section>
  {/if}

  {#if step === 'target' || step === 'confirm'}
    <section class="card" transition:fade={{ duration: 150 }}>
      <div class="stp-header">
        <span class="stp-num mono">02</span>
        <div>
          <h3>Target</h3>
          <p class="stp-desc">What should be true when this is done? Choose as many as you need. The more that can be checked, the better.</p>
        </div>
      </div>
      {#if step === 'target'}
        <div class="kind-row" role="group" aria-label="Parts of the target">
          <label><input type="checkbox" bind:checked={wants.statements} /> Statements that must be true</label>
          <label><input type="checkbox" bind:checked={wants.references} onchange={(e) => openReferences(e.currentTarget.checked)} /> Be like something real</label>
          <label><input type="checkbox" bind:checked={wants.asset} /> Make an asset</label>
        </div>
        {#if wants.statements}
          <div class="pick" data-testid="target-picker">
            <input class="pick-search" type="search" placeholder="Search questions and statements…" aria-label="Search the target" bind:value={targetSearch} />
            {#each targetPicks as g (g.standing)}
              <h4 class="pick-head mono">{g.label} ({g.rows.length})</h4>
              <ul class="pick-list">
                {#each g.rows.slice(0, 40) as st (st.id)}
                  <li>
                    <label class="pick-row">
                      <input type="checkbox" checked={targetIds.includes(st.id)} onchange={() => pickTarget(st.id)} />
                      <span>{st.needsObject ? (st.question ?? describe(st)) : describe(st)}</span>
                    </label>
                  </li>
                {/each}
              </ul>
              {#if g.rows.length > 40}<p class="stp-desc">Showing 40 of {g.rows.length}. Search to narrow them.</p>{/if}
            {/each}
            {#if targetPicks.length === 0}<p class="stp-desc">Nothing matches.</p>{/if}
          </div>
          <p class="stp-desc hint-line">Something that is not here yet? <a href="/ingest?mode=triples">Write it as a statement</a> and leave it unconfirmed: it counts as reached once you confirm it.</p>
        {/if}
        {#if wants.references}<ReferencePicker bind:references bind:entity={targetEntity} known={knownNames} entities={situationEntities} />{/if}
        {#if wants.asset}
          <div class="kind-row" role="radiogroup" aria-label="Kind of asset">
            {#each TARGET_ASSET_TYPES as a (a.iri)}
              <label><input type="radio" name="target-asset" value={a.iri} bind:group={targetAssetType} /> {a.label}</label>
            {/each}
          </div>
        {/if}
      {/if}
      <textarea
        class="stp-input"
        bind:value={target}
        aria-label="The outcome, in your own words"
        placeholder={wants.asset ? 'Describe what it should show (this becomes the generation prompt).' : wants.statements || wants.references ? 'Anything else, in your own words (optional).' : 'e.g. Choose the framework that minimizes engineering risk while giving us the best fit for our team.'}
        rows="3"
        disabled={step === 'confirm'}
      ></textarea>
      {#if step === 'target'}
        <div class="btn-row">
          <button class="btn-back" onclick={() => step = 'situation'}>← Back</button>
          <button class="btn-next" data-testid="target-next" disabled={!targetReady} onclick={continueToConfirm}>
            Review →
          </button>
        </div>
      {/if}
    </section>
  {/if}

  {#if step === 'confirm'}
    <section class="card confirm-card" transition:fade={{ duration: 150 }}>
      <div class="stp-header">
        <span class="stp-num mono">03</span>
        <div>
          <h3>Confirm</h3>
          <p class="stp-desc">Review your inputs. The proposal draws only on your verified graph ({kbSize} facts).</p>
        </div>
      </div>

      <div class="confirm-preview">
        <div class="confirm-row">
          <span class="confirm-label mono">situation</span>
          <p class="lines">{situationText}</p>
        </div>
        <div class="confirm-row">
          <span class="confirm-label mono">target</span>
          <p class="lines">{targetText}</p>
        </div>
        <div class="confirm-row">
          <span class="confirm-label mono">graph context</span>
          <p>{kbSize} confirmed facts · {sources().length} source{sources().length !== 1 ? 's' : ''}</p>
        </div>
      </div>

      {#if error}
        <p class="error-msg">{error}</p>
      {/if}
      {#if waiting && aiOn('reckon')}<div class="ask"><AiPermission who="A proposal is written" allowLabel="Allow and generate" ongranted={carryOn} /></div>{/if}

      {#if !aiOn('reckon')}<AiOffNote feature="reckon" what="A proposal is written by AI, from your facts." />{/if}

      <div class="btn-row">
        <button class="btn-back" onclick={() => { waiting = null; step = 'target'; }}>← Edit</button>
        {#if aiOn('reckon') && !waiting}<button class="btn-reckon" data-testid="generate-proposal" disabled={busy} onclick={generateProposal}>
          {busy ? 'Consulting graph…' : 'Generate Proposal'}
        </button>{/if}
      </div>
    </section>
  {/if}

  {#if step === 'proposal'}
    <section class="card" transition:fade={{ duration: 200 }}>
      <div class="stp-header">
        <span class="stp-num accent mono">→</span>
        <div>
          <h3>Generating…</h3>
          <p class="stp-desc">Consulting your knowledge graph.</p>
        </div>
      </div>
      <div class="thinking-bars">
        <div class="bar"></div>
        <div class="bar"></div>
        <div class="bar"></div>
      </div>
    </section>
  {/if}

  {#if step === 'done' && written}
    {#if nav}
      <nav class="decision-nav" aria-label="Decisions" data-testid="decision-nav">
        <button class="dn-btn" onclick={() => openDecision(nav.prev)} disabled={!nav.prev} aria-label="Previous decision">← Previous</button>
        <span class="dn-pos mono" data-testid="decision-position">Decision {nav.index + 1} of {nav.total} · {nav.undecided} undecided</span>
        <button class="dn-btn" onclick={() => openDecision(nav.next)} disabled={!nav.next} aria-label="Next decision">Next →</button>
        <button class="dn-btn primary" class:lit={settledHere} onclick={() => openDecision(nav.nextUndecided)} disabled={!nav.nextUndecided} data-testid="next-undecided">Next undecided →</button>
        <a class="dn-all mono" href="/reckoning">all decisions</a>
      </nav>
      {#if settledHere && nav.nextUndecided}<p class="dn-note" role="status">Decided. {nav.undecided} left: <button class="dn-link" onclick={() => openDecision(nav.nextUndecided)}>go to the next one →</button></p>{/if}
    {/if}
    <section class="card proposal-card" data-testid="proposal-written" transition:fade={{ duration: 200 }}>
      <div class="stp-header">
        <span class="stp-num ok mono">✓</span>
        <div>
          <h3>Proposal</h3>
          <p class="stp-desc" data-testid="proposal-status">{proposalLine}</p>
        </div>
      </div>
      <div class="proposal-body">
        {#each written.options as o (o.id)}
          <div class="proposal-option" data-testid="proposal-option">
            {#if optionImages.get(o.id)}<img class="option-image" data-testid="option-image" src={optionImages.get(o.id)} alt={o.label} />{/if}
            <p class="proposal-section">{o.label}{o.recommended ? ' (recommended)' : ''}</p>
            <p class="proposal-text">{o.rationale}</p>
            <p class="proposal-detail mono">{o.statements} proposed statement{o.statements === 1 ? '' : 's'} · {o.jobs} proposed job{o.jobs === 1 ? '' : 's'} · {o.missing} missing input{o.missing === 1 ? '' : 's'}</p>
            <a class="btn-technical" href={`/?focus=${encodeURIComponent(o.id)}${o.cites.length ? `&cite=${o.cites.map(encodeURIComponent).join(',')}` : ''}`}>Show on the canvas</a>
            <OptionDecision optionId={o.id} />
          </div>
        {/each}
        {#each written.warnings as w}<p class="proposal-detail mono">{w}</p>{/each}
        {#each written.blocked as b}<p class="error-msg">Not written (content safety): {b}</p>{/each}
      </div>
      <div class="btn-row">
        <button class="btn-back" onclick={reset}>New Reckoning</button>
        <button class="btn-next" onclick={() => { step = 'confirm'; written = null; }}>Refine inputs →</button>
      </div>
    </section>
  {/if}

  {#if (step === 'done' || step === 'technical') && proposal}
    <section class="card proposal-card" transition:fade={{ duration: 200 }}>
      <div class="stp-header">
        <span class="stp-num ok mono">✓</span>
        <div>
          <h3>Proposal</h3>
          <p class="stp-desc">Based on {kbSize} verified statements.</p>
        </div>
      </div>
      {#if proseReason}
        <p class="error-msg" data-testid="prose-fallback">Written summary only: nothing was added to your data. The model's structured reply was not usable ({proseReason})</p>
      {/if}

      <div class="proposal-body">
        {#each proposal.split('\n') as line}
          {#if line.trim()}
            {#if line.startsWith('OVERVIEW')}
              <p class="proposal-section">Overview</p>
            {:else if line.startsWith('Option') || line.startsWith('Recommendation') || line.startsWith('Confidence') || line.startsWith('Ask for more')}
              <p class="proposal-section">{line}</p>
            {:else if line.startsWith('Basis:') || line.startsWith('Consideration:') || line.startsWith('Action:')}
              <p class="proposal-detail mono">{line}</p>
            {:else}
              <p class="proposal-text">{line}</p>
            {/if}
          {/if}
        {/each}
      </div>

      {#if step === 'technical' && busy}
        <div class="thinking-bars" style="margin: 0.8rem 0">
          <div class="bar"></div><div class="bar"></div><div class="bar"></div>
        </div>
      {/if}

      {#if technicalDetail}
        <div class="technical-section">
          <p class="technical-label mono">Technical details</p>
          {#each technicalDetail.split('\n') as line}
            {#if line.trim()}
              <p class="technical-line mono">{line}</p>
            {/if}
          {/each}
        </div>
      {/if}

      <div class="btn-row">
        <button class="btn-back" onclick={reset}>New Reckoning</button>
        {#if !technicalDetail && !busy}
          <button class="btn-technical" onclick={generateTechnicalDetail}>Show technical details</button>
          {#if waiting}<AiPermission who="The details are written" ongranted={carryOn} />{/if}
        {/if}
        <button class="btn-next" onclick={() => { step = 'confirm'; proposal = ''; technicalDetail = ''; }}>Refine inputs →</button>
      </div>
    </section>
  {/if}

{:else}
  <!-- VOICE / CHAT MODE -->
  <section class="card voice-card">
    <div class="voice-header">
      <span class="voice-step-label mono">
        {voiceStep === 'situation' ? '01 — situation' : voiceStep === 'target' ? '02 — target' : '03 — proposal'}
      </span>
      <button class="btn-reset-voice" onclick={reset}>reset</button>
    </div>

    <div class="conversation">
      {#if conversation.length === 0}
        <div class="conv-starter">
          <p class="conv-prompt">What's your situation?</p>
          <p class="conv-hint mono">Describe briefly — I'll ask follow-up questions and consult your graph.</p>
        </div>
      {/if}
      {#each conversation as msg}
        <div class="msg" class:user={msg.role === 'user'} class:assistant={msg.role === 'assistant'}>
          <span class="msg-label mono">{msg.role === 'user' ? 'you' : 'reckons'}</span>
          <p>{msg.text}</p>
        </div>
      {/each}
      {#if busy}
        <div class="msg assistant">
          <span class="msg-label mono">reckons</span>
          <p class="thinking-dots">···</p>
        </div>
      {/if}
    </div>

    {#if error}
      <p class="error-msg">{error}</p>
    {/if}
    {#if waiting}<AiPermission who="Reckons.AI answers" ongranted={carryOn} />{/if}

    <div class="voice-input-row">
      <textarea
        class="voice-textarea"
        bind:value={voiceInput}
        placeholder={voiceStep === 'situation' ? 'Describe your situation…' : voiceStep === 'target' ? 'What are you trying to achieve?' : 'Reply or ask for adjustments…'}
        rows="2"
        disabled={busy}
        onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendVoiceMessage(); } }}
      ></textarea>
      <button class="btn-send" disabled={busy || !voiceInput.trim()} onclick={sendVoiceMessage}>
        {busy ? '…' : '→'}
      </button>
    </div>
    <p class="hint">Enter to send · Shift+Enter for new line</p>
  </section>
{/if}

<style>
  .outputs { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin: 0.4rem 0 1rem; } .outputs > span:first-child { flex-basis: 100%; color: var(--ink-2); } .kinds { flex-basis: 100%; min-width: 0; } .outputs .mode-btn { display: inline-flex; align-items: center; min-height: 40px; padding: 0 0.9rem; border: 1px solid var(--line); border-radius: 20px; text-decoration: none; }
  .pick { max-height: 18rem; overflow: auto; border: 1px solid var(--line); border-radius: var(--rad-sm); padding: 0.6rem; margin-bottom: 0.6rem; background: var(--surface-2); }
  .pick-search { width: 100%; box-sizing: border-box; padding: 0.4rem 0.6rem; margin-bottom: 0.4rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad-sm); color: var(--ink); }
  .kind-row { display: flex; flex-wrap: wrap; gap: 0.9rem; margin-bottom: 0.6rem; font-size: 0.85rem; color: var(--ink); }
  .kind-row label { display: flex; gap: 0.35rem; align-items: center; cursor: pointer; }
  .hint-line { margin-bottom: 0.8rem; }
  .hint-line a { color: var(--accent); }
  .lines { white-space: pre-line; }
  .pick-head { font-size: 0.75rem; text-transform: uppercase; color: var(--accent); margin: 0.6rem 0 0.2rem; }
  .pick-list { list-style: none; margin: 0 0 0.6rem; padding: 0; }
  .pick-row { display: flex; gap: 0.5rem; align-items: flex-start; padding: 0.2rem 0; font-size: 0.85rem; color: var(--ink); cursor: pointer; }

  .head { margin-bottom: 2rem; }
  .kicker { font-size: 0.7rem; color: var(--accent); letter-spacing: 0.12em; text-transform: uppercase; margin: 0 0 0.3rem; font-family: var(--font-mono); }
  h1 { font-size: clamp(1.8rem, 5vw, 2.8rem); margin: 0 0 0.4rem; }
  .sub { font-size: 0.9rem; color: var(--muted); margin: 0 0 1.2rem; line-height: 1.55; max-width: 560px; }
  .hint { font-size: 0.75rem; color: var(--muted); margin: 0.4rem 0 0; }

  .mode-toggle { display: flex; border: 1px solid var(--line); border-radius: var(--rad-sm); overflow: hidden; width: fit-content; }
  .mode-btn {
    padding: 0.35rem 0.8rem;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    background: var(--surface-2);
    color: var(--muted);
    border: none;
    border-right: 1px solid var(--line);
    cursor: pointer;
    transition: all 0.15s;
  }
  .mode-btn:last-child { border-right: none; }
  .mode-btn.active { background: var(--accent-soft); color: var(--accent); }

  /* Empty graph */
  .empty-kb {
    text-align: center;
    padding: 4rem 2rem;
    color: var(--muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
  }
 .option-image { display: block; width: 8rem; max-width: 100%; height: auto; border: 1px solid var(--border); background: var(--surface); margin-bottom: 0.4rem; }
  .empty-icon { font-size: 2.5rem; }
  .empty-kb p { margin: 0; font-size: 0.9rem; }
  .btn-ingest {
    margin-top: 0.5rem;
    background: var(--accent);
    color: #fff;
    padding: 0.55rem 1.2rem;
    border-radius: var(--rad);
    text-decoration: none;
    font-size: 0.88rem;
  }

  /* Steps indicator */
  .steps-indicator { display: flex; gap: 0.4rem; margin-bottom: 1.2rem; align-items: center; }
  .step-dot {
    width: 8px; height: 8px;
    border-radius: 50%;
    background: var(--line);
    transition: background 0.3s;
  }
  .step-dot.active { background: var(--accent); }
  .step-dot.done  { background: var(--ok); }

  /* Cards */
  .card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 1.4rem;
    margin-bottom: 1rem;
  }

  .stp-desc.track-desc { margin-bottom: 0.9rem; }
  .stp-header { display: flex; gap: 1rem; align-items: flex-start; margin-bottom: 0.8rem; }
  .stp-num { font-size: 1.6rem; color: var(--muted); line-height: 1; flex-shrink: 0; }
  .stp-num.accent { color: var(--accent); }
  .stp-num.ok     { color: var(--ok); }
  h3 { font-size: 1rem; color: var(--ink); margin: 0 0 0.2rem; }
  .stp-desc { font-size: 0.82rem; color: var(--muted); margin: 0; }

  .stp-input {
    width: 100%;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    color: var(--ink);
    font-family: var(--font-body);
    font-size: 0.92rem;
    padding: 0.8rem 1rem;
    line-height: 1.55;
    resize: vertical;
    box-sizing: border-box;
    margin-bottom: 0.8rem;
  }
  .stp-input:focus { outline: none; border-color: var(--accent); }
  .stp-input:disabled { opacity: 0.6; }

  .btn-row { display: flex; gap: 0.6rem; justify-content: flex-end; flex-wrap: wrap; }
  .btn-next {
    background: var(--accent);
    color: #fff;
    border: none;
    border-radius: var(--rad-sm);
    padding: 0.5rem 1.1rem;
    font-size: 0.85rem;
    cursor: pointer;
    transition: opacity 0.15s;
  }
  .btn-next:disabled { opacity: 0.4; cursor: default; }
  .btn-back {
    background: var(--surface-2);
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    padding: 0.5rem 1rem;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .btn-back:hover { color: var(--ink-2); }

  /* Confirm card */
  .confirm-preview { display: flex; flex-direction: column; gap: 0.6rem; margin-bottom: 1rem; }
  .confirm-row { display: flex; gap: 0.75rem; }
  .confirm-label { font-size: 0.68rem; color: var(--accent); letter-spacing: 0.08em; text-transform: uppercase; min-width: 70px; padding-top: 0.15rem; flex-shrink: 0; }
  .confirm-row p { font-size: 0.85rem; color: var(--ink-2); margin: 0; line-height: 1.5; }

  .btn-reckon {
    background: var(--accent);
    color: #fff;
    border: none;
    border-radius: var(--rad-sm);
    padding: 0.55rem 1.4rem;
    font-size: 0.9rem;
    font-family: var(--font-display);
    cursor: pointer;
    letter-spacing: -0.01em;
    transition: opacity 0.15s, transform 0.15s;
  }
  .btn-reckon:disabled { opacity: 0.5; cursor: default; }
  .btn-reckon:not(:disabled):hover { opacity: 0.85; transform: translateY(-1px); }

  /* Thinking bars */
  .thinking-bars { display: flex; gap: 6px; align-items: flex-end; height: 28px; margin-top: 0.5rem; }
  .bar {
    width: 6px;
    background: var(--accent);
    border-radius: 3px;
    animation: pulse 1.2s ease-in-out infinite;
  }
  .bar:nth-child(2) { animation-delay: 0.2s; }
  .bar:nth-child(3) { animation-delay: 0.4s; }
  @keyframes pulse {
    0%, 100% { height: 8px; opacity: 0.4; }
    50%       { height: 28px; opacity: 1; }
  }

  /* Proposal */
  .proposal-card { border-color: var(--accent); }
  .proposal-body { display: flex; flex-direction: column; gap: 0.3rem; margin-bottom: 1.2rem; }
  .proposal-section { font-family: var(--font-display); font-size: 0.95rem; color: var(--ink); margin: 0.6rem 0 0.1rem; font-weight: 600; }
  .proposal-detail  { font-family: var(--font-mono); font-size: 0.75rem; color: var(--muted); margin: 0; line-height: 1.5; }
  .proposal-text    { font-size: 0.88rem; color: var(--ink-2); margin: 0; line-height: 1.6; }

  .ask { margin-bottom: 1rem; }
  .btn-technical {
    background: var(--surface-2);
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    padding: 0.5rem 1rem;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
  }
  .btn-technical:hover { color: var(--accent); border-color: var(--accent); }

  .technical-section {
    border-top: 1px solid var(--line);
    margin-top: 1rem;
    padding-top: 0.8rem;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }
  .technical-label {
    font-size: 0.65rem;
    color: var(--accent);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    margin: 0 0 0.4rem;
  }
  .technical-line {
    font-size: 0.72rem;
    color: var(--muted);
    margin: 0;
    line-height: 1.5;
    word-break: break-all;
  }

  /* Error */
  .error-msg { font-size: 0.8rem; color: var(--danger); margin: 0.5rem 0; }

  /* Voice / chat */
  .voice-card { display: flex; flex-direction: column; gap: 0.8rem; }
  .voice-header { display: flex; justify-content: space-between; align-items: center; }
  .voice-step-label { font-size: 0.68rem; color: var(--accent); letter-spacing: 0.1em; text-transform: uppercase; }
  .btn-reset-voice { font-family: var(--font-mono); font-size: 0.68rem; background: none; border: 1px solid var(--line); color: var(--muted); border-radius: var(--rad-sm); padding: 0.2rem 0.5rem; cursor: pointer; }

  .conversation { display: flex; flex-direction: column; gap: 0.75rem; min-height: 180px; max-height: 50vh; overflow-y: auto; padding: 0.5rem 0; }
  .conv-starter { text-align: center; padding: 2rem 1rem; }
  .conv-prompt { font-family: var(--font-display); font-size: 1.2rem; color: var(--ink-2); margin: 0 0 0.4rem; }
  .conv-hint { font-size: 0.75rem; color: var(--muted); margin: 0; }

  .msg { display: flex; flex-direction: column; gap: 0.2rem; max-width: 85%; }
  .msg.user { align-self: flex-end; align-items: flex-end; }
  .msg.assistant { align-self: flex-start; }
  .msg-label { font-size: 0.62rem; color: var(--muted); letter-spacing: 0.08em; text-transform: uppercase; }
  .msg p { margin: 0; font-size: 0.88rem; line-height: 1.5; padding: 0.5rem 0.8rem; border-radius: var(--rad-sm); }
  .msg.user      p { background: var(--accent-soft); color: var(--ink-2); border: 1px solid var(--accent); }
  .msg.assistant p { background: var(--surface-2); color: var(--ink-2); border: 1px solid var(--line); }
  .thinking-dots { animation: blink 1.2s infinite; }
  @keyframes blink { 0%, 100% { opacity: 0.3; } 50% { opacity: 1; } }

  .voice-input-row { display: flex; gap: 0.5rem; align-items: flex-end; }
  .voice-textarea {
    flex: 1;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    color: var(--ink);
    font-family: var(--font-body);
    font-size: 0.9rem;
    padding: 0.6rem 0.8rem;
    resize: none;
    line-height: 1.4;
  }
  .voice-textarea:focus { outline: none; border-color: var(--accent); }
  .btn-send {
    background: var(--accent);
    color: #fff;
    border: none;
    border-radius: var(--rad-sm);
    padding: 0.6rem 1rem;
    font-size: 1.1rem;
    cursor: pointer;
    flex-shrink: 0;
    transition: opacity 0.15s;
  }
  .btn-send:disabled { opacity: 0.4; cursor: default; }
  .decision-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin: 0 0 0.75rem; padding: 0.6rem 0.75rem;
    background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-md, 10px); position: sticky; top: 0.5rem; z-index: 5; }
  .dn-pos { flex: 1; text-align: center; font-size: 0.8rem; color: var(--ink-2); min-width: 12rem; }
  .dn-btn { min-height: 40px; padding: 0.35rem 0.85rem; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); cursor: pointer; }
  .dn-btn.primary { border-color: var(--accent); color: var(--accent); }
  .dn-btn:disabled { opacity: 0.4; cursor: default; }
  .dn-all { font-size: 0.75rem; color: var(--muted); }
  .dn-note { margin: -0.25rem 0 0.75rem; color: var(--accent); font-size: 0.85rem; }
  .dn-link { background: none; border: none; color: var(--accent); text-decoration: underline; cursor: pointer; font: inherit; padding: 0; }
  .dn-btn.primary.lit { background: var(--accent); color: #fff; box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 60%, transparent); animation: dn-pulse 1.6s ease-in-out infinite; }
  @keyframes dn-pulse { 50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent) 0%, transparent); } }
  @media (prefers-reduced-motion: reduce) { .dn-btn.primary.lit { animation: none; } }
</style>
