<script lang="ts">
  /**
   * TurtleChatPanel — slide-in panel next to the Turtle companion.
   *
   * Two tabs:
   *  • "learn" — guided tutorial on KB concepts and workflow
   *  • "chat"         — free-form Claude conversation that can propose KB changes
   */
  import { onDestroy, onMount, tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { updateQuery } from '$lib/view-state/url-writer';
  import { isCompact } from '$lib/stores/viewport.svelte';
  import { confirmedStatements, statements, sources, addStatements, addSource, updateStatement, setStatus } from '$lib/stores/kb.svelte';
  import { typeMap } from '$lib/stores/entity-types.svelte';
  import { ONBOARDING_TEMPLATES, BLANK_TEMPLATE } from '$lib/onboarding/templates';
  import { aiOn, settings, updateSettings } from '$lib/stores/settings.svelte';
  import AiOffNote from './AiOffNote.svelte';
  import { offerApplied, type StoryOffer } from '$lib/rdf/story-offers';
  import { openFeedback } from '$lib/stores/feedback.svelte';
  import { RDF_TYPE } from '$lib/rdf/entity-types';
  import { GRAPH_FILTERS, type GraphFilter, type TurtleChatMessage, type KBAction, type KBContext } from '$lib/types/turtle-chat';
  import { buildKBContext as buildKBContextShared } from '$lib/rdf/kb-context';
  import { turtleChat, resolveChatProvider as _resolveProvider, type TurtleChatProvider } from '$lib/integrations/llm/turtle-chat';
  import type { Statement, Source } from '$lib/rdf/types';
  import { v4 as uuid } from 'uuid';
  import { applyShellyViewAdjust, activeStoryId, stopStory, storyAutoPlayRequested, clearStoryAutoPlay, storyStartStepRequested } from '$lib/stores/shelly-bridge.svelte';
  import { extractStories, type Story, type StoryStep } from '$lib/rdf/story';
  import type { GraphLayout } from '$lib/rdf/view-suggestions';

  /** Layouts the renderer accepts — the guard for an authored story:layout. */
  const KNOWN_LAYOUTS: GraphLayout[] = ['force', 'focus', 'source', 'type', 'hub', 'timeline', 'order', 'hierarchy', 'map'];
  /** Filter names this build's chip row accepts — the guard for an authored story:filter, same rule as KNOWN_LAYOUTS. */
  const isKnownFilter = (v: string): v is GraphFilter => (GRAPH_FILTERS as readonly string[]).includes(v);

  import { wasmStatus, wasmPct, wasmStatusText } from '$lib/stores/wasm-status.svelte';
  import { turtleSettings, updateTurtleSettings } from '$lib/stores/turtle-settings.svelte';
  import AdaptivePanel from './AdaptivePanel.svelte';
  import GenerationStory from './GenerationStory.svelte';
  import JobStatusList from './JobStatusList.svelte';
  import RunnerConnect from './RunnerConnect.svelte';
  import { GENERATION_ASK } from '$lib/generation/job-plan';
  import { generationJobs, submitJobs, useGenerationJobs } from '$lib/stores/generation-jobs.svelte';
  import { describePlan, validateJobPlan } from '$lib/generation/job-plan';
  import { Tabs } from 'bits-ui';
  import type { HumeAuthPlan } from '$lib/integrations/hume/token';

  let { onclose = () => {}, initialMessage = null, exploreMode = false, storyId = null, openTab = null } = $props<{
    onclose?: () => void;
    initialMessage?: string | null;
    exploreMode?: boolean;
    storyId?: string | null;
    /** The tab a link or story step asked for (shelly= view parameter, F309). */
    openTab?: 'tutorial' | 'chat' | 'explore' | null;
  }>();

  type Tab = 'tutorial' | 'chat' | 'explore';
  function initialTab(): Tab { return storyId || exploreMode ? 'explore' : openTab ?? 'tutorial'; }
  let tab = $state<Tab>(initialTab());

  /*
   * Matt, 2026-11-25: "We need to auto open Shelly, show the alpha disclaimer, and also pulse highlight the explore
   * button." The learn tab carries the full alpha note; the other tabs carry one short line of it until it is
   * dismissed, so a reader who lands straight in a story still reads it. Explore pulses until it is first opened
   * in this browser: it is the tab a newcomer does not know to try.
   */
  const ALPHA_NOTE_KEY = 'reckons:alpha-note-dismissed';
  const EXPLORE_TRIED_KEY = 'reckons:explore-tried';
  const readFlag = (k: string): boolean => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
  const writeFlag = (k: string): void => { try { localStorage.setItem(k, '1'); } catch { /* private mode: the flag lasts this page only */ } };
  let alphaNoteDismissed = $state(readFlag(ALPHA_NOTE_KEY));
  let exploreTried = $state(readFlag(EXPLORE_TRIED_KEY));
  function dismissAlphaNote() { alphaNoteDismissed = true; writeFlag(ALPHA_NOTE_KEY); }
  $effect(() => { if (tab === 'explore' && !exploreTried) { exploreTried = true; writeFlag(EXPLORE_TRIED_KEY); } });

  function resolveChatProvider() {
    return _resolveProvider(settings());
  }

  function handleChatError(e: unknown, provider: TurtleChatProvider) {
    const raw = e instanceof Error ? e.message : String(e);
    if (provider === 'wasm') {
      // Simplify verbose HuggingFace/ONNX errors for the user
      const short = raw.includes('registerBackend') || raw.includes('ONNX runtime') ? 'ONNX unsupported in this browser'
        : raw.includes('Unauthorized') ? 'model download blocked'
        : raw.includes('timed out') ? 'model download timed out'
        : raw.includes('Failed to fetch') || raw.includes('NetworkError') ? 'network error'
        : raw.length > 80 ? raw.slice(0, 70) + '…' : raw;
      errorMsg = `No AI backend available (local: ${short}). Add an API key or install Ollama.`;
      errorLink = { label: 'Settings', href: '/settings?for=ai' };
    } else if (provider === 'ollama') {
      // Pass through the CORS-aware message from chatOllama
      errorMsg = raw;
      errorLink = { label: 'Ollama setup', href: '/settings#s-ollama' };
    } else {
      errorMsg = raw;
      errorLink = null;
    }
  }

  const isWasmProvider = $derived.by(() => {
    return resolveChatProvider().provider === 'wasm';
  });

  /** Named for the consent prompt: people deserve to know WHERE their notes are going. */
  const chatProvider = $derived.by(() => resolveChatProvider().provider);

  // Auto-send initialMessage when provided (e.g. from search bar forwarding)
  $effect(() => {
    if (initialMessage) {
      tab = 'chat';
      input = initialMessage;
      // Micro-delay so the chat tab renders before sending
      setTimeout(() => sendMessage(), 50);
    }
  });

  // Switch to explore tab once when explore mode is first activated
  // (e.g. explore chip clicked while panel already open).
  // Does NOT continuously force the tab — user can navigate freely after.
  let exploreModeHandled = $state(false);
  $effect(() => {
    if (exploreMode && !exploreModeHandled) {
      exploreModeHandled = true;
      tab = 'explore';
      if (!exploreStarted && !modelNeedsConsent()) {
        exploreStarted = true;
        sendExploreMessage(null);
      }
    }
  });

  // ── Tutorial ───────────────────────────────────────────────────────────────

  const STEPS = [
    {
      title: "Hi, I'm Shelly",
      body: `Welcome to **Reckons.AI** — your personal knowledge graph.\n\nI'm your guide. I'll walk you through the main ideas, then you can ask me anything or load a starter scenario to jump straight in.\n\nReckons.AI stores knowledge as a **graph** — a living network of facts about your world, with every fact traced back to the source document it came from.`
    },
    {
      title: 'your graph',
      body: `Your graph is stored in the **Turtle** (\`.ttl\`) format — a W3C standard for expressing knowledge as a graph.\n\nEverything Reckons.AI knows lives in your graph:\n\n• **Entities** — people, places, events, concepts\n• **Relationships** — how they connect\n• **Source documents** — visible in the graph as 📄 nodes, linked to everything they contributed\n• **Trust** — how reliable each source has proven to be\n\nYou own the data. Nothing leaves your device unless you share it.`
    },
    {
      title: 'one fact = one triple',
      body: `Every fact in your graph is a **triple**: three parts.\n\n\`subject · predicate · object\`\n\nExample in plain language:\n**Alice** · **organized** · **Meramec Float Trip**\n\nIn Turtle syntax:\n\`\`\`\n<urn:kbase:person/alice>\n  <urn:kbase:predicate/organized>\n  <urn:kbase:event/float-trip> .\n\`\`\`\n\nEvery node in the graph is a subject or object. Every edge is a predicate. Source documents also appear as nodes — click one to see which entities it contributed.`
    },
    {
      title: 'adding knowledge',
      body: `Go to **Ingest** (＋) to add new knowledge to your graph.\n\nYou can ingest:\n• A **note** you type\n• A **URL** (web page, news article)\n• A **document** (PDF, markdown)\n• A **shared graph** (.ttl) from someone else\n• Your **calendar** events\n\nThe AI reads your source, consolidates overlapping facts, and extracts them. You review and confirm them — only what you approve enters your graph.\n\nEach ingested source becomes a 📄 document node in the graph, connected to every entity it contributed.`
    },
    {
      title: 'review & confirm',
      body: `After ingestion, facts start as **pending** — waiting for your approval.\n\nIn the **Review** tab:\n• ✓ **Confirm** facts that are accurate\n• ✕ **Reject** ones that are wrong\n• Merge duplicate entities (e.g. "Alice Smith" and "Alice" are the same person)\n\nOnly confirmed facts appear in the graph and are used by Reckonings. This keeps your graph trustworthy.`
    },
    {
      title: 'explore the graph',
      body: `Your knowledge comes alive in your **space**.\n\nUse the layout chips to organize your view:\n• **force** — free-form physics layout\n• **source** — clusters around each source document\n• **type** — groups by entity type (Person, Concept, etc.)\n• **hub** — highlights your most connected entities\n• **arrange** — numbered grid you can drag to reorder\n• **focus** — centers on the selected node\n\nFilters let you highlight **hubs**, **islands**, **jumps**, or entities missing types or sources.`
    },
    {
      title: 'run a reckoning',
      body: `Once your graph has facts, try a **Reckoning** (the ⟁ tab).\n\n1. Describe your **situation** — what context matters?\n2. State your **target** — what outcome do you want?\n3. Reckons.AI proposes options grounded only in what your graph already knows\n\nThe proposal cites which facts and sources back each option. You can accept the AI's suggested updates to mark the decision as part of your graph's history.`
    },
    {
      title: 'sharing & CLI',
      body: `Your graph exports as a portable \`.ttl\` file.\n\n**Share it:** Go to **Graph** to download your graph. Others import it as a trusted source in their own Reckons.AI.\n\n**Use the CLI:** The \`reckons\` command-line tool reads your graph from the terminal:\n\`\`\`\nreckons search "contract"\nreckons ask "what do I know about Alice?"\nreckons --listen\n\`\`\`\n\nThe \`--listen\` flag enables audio mode — speak to your graph through smart glasses or bluetooth headphones. Mic in, speaker out.`
    },
    {
      title: 'the Turtle format (technical)',
      body: `For the curious: Turtle is a W3C standard for **RDF** (Resource Description Framework) — the file format behind your graph.\n\nEach entity has a unique **IRI** (like a URL for a concept):\n\`\`\`\n@prefix kb: <urn:kbase:> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n\nkb:person/alice\n  a kb:type/Person ;\n  rdfs:label "Alice" ;\n  kb:predicate/organized kb:event/float-trip .\n\`\`\`\n\nSemicolons stack predicates for the same subject. \`a\` is shorthand for \`rdf:type\`. The dot ends the statement.\n\nYou never need to write raw Turtle — the app handles it. But you can always inspect or edit the \`.ttl\` file directly.`
    },
    {
      title: "you're ready",
      body: `That's the core of Reckons.AI:\n\n✓ **Ingest** (＋) sources to add facts\n✓ **Review** (◐) to confirm what's accurate\n✓ **Explore** the graph with layout modes and filters\n✓ **Reckon** (⟁) when you need a decision\n✓ **Share** your graph (.ttl) or use the Reckons CLI\n✓ **Graph** (△) to manage and export your graph\n\nSwitch to the **chat** tab to ask me anything about your graph. Or close this panel and start exploring.`
    }
  ];

  let tutorialStep = $state(0);
  const currentStep = $derived(STEPS[tutorialStep]);
  const isLastStep = $derived(tutorialStep === STEPS.length - 1);

  // ── Starter template loading (shown when KB is empty) ──────────────────────
  const isEmptyKB = $derived(confirmedStatements().length === 0 && statements().length === 0);
  let loadingStarter = $state<string | null>(null);

  async function loadStarterTemplate(id: string) {
    if (id === 'blank') { goto('/ingest'); return; }
    const tmpl = ONBOARDING_TEMPLATES.find(t => t.id === id);
    if (!tmpl) return;
    loadingStarter = id;
    try {
      const { source, statements: stmts } = tmpl.buildData();
      await addSource(source);
      await addStatements(stmts);
      // Suggest a first action via Shelly chat
      messages = [{
        role: 'assistant',
        content: `Your **${tmpl.label}** graph is loaded!\n\n${tmpl.hint}`
      }];
      tab = 'chat';
      goto('/');
    } finally {
      loadingStarter = null;
    }
  }

  // ── Chat ───────────────────────────────────────────────────────────────────

  let messages = $state<TurtleChatMessage[]>([]);
  let input = $state('');
  let loading = $state(false);
  let errorMsg = $state('');
  let errorLink = $state<{ label: string; href: string } | null>(null);
  let msgListRef: HTMLDivElement | undefined;

  // ── Session source ──────────────────────────────────────────────────────────
  // One Source record is created per chat session, so all accepted suggestions
  // share provenance: "Shelly — {model} · {time}" (like re-analyze sources).
  let sessionSourceId = $state<string | null>(null);
  let sessionProvider = $state<TurtleChatProvider>('claude');
  let sessionModel = $state<string>('');

  async function ensureSessionSource(): Promise<string> {
    if (sessionSourceId) return sessionSourceId;
    const { provider, model } = resolveChatProvider();
    const now = Date.now();
    const id = `shelly-${now}`;
    const src: Source = {
      id,
      title: `Shelly — ${model} · ${new Date(now).toLocaleTimeString()}`,
      uri: `urn:kbase:source/${id}`,
      ingestedAt: now,
      kind: 'analysis',
      analysisModel: model,
      analysisProvider: provider,
      analysisTrigger: 'manual'
    };
    await addSource(src);
    sessionSourceId = id;
    sessionProvider = provider;
    sessionModel = model ?? '';
    return id;
  }

  // Auto-scroll on new messages
  $effect(() => {
    if (messages.length && msgListRef) {
      setTimeout(() => msgListRef?.scrollTo({ top: msgListRef?.scrollHeight, behavior: 'smooth' }), 30);
    }
  });

  /** Build Shelly's personality preamble from TurtleSettings. */
  function buildShellyPrompt(): string | undefined {
    const ts = turtleSettings();
    const parts: string[] = [];
    if (ts.systemPrompt.trim()) parts.push(ts.systemPrompt.trim());
    if (ts.name && ts.name !== 'Shelly') parts.push(`Your name is ${ts.name} (not Shelly).`);
    if (ts.responseStyle === 'detailed') parts.push('Give thorough, detailed answers.');
    else if (ts.responseStyle === 'conversational') parts.push('Be conversational and warm — write as if chatting with a friend.');
    if (ts.maxResponseWords > 0) parts.push(`Keep responses under ${ts.maxResponseWords} words.`);
    if (ts.personality === 'witty') parts.push('Be clever, playful, and occasionally use wordplay.');
    else if (ts.personality === 'laid-back') parts.push('Be relaxed and casual — no rush, no pressure.');
    else if (ts.personality === 'sarcastic') parts.push('Be sarcastic and dry-witted, but still helpful underneath.');
    if (ts.greeting.trim()) parts.push(`When first greeting the user, say: "${ts.greeting.trim()}"`);
    return parts.length > 0 ? parts.join('\n') : undefined;
  }

  function buildKBContext(): KBContext {
    // Shared summarizer (src/lib/rdf/kb-context.ts) — chat panels sort untyped-first, no degree prefix.
    const core = buildKBContextShared({
      confirmed: confirmedStatements(),
      all: statements(),
      sourceCount: sources().length,
      typeLabelOf: (t) => typeMap().get(t)?.label ?? null,
    });

    // F34: TurtleChat ALSO surfaces visual-test STORY steps (TestStep / story:Step nodes carrying a
    // screenshot + assertion + verdict) so Shelly reviews screen-by-screen. TurtleChat-only, so it
    // stays here rather than in the shared core.
    const STEP_TYPES = new Set(['urn:reckons:story/Step', 'urn:kbase:type/TestStep']);
    const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
    const bySubject = new Map<string, Statement[]>();
    for (const st of confirmedStatements()) {
      if (st.s.kind === 'iri') {
        if (!bySubject.has(st.s.value)) bySubject.set(st.s.value, []);
        bySubject.get(st.s.value)!.push(st);
      }
    }
    const reviewSteps: NonNullable<KBContext['reviewSteps']> = [];
    for (const [iri, sts] of bySubject) {
      if (!sts.some((s) => s.p.value === RDF_TYPE && STEP_TYPES.has(s.o.value))) continue;
      const val = (preds: string[]) => sts.find((s) => preds.includes(s.p.value))?.o.value ?? null;
      const orderStr = val(['urn:reckons:story/order', 'urn:reckons:nav/order']);
      reviewSteps.push({
        iri,
        order: orderStr ? parseInt(orderStr, 10) || 0 : 0,
        title: val(['urn:reckons:story/title', RDFS_LABEL]) ?? iri.split('/').pop() ?? iri,
        assertion: val(['urn:kbase:predicate/assertion']),
        result: val(['urn:kbase:predicate/result']),
        page: val(['urn:kbase:predicate/page']),
        hasScreenshot: sts.some((s) => s.p.value === 'urn:kbase:meta/gif' || s.p.value === 'urn:kbase:predicate/icon2d'),
      });
    }
    reviewSteps.sort((a, b) => a.order - b.order);

    // F166.1.2: what the person's own runner can make, so Shelly offers only that.
    const caps = generationJobs.capabilities;
    const withJobs = caps ? { ...core, localJobs: { stages: caps.stages } } : core;
    return reviewSteps.length ? { ...withJobs, reviewSteps } : withJobs;
  }

  // ── KB query (for query_kb action) ────────────────────────────────────────

  function runKBQuery(filter: 'no-type' | 'no-source' | 'pending' | 'islands'): string {
    const stmts = statements();
    const confirmed = stmts.filter(s => s.status === 'confirmed' || s.status === 'refined');

    if (filter === 'no-type') {
      const bySubject = new Map<string, Statement[]>();
      const typedIris = new Set<string>();
      const typeDefIris = new Set<string>();
      // Build reverse map: IRI → statements where it appears as object (for object-only entities)
      const asObject = new Map<string, Statement[]>();
      for (const st of confirmed) {
        if (st.s.kind === 'iri') {
          if (!bySubject.has(st.s.value)) bySubject.set(st.s.value, []);
          bySubject.get(st.s.value)!.push(st);
          if (st.p.value === RDF_TYPE) typedIris.add(st.s.value);
        }
        if (st.o.kind === 'iri') {
          if (st.p.value === RDF_TYPE) typeDefIris.add(st.o.value);
          else {
            if (!asObject.has(st.o.value)) asObject.set(st.o.value, []);
            asObject.get(st.o.value)!.push(st);
          }
        }
      }
      // Untyped subject-entities
      const untypedSubjects = [...bySubject.entries()].filter(([iri]) => !typedIris.has(iri));
      // Object-only entities: appear as objects but never as subjects, and are not type IRIs
      const objectOnlyUntyped: [string, Statement[]][] = [];
      for (const [iri, sts] of asObject) {
        if (!bySubject.has(iri) && !typeDefIris.has(iri)) objectOnlyUntyped.push([iri, sts]);
      }
      const untyped = [...untypedSubjects, ...objectOnlyUntyped];
      const lines = untyped.slice(0, 40).map(([iri, sts]) => {
        const label = sts.find(s => s.p.value.includes('label'))?.o.value ?? iri.split('/').pop() ?? iri;
        const preds = sts.slice(0, 3).map(s => s.p.value.split('/').pop()).join(', ');
        return `• ${label} <${iri}> — predicates: ${preds || '(object-only, no outgoing)'}`;
      });
      const total = untyped.length;
      return `[Graph Query: entities without a type]\nFound ${total} untyped entities${total > 40 ? ' (showing first 40)' : ''}:\n${lines.join('\n')}`;
    }

    if (filter === 'no-source') {
      const manual = confirmed.filter(s => s.sourceId === 'manual');
      const lines = manual.slice(0, 30).map(s => {
        const subj = s.s.kind === 'iri' ? s.s.value.split('/').pop() : s.s.value;
        const pred = s.p.value.split('/').pop();
        const obj = s.o.kind === 'iri' ? s.o.value.split('/').pop() : s.o.value.slice(0, 50);
        return `• ${subj} · ${pred} · ${obj}`;
      });
      return `[Graph Query: manually added facts]\nFound ${manual.length} manual facts${manual.length > 30 ? ' (showing first 30)' : ''}:\n${lines.join('\n')}`;
    }

    if (filter === 'pending') {
      const pending = stmts.filter(s => s.status === 'pending');
      const lines = pending.slice(0, 30).map(s => {
        const subj = s.s.kind === 'iri' ? s.s.value.split('/').pop() : s.s.value;
        const pred = s.p.value.split('/').pop();
        const obj = s.o.kind === 'iri' ? s.o.value.split('/').pop() : s.o.value.slice(0, 50);
        return `• ${subj} · ${pred} · ${obj}`;
      });
      return `[Graph Query: pending facts]\nFound ${pending.length} pending facts${pending.length > 30 ? ' (showing first 30)' : ''}:\n${lines.join('\n')}`;
    }

    return `[Graph Query: ${filter}]\n(unsupported filter)`;
  }

  async function sendMessage() {
    const text = input.trim();
    if (!text || loading) return;
    if (askConsentFirst()) return; // keeps the typed text; sends after the person answers

    const { provider, apiKey, model } = resolveChatProvider();
    const s = settings();

    input = '';
    errorMsg = '';
    errorLink = null;
    messages = [...messages, { role: 'user', content: text }];
    loading = true;

    try {
      const data = await turtleChat({
        provider,
        apiKey,
        model,
        consent: aiConsent,
        ollamaBaseUrl: s.ollamaBaseUrl,
        reckonsBaseUrl: s.reckonsBaseUrl,
        messages: messages.slice(-12).map((m) => ({ role: m.role, content: m.content })),
        kbContext: buildKBContext(),
        customPrompt: buildShellyPrompt()
      });
      messages = [...messages, { role: 'assistant', content: data.message, actions: data.actions ?? [] }];
    } catch (e) {
      handleChatError(e, provider);
    } finally {
      loading = false;
    }
  }

  /*
   * SHELLY ASKS BEFORE A MODEL SEES YOUR GRAPH (Matt, 2026-09-18: "Shelly should have opt-in model
   * usage for people 'scared' of AI").
   *
   * Separate from the model-DOWNLOAD gate, which asks about bytes and never fires again once a
   * model is cached. Someone wary of AI is not worried about a 33MB download; they are worried
   * about what the model is shown, and until now nothing asked. Answering is remembered, and
   * declining is a real answer — Shelly keeps working for everything that needs no model.
   */
  const aiConsent = $derived(settings().aiUsageConsent);

  /*
   * LAZY CONSENT (MATT, 2026-10-13, same principle as the model download): the consent ask appears
   * only when the PERSON reaches for something that needs a model, never because Shelly happened
   * to be open (the Getting started tour opens her). The gate itself is unchanged: turtleChat
   * still refuses every model call without consent. `consentWanted` flips on a person's own
   * request; the tour's automatic first message does not count and is simply held back.
   */
  let consentWanted = $state(false);

  /** True when a model call right now would be refused for lack of consent. */
  function modelNeedsConsent(): boolean {
    if (!aiOn('chat')) return true;
    const p: string = resolveChatProvider().provider; // widened: the gate below also names mock and manual
    return p !== 'mock' && p !== 'manual' && aiConsent !== 'granted';
  }

  /** The person asked for a model-backed answer: surface the ask (once) instead of an error. */
  function askConsentFirst(): boolean {
    if (!modelNeedsConsent()) return false;
    consentWanted = aiOn('chat'); // by hand there is nothing to ask; the tab says so
    return true;
  }

  async function grantAiConsent(granted: boolean) {
    await updateSettings({ aiUsageConsent: granted ? 'granted' : 'declined' });
    if (!granted) return;

    /*
     * SAYING YES HAS TO DO SOMETHING. Granting consent used to leave the refusal on screen —
     * "Shelly needs permission before showing your notes to a language model" — because errorMsg
     * and exploreErrorMsg are sticky state that nothing cleared, and `exploreStarted` is set
     * BEFORE the request, so the run that failed never retried. The user clicked Allow and the app
     * carried on saying no. A permission prompt that does not visibly unblock the thing it was
     * blocking reads as broken, and worse, teaches people their answer was not heard.
     */
    errorMsg = '';
    errorLink = null;
    exploreErrorMsg = '';
    if (tab === 'explore') {
      exploreStarted = true;
      await sendExploreMessage(null);
    }
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  // ── Explore tab ────────────────────────────────────────────────────────────

  type ExploreMsg = { role: 'shelly' | 'user'; content: string };
  let exploreMessages = $state<ExploreMsg[]>([]);
  let exploreInput = $state('');
  let exploreLoading = $state(false);
  /** Facts waiting for the person (F248): the tour's last stop links to them in Review. */
  const tourPendingCount = $derived(statements().filter((s) => s.status === 'pending').length);
  let exploreErrorMsg = $state('');
  let exploreListRef = $state<HTMLDivElement | undefined>(undefined);
  let exploreStarted = $state(false);

  $effect(() => {
    if (exploreMessages.length && exploreListRef) {
      setTimeout(() => exploreListRef?.scrollTo({ top: exploreListRef?.scrollHeight, behavior: 'smooth' }), 30);
    }
  });

  // Auto-start tour on mount if in explore mode; also triggered by tab click below
  onMount(() => {
    if (tab === 'explore' && !exploreStarted && !modelNeedsConsent()) {
      exploreStarted = true;
      sendExploreMessage(null);
    }
    // Reads the connected runner's capabilities for Shelly's context; jobs keep polling after close.
    return useGenerationJobs();
  });

  async function sendExploreMessage(userText: string | null) {
    if (exploreLoading) return;
    if (askConsentFirst()) return;
    exploreLoading = true;
    exploreErrorMsg = '';

    if (userText !== null) {
      exploreMessages = [...exploreMessages, { role: 'user', content: userText }];
    }

    const llmMessages: Array<{ role: 'user' | 'assistant'; content: string }> =
      exploreMessages.length === 0
        ? [{ role: 'user', content: 'START_TOUR' }]
        : exploreMessages.map(m => ({
            role: m.role === 'shelly' ? ('assistant' as const) : ('user' as const),
            content: m.content
          }));

    const { provider, apiKey, model } = resolveChatProvider();
    const s = settings();

    try {
      const resp = await turtleChat({
        consent: aiConsent,
        provider, apiKey, model,
        ollamaBaseUrl: s.ollamaBaseUrl,
        reckonsBaseUrl: s.reckonsBaseUrl,
        messages: llmMessages,
        kbContext: buildKBContext(),
        exploreMode: true,
        customPrompt: buildShellyPrompt()
      });

      for (const action of resp.actions) {
        if (action.type === 'adjust_view') {
          applyShellyViewAdjust({
            selectEntity: action.selectEntity,
            layout: action.layout,
            filters: action.filters
          });
        }
      }

      exploreMessages = [...exploreMessages, { role: 'shelly', content: resp.message }];
    } catch (e) {
      handleChatError(e, provider);
      exploreErrorMsg = errorMsg;
    } finally {
      exploreLoading = false;
    }
  }

  function sendExploreInput() {
    const msg = exploreInput.trim();
    if (!msg || exploreLoading) return;
    if (askConsentFirst()) return; // keeps the typed text
    exploreInput = '';
    sendExploreMessage(msg);
  }

  function onExploreKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendExploreInput(); }
  }

  // ── Story tab ─────────────────────────────────────────────────────────────

  const kbStories = $derived((() => {
    const rdfStories = extractStories(statements());
    const s = settings();
    if (s.kbStory && s.kbStory.length > 0) {
      const userStory: Story = {
        id: 'urn:reckons:story/KbGuide',
        label: s.kbTitle ? `${s.kbTitle} Guide` : 'Graph Guide',
        description: s.kbDescription ?? 'A guided tour of this graph.',
        autoplay: false,
        pace: 8,
        steps: s.kbStory.map((step, i) => ({
          id: `urn:reckons:story/KbGuide/step${i + 1}`,
          order: i + 1,
          title: step.title,
          content: step.content,
          highlights: step.highlights ?? [],
        })),
      };
      // Put the user story first, skip if an RDF story with same ID exists
      if (!rdfStories.some(s => s.id === userStory.id)) {
        return [userStory, ...rdfStories];
      }
    }
    return rdfStories;
  })());
  let currentStory = $state<Story | null>(null);
  let storyStepIdx = $state(0);
  let storyAutoPlaying = $state(false);
  let storyAutoTimer: ReturnType<typeof setInterval> | null = null;
  let storyCountdown = $state(0);       // seconds remaining before next step
  let storyCountdownTimer: ReturnType<typeof setInterval> | null = null;
  let storySpeaking = $state(false);     // TTS currently speaking
  let showVolumeSlider = $state(false);  // toggle volume slider visibility
  type StoryMsg = { role: 'shelly' | 'user'; content: string; isStep?: boolean; stepIdx?: number };
  let storyMessages = $state<StoryMsg[]>([]);
  let storyInput = $state('');
  let storyLoading = $state(false);
  let storyErrorMsg = $state('');
  let storyListRef = $state<HTMLDivElement | undefined>(undefined);
  let storyDetoured = $state(false);

  $effect(() => {
    if (storyMessages.length && storyListRef) {
      setTimeout(() => storyListRef?.scrollTo({ top: storyListRef?.scrollHeight, behavior: 'smooth' }), 30);
    }
  });

  // Open story when storyId prop is set
  $effect(() => {
    if (storyId && tab !== 'explore') {
      tab = 'explore';
    }
    if (storyId && (!currentStory || currentStory.id !== storyId)) {
      const found = kbStories.find(s => s.id === storyId);
      if (found) {
        openStory(found);
        // Auto-play if requested (e.g. from "Getting started" button)
        if (storyAutoPlayRequested() && !found.interaction) {
          clearStoryAutoPlay();
          setTimeout(() => toggleAutoPlay(), 100);
        }
      }
    }
  });

  function openStory(story: Story) {
    currentStory = story;
    storyStepIdx = 0;
    storyMessages = [];
    storyDetoured = false;
    storyAutoPlaying = false;
    clearCountdown();
    stopSpeaking();
    if (storyAutoTimer) { clearInterval(storyAutoTimer); storyAutoTimer = null; }
    // Play the step a link asked for (`&step=<n>`, 1-based), else the first. Voice plays only if the user enabled it.
    if (!story.interaction) playStoryStep(story, Math.min(Math.max(storyStartStepRequested(), 1), Math.max(story.steps.length, 1)) - 1);
    tab = 'explore';
  }

  function playStoryStep(story: Story, idx: number) {
    if (idx >= story.steps.length) {
      storyMessages = [...storyMessages, {
        role: 'shelly',
        content: `That's the end of **${story.label}**! Switch to the **chat** tab to ask me anything, or pick another story.`
      }];
      stopAutoPlay();
      return;
    }
    const step = story.steps[idx];
    storyStepIdx = idx;
    storyDetoured = false;

    let msg = `### ${step.title}\n\n${step.content}`;
    if (step.question) msg += `\n\n> ${step.question}`;

    storyMessages = [...storyMessages, { role: 'shelly', content: msg, isStep: true, stepIdx: idx }];
    syncStoryUrl(story.id, idx + 1);

    /*
     * A STEP'S OWN LAYOUT WINS. story:layout is what the author chose to answer THIS step's
     * question — a taxonomy step wants the tree, a life-cycle step wants the timeline — and until
     * 2026-09-04 it was parsed by nobody: every step fell back to 'focus' or to whatever view the
     * previous step happened to leave behind. The highlight-count heuristic stays as the fallback
     * for stories that state no layout, which is most of the older ones.
     *
     * A step may also change layout WITHOUT highlighting anything (an overview step), so this no
     * longer sits inside the highlights branch.
     */
    // PARSE PERMISSIVELY, VALIDATE AT USE. story.ts passes story:layout through as a plain string
    // so a graph authored for a different build still loads; the check belongs here, where an
    // unknown name would otherwise reach the renderer. An unrecognised layout falls back rather
    // than throwing, so a story from a newer build degrades instead of breaking.
    const authored = KNOWN_LAYOUTS.includes(step.layout as GraphLayout) ? (step.layout as GraphLayout) : undefined;
    // PARSE PERMISSIVELY, VALIDATE AT USE (the same rule as story:layout): story.ts passes story:filter
    // through as raw strings so a story authored for a different build still loads; keep only the names
    // this build's chip row knows and drop the rest, so a story from a newer build degrades instead of breaking.
    const authoredFilters = step.filters ? step.filters.filter(isKnownFilter) : undefined;
    /*
     * F292.2, LIGHT WITHOUT MOVING. A step lights its highlights and dims the rest (the canvas draws the
     * spotlight through the lit-fact mechanism F223.11 built), and it no longer falls back to the
     * focus layout, which re-arranged every marker on every step. An AUTHORED story:layout still applies.
     * It SELECTS nothing: selecting a marker re-seats the layout (measured: positions moved about 0.35 units
     * between steps) and opens a detail sheet that covers the caption on a phone. The markers are lit, not selected.
     *
     * F304, FILTERS FOLLOW THE SAME RULE: each of spotlight, layout and filters is applied only when the
     * step says it. A step WITH story:filter chooses exactly those filters (known names; if it names none
     * the build knows, the filters clear — "exactly those" means no others). A step WITHOUT
     * story:filter leaves the filters as they are, the same rule as a step with no layout.
     */
    // F309 (Matt, 2026-11-25): a step can also carry a whole view as the app's own URL parameters (story:view),
    // applied by the same code a link uses. ONE bridge call: two in the same tick would overwrite each other.
    // EACH STEP STARTS CLEAN ON SELECTION, and FOCUS HAS A CENTRE (Matt, 2026-11-25: "no layout changes like focus").
    // A step that names no selection clears the previous step's; a focus step that names none centres on its first
    // highlight, which is what focus means. Both go through the same parameters a link uses.
    const vp = new URLSearchParams(step.view?.trim() ?? '');
    if (!vp.has('sel')) {
      const stepLayout = vp.get('layout') ?? authored;
      vp.set('sel', stepLayout === 'focus' && step.highlights[0] ? `i:${step.highlights[0]}` : '');
    }
    const view = vp.toString();
    if (step.highlights.length > 0 || authored || authoredFilters !== undefined || view) {
      applyShellyViewAdjust({
        ...(step.highlights.length > 0 ? { spotlight: step.highlights } : {}),
        ...(authored ? { layout: authored } : {}),
        ...(authoredFilters !== undefined ? { filters: authoredFilters } : {}),
        ...(view ? { params: view } : {})
      });
    }

    // Speak step via browser TTS when voice is enabled
    const ts = turtleSettings();
    if (ts.voiceEnabled) {
      speakText(`${step.title}. ${step.content}`);
    }
  }

  /** Keep `?story=<iri>&step=<n>` in the address so a reload (or a copied link) returns to this step. */
  function syncStoryUrl(storyIri: string | null, step: number) {
    if (typeof window === 'undefined') return;
    // Queued with every other address write (SvelteKit 3's replaceState is async; a parallel write from
    // the page's view parameters used to drop step=). A failed write is logged by the queue.
    void updateQuery((params) => {
      if (storyIri) { params.set('story', storyIri); params.set('step', String(step)); }
      else { params.delete('story'); params.delete('step'); }
    }, () => ({}));
  }

  /** Left and right arrows step the story, unless the person is typing or holding a modifier. */
  function onStoryArrows(e: KeyboardEvent) {
    if (!currentStory || currentStory.interaction || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    e.preventDefault();
    if (e.key === 'ArrowRight') { if (storyStepIdx < currentStory.steps.length - 1) storyNext(); }
    else storyPrev();
  }

  onDestroy(() => { if (currentStory) syncStoryUrl(null, 0); });

  /*
   * ON A PHONE THE WALK IS A SLIM STEP BAR, not the bottom sheet (F292.2, chosen from 390px screenshots of
   * both, recorded on kb:story-walk-player). The sheet is a modal that takes most of the screen, so the
   * lit markers it exists to point at were hidden behind it. The bar holds the caption and the controls
   * over a short strip and leaves the canvas visible and tappable. "chat" brings the sheet back.
   */
  let sheetOverride = $state(false);
  // While a story named by a link is still loading, it is already a walk: the sheet must not open and then close
  // again once the story arrives (a visible flash on a phone, and for the length of its closing animation every
  // story control was on the page twice; found by the mobile story-voice test, 2026-11-25).
  const walkBar = $derived(isCompact() && !sheetOverride && (currentStory !== null ? !currentStory.interaction : !!storyId));
  const walkStep = $derived(currentStory && !currentStory.interaction ? currentStory.steps[storyStepIdx] ?? null : null);

  function exitStory() {
    stopAutoPlay(); stopStory(); currentStory = null;
    syncStoryUrl(null, 0);
  }

  function storyNext() {
    if (!currentStory) return;
    stopSpeaking();
    const nextIdx = storyStepIdx + 1;
    playStoryStep(currentStory, nextIdx);
    if (storyAutoPlaying && nextIdx < currentStory.steps.length) startCountdown();
  }

  function storyPrev() {
    if (!currentStory || storyStepIdx <= 0) return;
    stopSpeaking();
    playStoryStep(currentStory, storyStepIdx - 1);
    if (storyAutoPlaying) startCountdown();
  }

  // ── TTS Engine (loaded only after the persisted voice opt-in) ──────────────
  type KokoroModule = typeof import('$lib/integrations/llm/kokoro-tts');
  let kokoro: KokoroModule | null = null;
  let kokoroImport: Promise<KokoroModule> | null = null;
  let ttsBroken = $state(false);
  /** The browser refused sound until the reader clicks (autoplay policy); a "tap to hear" button is the way back. */
  let voiceBlocked = $state(false);
  /** What was being said when the browser refused it, so the tap says that, not something else. */
  let blockedText = '';
  let stopCurrentSpeech: (() => void) | null = null;

  // Track Kokoro load status reactively
  let kokoroReady = $state(false);
  let kokoroLoadPct = $state(0);
  let kokoroPhase = $state<'download' | 'init'>('download');
  function getKokoro(): Promise<KokoroModule> {
    if (kokoro) return Promise.resolve(kokoro);
    if (!kokoroImport) {
      kokoroImport = import('$lib/integrations/llm/kokoro-tts').then((module) => {
        kokoro = module;
        module.onKokoroStatus((status, pct, phase) => {
          kokoroReady = status === 'ready';
          kokoroLoadPct = pct;
          kokoroPhase = phase;
        });
        return module;
      });
    }
    return kokoroImport;
  }

  // A saved `true` is a prior opt-in. A fresh/default or imported graph stays
  // false, so opening text chat cannot fetch Kokoro or an ONNX runtime.
  $effect(() => {
    const ts = turtleSettings();
    if (ts.voiceEnabled && ts.voiceType === 'tts' && !kokoroReady) {
      void getKokoro().then((module) => {
        const current = turtleSettings();
        if (current.voiceEnabled && current.voiceType === 'tts') module.warmup();
      });
    } else if (!ts.voiceEnabled) {
      stopSpeaking();
    }
  });

  // ── Markdown → clean spoken text ────────────────────────────────────────
  function cleanForSpeech(raw: string): string {
    return raw
      .replace(/#{1,6}\s*(.*)/g, '$1.')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/^>\s*/gm, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/--/g, ', ')
      .replace(/^[-•*]\s+/gm, '')
      .replace(/^\d+[.)]\s+/gm, '')
      // Convert newlines to sentence breaks so TTS pauses naturally at paragraphs
      .replace(/\n{2,}/g, '.\n')
      .replace(/\n/g, '. ')
      .replace(/\.\s*\./g, '.')
      .trim();
  }

  // ── Main speak entry point (streaming) ──────────────────────────────────
  // Track pending speech request so stopSpeaking() can cancel a queued load
  let pendingSpeechId = 0;
  let speechQueued = $state(false); // true while waiting for Kokoro model to load

  function speakText(text: string): void {
    const ts0 = turtleSettings();
    if (!ts0.voiceEnabled || ttsBroken) return;
    const clean = cleanForSpeech(text);
    if (!clean) return;

    stopSpeaking();

    const myId = ++pendingSpeechId;
    if (ts0.voiceType === 'hume') void speakWithConfiguredHume(clean, myId);
    else void queueKokoro(clean, myId);
  }

  async function queueKokoro(text: string, myId: number): Promise<void> {
    speechQueued = true;
    try {
      const module = await getKokoro();
      if (pendingSpeechId !== myId || !turtleSettings().voiceEnabled) return;
      await module.getReady();
      if (pendingSpeechId !== myId || !turtleSettings().voiceEnabled) return;
      startStreaming(text, module);
    } catch {
      if (pendingSpeechId === myId) ttsBroken = true;
    } finally {
      if (pendingSpeechId === myId) speechQueued = false;
    }
  }

  function startStreaming(text: string, module: KokoroModule): void {
    if (!turtleSettings().voiceEnabled) return;
    const ts = turtleSettings();
    const voice = ts.kokoroVoice || module.DEFAULT_VOICE;

    stopCurrentSpeech = module.speakStreaming(text, {
      voice,
      rate: ts.speechRate ?? 0.75,
      volume: Math.min((ts.volume ?? 75) / 100, 0.9),
      onStart: () => { storySpeaking = true; voiceBlocked = false; },
      onEnd: () => { storySpeaking = false; stopCurrentSpeech = null; },
      onBlocked: () => {
        console.warn('[kokoro-tts] the browser refused to play sound until the page is clicked; showing "tap to hear"');
        voiceBlocked = true;
        blockedText = text;
        storySpeaking = false;
        stopCurrentSpeech = null;
      },
      onError: (e) => {
        console.warn('[kokoro-tts] streaming failed:', e);
        ttsBroken = true;
        storySpeaking = false;
        stopCurrentSpeech = null;
      },
    });
  }

  /**
   * Narrate through Hume, falling back to the local voice on ANY failure (F5.1). The fallback
   * is deliberate and audible — a remote voice that 401s should change the voice, not the story.
   */
  async function speakWithConfiguredHume(clean: string, myId: number): Promise<void> {
    const ts = turtleSettings();
    const s = settings();
    const [{ planHumeAuth }, { shouldNarrateWithHume }] = await Promise.all([
      import('$lib/integrations/hume/token'),
      import('$lib/integrations/hume/tts'),
    ]);
    if (pendingSpeechId !== myId || !turtleSettings().voiceEnabled) return;
    const plan = planHumeAuth({
      apiKey: ts.humeApiKey || s.humeAiApiKey,
      secretKey: ts.humeSecretKey || s.humeSecretKey,
      tokenUrl: ts.humeTokenUrl,
    });
    if (!shouldNarrateWithHume(ts.voiceType, plan)) {
      await queueKokoro(clean, myId);
      return;
    }
    await speakWithHume(clean, plan, myId);
  }

  async function speakWithHume(clean: string, plan: HumeAuthPlan, myId: number): Promise<void> {
    try {
      const ts = turtleSettings();
      const { resolveHumeTtsAuth, synthesizeHumeSpeech } = await import('$lib/integrations/hume/tts');
      if (pendingSpeechId !== myId || !turtleSettings().voiceEnabled) return;
      const auth = await resolveHumeTtsAuth(plan);
      if (!auth) throw new Error('no usable Hume credential');
      const blob = await synthesizeHumeSpeech({ text: clean, auth, voiceId: ts.humeConfigId });
      if (pendingSpeechId !== myId || !turtleSettings().voiceEnabled) return;

      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.volume = Math.min((ts.volume ?? 75) / 100, 0.9);
      audio.playbackRate = ts.speechRate ?? 1;
      const cleanup = () => { URL.revokeObjectURL(url); storySpeaking = false; stopCurrentSpeech = null; };
      audio.onended = cleanup;
      audio.onerror = cleanup;
      stopCurrentSpeech = () => { audio.pause(); cleanup(); };
      storySpeaking = true;
      try {
        await audio.play();
      } catch (playErr) {
        // A rejected play() (autoplay policy is the common one) never fires onerror, so the
        // object URL would leak and we would fall back holding a live audio element.
        audio.pause();
        cleanup();
        throw playErr;
      }
    } catch (e) {
      if (pendingSpeechId !== myId) return;
      console.warn('[narration] Hume voice unavailable, using the local voice instead:', e);
      storySpeaking = false;
      stopCurrentSpeech = null;
      if (turtleSettings().voiceEnabled) await queueKokoro(clean, myId);
    }
  }

  function stopSpeaking() {
    if (stopCurrentSpeech) {
      stopCurrentSpeech();
      stopCurrentSpeech = null;
    }
    storySpeaking = false;
    speechQueued = false;
    pendingSpeechId++; // invalidate any queued getReady() callback
  }

  // ── Auto-play with countdown ───────────────────────────────────────────
  function startCountdown() {
    clearCountdown();
    const paceSec = currentStory?.pace ?? 40;
    storyCountdown = paceSec;
    storyCountdownTimer = setInterval(() => {
      if (storyDetoured || storyLoading || storySpeaking || speechQueued) return; // freeze during Q&A, TTS, or model loading
      storyCountdown--;
      if (storyCountdown <= 0) {
        clearCountdown();
        if (!currentStory || storyStepIdx >= currentStory.steps.length - 1) {
          stopAutoPlay();
          return;
        }
        storyNext();
        // Restart countdown for the next step
        if (storyAutoPlaying) startCountdown();
      }
    }, 1000);
  }

  function clearCountdown() {
    if (storyCountdownTimer) { clearInterval(storyCountdownTimer); storyCountdownTimer = null; }
    storyCountdown = 0;
  }

  let voiceConfirmPending = $state(false);

  function toggleAutoPlay() {
    if (storyAutoPlaying) {
      stopAutoPlay();
    } else {
      // If voice isn't enabled, ask before starting TTS (downloads ~87MB model)
      const ts = turtleSettings();
      if (!ts.voiceEnabled) {
        voiceConfirmPending = true;
        return;
      }
      startAutoPlay();
    }
  }

  function confirmVoice(enable: boolean) {
    voiceConfirmPending = false;
    if (enable) {
      updateTurtleSettings({ voiceEnabled: true, voiceType: 'tts' });
    }
    startAutoPlay();
  }

  function startAutoPlay() {
    storyAutoPlaying = true;
    if (!storySpeaking && turtleSettings().voiceEnabled) {
      const step = currentStory?.steps[storyStepIdx];
      if (step) {
        speakText(`${step.title}. ${step.content}`);
      }
    }
    startCountdown();
  }

  function stopAutoPlay() {
    storyAutoPlaying = false;
    clearCountdown();
    stopSpeaking();
    if (storyAutoTimer) { clearInterval(storyAutoTimer); storyAutoTimer = null; }
  }

  /** User asks a question during a story — Shelly answers in context, then resumes */
  async function sendStoryQuestion() {
    const text = storyInput.trim();
    if (!text || storyLoading || !currentStory) return;
    storyInput = '';
    storyDetoured = true;
    storyMessages = [...storyMessages, { role: 'user', content: text }];
    storyLoading = true;
    storyErrorMsg = '';

    const step = currentStory.steps[storyStepIdx];
    const contextPrefix = `The user is on step ${storyStepIdx + 1} of "${currentStory.label}": "${step?.title}". Step content: "${step?.content}". ${step?.prompt ? `Elaboration prompt: ${step.prompt}` : ''}\n\nAnswer the user's question in the context of this step and the graph. Be helpful but concise. After answering, remind them they can click "continue" to resume the story.`;

    const { provider, apiKey, model } = resolveChatProvider();
    const s = settings();

    try {
      const resp = await turtleChat({
        consent: aiConsent,
        provider, apiKey, model,
        ollamaBaseUrl: s.ollamaBaseUrl,
        reckonsBaseUrl: s.reckonsBaseUrl,
        messages: [
          { role: 'user', content: contextPrefix },
          { role: 'user', content: text }
        ],
        kbContext: buildKBContext(),
        customPrompt: buildShellyPrompt()
      });
      storyMessages = [...storyMessages, { role: 'shelly', content: resp.message }];
    } catch (e) {
      handleChatError(e, provider);
      storyErrorMsg = errorMsg;
    } finally {
      storyLoading = false;
    }
  }

  function onStoryKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendStoryQuestion(); }
  }

  function resumeStory() {
    storyDetoured = false;
  }

  // ── Action acceptance ──────────────────────────────────────────────────────

  let dismissedActions = $state<Set<string>>(new Set());
  /** Approved queue_jobs cards, by action key → the request IDs they queued (shown live). */
  let queuedJobs = $state<Record<string, string[]>>({});

  function asksForGeneration(prev?: { role: string; content: string }): boolean {
    return prev?.role === 'user' && GENERATION_ASK.test(prev.content);
  }

  function actionKey(msgIdx: number, actionIdx: number) {
    return `${msgIdx}-${actionIdx}`;
  }

  async function acceptAction(action: KBAction, key: string) {
    const now = Date.now();
    try {
      // query_kb: run the query, inject results as next user message, send to Shelly
      if (action.type === 'query_kb') {
        dismissedActions = new Set([...dismissedActions, key]);
        const result = runKBQuery(action.filter);
        input = result;
        await sendMessage();
        return;
      }

      // scrape_url: trigger the ingestion pipeline for a URL
      if (action.type === 'scrape_url') {
        dismissedActions = new Set([...dismissedActions, key]);
        const { ingest } = await import('$lib/stores/ingest.svelte');
        try {
          const result = await ingest({ kind: 'url', url: action.url });
          if (result.phase === 'cancelled') {
            input = `I left "${action.url}" unchanged because you cancelled the archived-entity decision.`;
            await sendMessage();
            return;
          }
          const count = result.statements.length;
          input = `I scraped "${action.url}" and extracted ${count} triples. They've been added as pending statements for review.`;
          await sendMessage();
        } catch (e) {
          errorMsg = e instanceof Error ? e.message : String(e);
        }
        return;
      }

      // queue_jobs: one approval for the whole plan; each job becomes a Job entity in this knowledge base
      if (action.type === 'queue_jobs') {
        const plan = validateJobPlan(action.jobs, generationJobs.capabilities);
        if (!plan.ok) { errorMsg = plan.error; return; }
        const created = await submitJobs(plan.items, 'shelly');
        queuedJobs = { ...queuedJobs, [key]: created.map(r => r.id) };
        return;
      }

      // adjust_view and confirm_source don't create KB records — handle first
      if (action.type === 'adjust_view') {
        applyShellyViewAdjust({
          selectEntity: action.selectEntity,
          layout: action.layout,
          filters: action.filters
        });
        dismissedActions = new Set([...dismissedActions, key]);
        return;
      }

      if (action.type === 'confirm_source') {
        // Direct operation — mark source as trusted
        const { setSourceTrust } = await import('$lib/stores/kb.svelte');
        await setSourceTrust(action.sourceId, 'trusted');
        dismissedActions = new Set([...dismissedActions, key]);
        return;
      }

      // All other actions create KB records attributed to the Shelly session source
      const srcId = await ensureSessionSource();
      const g = { kind: 'iri' as const, value: `urn:kbase:source/${srcId}` };

      if (action.type === 'add_triple') {
        // User explicitly accepted in chat → write directly as confirmed
        const newStmt: Statement = {
          id: uuid(),
          s: { kind: 'iri', value: action.s },
          p: { kind: 'iri', value: action.p },
          o: action.o.startsWith('http') || action.o.startsWith('urn')
            ? { kind: 'iri', value: action.o }
            : { kind: 'literal', value: action.o },
          g,
          sourceId: srcId,
          confidence: 1.0,
          status: 'confirmed',
          gloss: action.label,
          createdAt: now,
          updatedAt: now
        };
        await addStatements([newStmt]);

      } else if (action.type === 'remove_triple') {
        // User explicitly accepted deletion → reject directly
        const match = statements().find(
          (s) =>
            s.s.kind === 'iri' && s.s.value === action.s &&
            s.p.value === action.p &&
            s.o.value === action.o &&
            s.status !== 'rejected' && s.status !== 'superseded'
        );
        if (match) await setStatus(match.id, 'rejected');

      } else if (action.type === 'set_type') {
        // User explicitly accepted type assignment → apply directly as confirmed
        const oldType = statements().find(
          (s) => s.s.value === action.entityIri && s.p.value === RDF_TYPE
          && s.status !== 'rejected' && s.status !== 'superseded'
        );
        if (oldType) await setStatus(oldType.id, 'rejected');

        const typeStmt: Statement = {
          id: uuid(),
          s: { kind: 'iri', value: action.entityIri },
          p: { kind: 'iri', value: RDF_TYPE },
          o: { kind: 'iri', value: action.typeIri },
          g,
          sourceId: srcId,
          confidence: 1.0,
          status: 'confirmed',
          gloss: `Set type to ${action.typeLabel}`,
          createdAt: now,
          updatedAt: now
        };
        await addStatements([typeStmt]);

      } else if (action.type === 'merge_entities') {
        // Merge queued in Review page because it requires redirecting all triples —
        // a multi-step operation the user must confirm with full context there.
        const mergeStmt: Statement = {
          id: uuid(),
          s: { kind: 'iri', value: action.keepEntityIri },
          p: { kind: 'iri', value: 'urn:kbase:meta/suggests-merge' },
          o: { kind: 'iri', value: action.dropEntityIri },
          g,
          sourceId: srcId,
          confidence: 1.0,
          status: 'pending',
          gloss: `Merge "${action.dropEntityLabel}" into "${action.keepEntityLabel}"`,
          createdAt: now,
          updatedAt: now
        };
        await addStatements([mergeStmt]);
      }

      dismissedActions = new Set([...dismissedActions, key]);
    } catch (e) {
      errorMsg = e instanceof Error ? e.message : String(e);
    }
  }

  function dismissAction(key: string) {
    dismissedActions = new Set([...dismissedActions, key]);
  }

  // ── Voice ──────────────────────────────────────────────────────────────────
  const voiceEnabled = $derived(turtleSettings().voiceEnabled);
  const humeVoiceSelected = $derived(voiceEnabled && turtleSettings().voiceType === 'hume');
  let voiceVolume = $state(0);          // 0-1 mic volume from AnalyserNode
  let interimText = $state('');         // live interim transcript (clears on turn end)

  // ── Whisper local STT ────────────────────────────────────────────────────
  let whisperRecording = $state(false);
  let whisperTranscribing = $state(false);
  let whisperController: ReturnType<typeof import('$lib/integrations/llm/whisper-stt').startMicRecording> | null = null;

  async function toggleWhisperMic() {
    if (!turtleSettings().voiceEnabled || turtleSettings().voiceType !== 'tts') return;
    if (whisperRecording) {
      // Stop recording and transcribe
      if (!whisperController) return;
      whisperRecording = false;
      whisperTranscribing = true;
      try {
        const audio = await whisperController.stop();
        const { transcribe } = await import('$lib/integrations/llm/whisper-stt');
        const whisperModel = turtleSettings().whisperModel || 'onnx-community/whisper-tiny';
        const result = await transcribe(audio, whisperModel);
        if (result.text) {
          input = (input ? input + ' ' : '') + result.text;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg !== 'Recording cancelled') {
          errorMsg = `Whisper: ${msg}`;
        }
      } finally {
        whisperTranscribing = false;
        whisperController = null;
      }
    } else {
      // Start recording
      const { startMicRecording } = await import('$lib/integrations/llm/whisper-stt');
      const { registerWhisperConsent } = await import('$lib/stores/download-consent.svelte');
      await registerWhisperConsent();
      if (!turtleSettings().voiceEnabled || turtleSettings().voiceType !== 'tts') return;
      whisperController = startMicRecording();
      whisperRecording = true;
    }
  }

  function stopWhisperCapture() {
    whisperController?.cancel();
    whisperController = null;
    whisperRecording = false;
    whisperTranscribing = false;
  }

  $effect(() => {
    if (!voiceEnabled || turtleSettings().voiceType !== 'tts') stopWhisperCapture();
  });

  onDestroy(() => {
    stopWhisperCapture();
    stopSpeaking();
  });

  function handleVoiceMessage(role: 'user' | 'assistant', content: string, actions?: import('$lib/types/turtle-chat').KBAction[]) {
    messages = [...messages, { role, content, actions: actions ?? [] }];
    tick().then(() => { if (msgListRef) msgListRef.scrollTop = msgListRef.scrollHeight; });
  }

  // ── Markdown-lite renderer ─────────────────────────────────────────────────
  function escHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderMarkdown(text: string): string {
    // 1. Extract fenced code blocks with their content properly escaped
    const blocks: string[] = [];
    text = text.replace(/```[^\n]*\n?([\s\S]*?)```/g, (_, code) => {
      const idx = blocks.push(`<pre><code>${escHtml(code.trimEnd())}</code></pre>`) - 1;
      return `\x00CODE${idx}\x00`;
    });

    // 2. HTML-escape the remaining text so LLM output can't inject markup
    text = escHtml(text);

    // 3. Apply safe inline markdown on already-escaped text
    text = text
      .replace(/^### (.+)$/gm, '<h3>$1</h3>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/✓ /g, '<span class="check">✓ </span>')
      .replace(/\n/g, '<br>');

    // 4. Restore code blocks
    return text.replace(/\x00CODE(\d+)\x00/g, (_, i) => blocks[+i]);
  }

</script>

<svelte:window onkeydown={onStoryArrows} />

<Tabs.Root
  value={tab}
  onValueChange={(v) => {
    // Auto-pause story when navigating away from explore tab
    if (tab === 'explore' && v !== 'explore' && currentStory && storyAutoPlaying) {
      stopAutoPlay();
    }
    tab = v as Tab;
    if (v === 'explore' && !exploreStarted && !askConsentFirst()) {
      exploreStarted = true;
      sendExploreMessage(null);
    }
  }}
>
<AdaptivePanel corner="bottom-left" width={360} minWidth={240} maxWidth={800} zIndex={350}
  title="Shelly" open={!walkBar} onOpenChange={(o) => { if (!o && !walkBar) onclose(); }}
  extraStyle={voiceVolume > 0.05 ? `box-shadow: 0 0 ${8 + voiceVolume * 28}px ${2 + voiceVolume * 10}px color-mix(in srgb, #4caf50 ${Math.round(voiceVolume * 55)}%, transparent)` : ''}
>
  {#snippet header()}
    <div class="panel-header">
      <img src="/svg/head1.svg" alt="" class="turtle-icon" />
      <Tabs.List class="tcp-tab-list">
        <Tabs.Trigger value="tutorial" class="tcp-tab">learn</Tabs.Trigger>
        {#if aiOn('chat')}<Tabs.Trigger value="chat" class="tcp-tab">chat</Tabs.Trigger>{/if}
        <Tabs.Trigger value="explore" class={!exploreTried && tab !== 'explore' ? 'tcp-tab tcp-tab-pulse' : 'tcp-tab'}>explore</Tabs.Trigger>
      </Tabs.List>
      <button class="close" onclick={onclose} aria-label="close">✕</button>
    </div>
  {/snippet}

  <!--
    ASK BEFORE A MODEL SEES THE GRAPH, AT PANEL LEVEL (Matt, 2026-09-18: opt-in model usage for
    people wary of AI).
    
    This first lived inside the chat tab, which was a dead end: `explore` runs a model on open, hit
    the closed gate and showed "Shelly needs permission…" with no way anywhere to give it. A consent
    prompt that is not reachable from the surface that triggered the request is not a gate, it is a
    wall. Above the tabs, every path that needs permission can also grant it.
    
    Separate from the model-DOWNLOAD gate, which asks about bytes and never fires again once a model
    is cached. Someone wary of AI is not worried about a 33MB download; they are worried about what
    the model is shown. Naming WHERE it runs matters more than the word "AI": "runs on this device"
    and "sends to openai" are different promises, and only one of them needs thinking about.
  -->
  {#if !aiOn('chat')}
    {#if tab !== 'tutorial' && !currentStory}<div class="ai-consent"><AiOffNote feature="chat" what="Shelly’s guides and stories still work; her answers need AI." /></div>{/if}
  {:else if aiConsent === undefined && consentWanted}
    <div class="ai-consent" role="group" aria-label="Allow Shelly to use a model">
      <p class="ai-consent-q">Shelly answers by sending the relevant parts of your graph to a language model.</p>
      <p class="ai-consent-where mono">{isWasmProvider ? 'runs on this device — nothing leaves it' : `sends to ${chatProvider}`}</p>
      <div class="ai-consent-actions">
        <button class="primary" onclick={() => grantAiConsent(true)}>Allow</button>
        <button onclick={() => grantAiConsent(false)}>Not now</button>
      </div>
    </div>
  {:else if aiConsent === 'declined' && consentWanted}
    <div class="ai-consent">
      <p class="ai-consent-q">Shelly's model is off, so answers are unavailable. Everything that needs no model still works.</p>
      <div class="ai-consent-actions">
        <button class="primary" onclick={() => grantAiConsent(true)}>Turn it on</button>
      </div>
    </div>
  {/if}

  {#if tab !== 'tutorial' && !alphaNoteDismissed}
    <p class="alpha-line" role="note">
      <span><strong>Alpha</strong> · v{__APP_VERSION__}, one maintainer. Expect rough edges.</span>
      <button class="alpha-line-x" onclick={dismissAlphaNote} aria-label="Dismiss the alpha note" title="Dismiss">✕</button>
    </p>
  {/if}

  <!-- ── Tutorial tab ── -->
  <Tabs.Content value="tutorial" class="tcp-tab-content">
    <div class="tutorial">
      {#if isEmptyKB}
        <div class="starter-section">
          <p class="starter-heading mono">pick a starter graph</p>
          <div class="starter-grid">
            {#each ONBOARDING_TEMPLATES as tmpl}
              <button
                class="starter-card"
                class:loading={loadingStarter === tmpl.id}
                onclick={() => loadStarterTemplate(tmpl.id)}
                disabled={loadingStarter !== null}
                title={tmpl.description}
              >
                <span class="starter-icon">{tmpl.icon}</span>
                <span class="starter-label">{tmpl.label}</span>
                {#if loadingStarter === tmpl.id}
                  <span class="starter-loading mono">…</span>
                {/if}
              </button>
            {/each}
            <button
              class="starter-card starter-blank"
              onclick={() => loadStarterTemplate('blank')}
              disabled={loadingStarter !== null}
              title={BLANK_TEMPLATE.description}
            >
              <span class="starter-icon">{BLANK_TEMPLATE.icon}</span>
              <span class="starter-label">import own</span>
            </button>
          </div>
          <div class="starter-divider"></div>
        </div>
      {/if}

      <!--
        HELP LIVES HERE, NOT IN A FLOATING BUBBLE (Matt, 2026-09-18: "Screen real estate is
        precious, maybe these things should be in the Shelly chat panel" — yes, and `learn` is
        already the help surface, so this costs no new pixels and needs no gating rules of its own.
        A `?` bubble would be one more always-on overlay, which is the exact class of thing that
        just leaked onto the landing four times).

        THE ALPHA NOTE IS HERE BECAUSE IT IS TRUE, not as a disclaimer. kb:honest-status: naming a
        limitation beside the thing it limits beats a footer nobody reads.
      -->
      <div class="help-block">
        <p class="help-heading mono">about this app</p>
        <p class="help-alpha">
          Reckons.AI is <strong>alpha</strong> — v{__APP_VERSION__}, one maintainer. Things will be rough, and
          some of what you see is newer than its own documentation.
        </p>
        <div class="help-links">
          <a href="/docs">Read the docs →</a>
          <a href="/?welcome">See the welcome page →</a>
          <button class="help-link-btn" onclick={() => openFeedback('shelly-learn')}>Send feedback →</button>
        </div>
        <p class="help-note mono">
          Shelly answers from YOUR graph, not from the documentation — so for questions about how
          Reckons.AI itself works, the docs are the better place to look.
        </p>
      </div>
      <div class="step-body">
        <h3 class="step-title">{currentStep.title}</h3>
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        <div class="step-content">{@html renderMarkdown(currentStep.body)}</div>
      </div>

      <div class="step-nav">
        <div class="step-dots">
          {#each STEPS as _, i}
            <button
              class="dot"
              class:active={i === tutorialStep}
              onclick={() => (tutorialStep = i)}
              aria-label={`step ${i + 1}`}
            ></button>
          {/each}
        </div>
        <div class="step-buttons">
          {#if tutorialStep > 0}
            <button onclick={() => (tutorialStep -= 1)}>← back</button>
          {/if}
          {#if !isLastStep}
            <button class="primary" onclick={() => (tutorialStep += 1)}>next →</button>
          {:else if aiOn('chat')}
            <button class="primary" onclick={() => (tab = 'chat')}>start chatting →</button>
          {/if}
        </div>
      </div>

    </div>
  </Tabs.Content>

  <!-- ── Chat tab ── -->
  <Tabs.Content value="chat" class="tcp-tab-content">
    <div class="chat">
      <div class="msg-list" bind:this={msgListRef}>
        {#if messages.length === 0}
          <div class="intro">
            {#if isEmptyKB}
              <p>Hi! I'm Shelly <img src="/svg/head1.svg" alt="" class="msg-icon" style="display:inline;vertical-align:middle" /></p>
              <p>Your graph is empty. Load a starter graph to explore, or import your own content:</p>
              <div class="starter-grid">
                {#each ONBOARDING_TEMPLATES as tmpl}
                  <button
                    class="starter-card"
                    class:loading={loadingStarter === tmpl.id}
                    onclick={() => loadStarterTemplate(tmpl.id)}
                    disabled={loadingStarter !== null}
                    title={tmpl.description}
                  >
                    <span class="starter-icon">{tmpl.icon}</span>
                    <span class="starter-label">{tmpl.label}</span>
                    {#if loadingStarter === tmpl.id}<span class="starter-loading mono">…</span>{/if}
                  </button>
                {/each}
                <button class="starter-card starter-blank" onclick={() => loadStarterTemplate('blank')} disabled={loadingStarter !== null}>
                  <span class="starter-icon">{BLANK_TEMPLATE.icon}</span>
                  <span class="starter-label">import own</span>
                </button>
              </div>
              <p class="intro-or mono">— or ask me anything —</p>
            {:else}
              <p>Hi! I'm Shelly <img src="/svg/head1.svg" alt="" class="msg-icon" style="display:inline;vertical-align:middle" /></p>
              <p>Ask me anything about your graph, or say things like:</p>
              <ul>
                <li>"What types of entities do I have?"</li>
                <li>"Add a relation between coffee and caffeine"</li>
                <li>"What is the Turtle format?"</li>
              </ul>
            {/if}
          </div>
        {/if}

        {#if generationJobs.requests.length > 0 || messages.some(m => m.role === 'user' && GENERATION_ASK.test(m.content))}
          <!-- The runner's state and connect control live with the conversation, not only in the Generated assets story. -->
          <div class="runner-strip"><RunnerConnect compact /></div>
        {/if}

        {#each messages as msg, msgIdx}
          <div class="msg" class:user={msg.role === 'user'} class:assistant={msg.role === 'assistant'} class:voice-msg={'_voice' in msg && msg._voice}>
            {#if msg.role === 'assistant'}
              <img src="/svg/head1.svg" alt="" class="msg-icon" />
            {/if}
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            <div class="msg-body">{@html renderMarkdown(msg.content)}</div>

            {#if msg.role === 'assistant' && !generationJobs.capabilities && !(msg.actions ?? []).some(a => a.type === 'queue_jobs') && asksForGeneration(messages[msgIdx - 1])}
              <!-- Whatever the model wrote, an asset request with no runner connected always gets the connect control. -->
              <RunnerConnect />
            {/if}

            {#if msg.actions && msg.actions.length > 0}
              <div class="actions">
                {#each msg.actions as action, aIdx}
                  {@const key = actionKey(msgIdx, aIdx)}
                  {#if !dismissedActions.has(key)}
                    <div class="action-card"
                      class:action-danger={action.type === 'remove_triple'}
                      class:action-merge={action.type === 'merge_entities'}
                    >
                      {#if action.type === 'add_triple'}
                        <span class="action-badge">add fact</span>
                        <span class="action-desc">{action.label}</span>
                      {:else if action.type === 'remove_triple'}
                        <span class="action-badge badge-danger">remove fact</span>
                        <span class="action-desc">{action.label}</span>
                      {:else if action.type === 'set_type'}
                        <span class="action-badge">set type</span>
                        <span class="action-desc">{action.entityLabel} → {action.typeLabel}</span>
                      {:else if action.type === 'merge_entities'}
                        <span class="action-badge badge-merge">merge entities</span>
                        <span class="action-desc merge-desc">
                          <span class="drop-entity">{action.dropEntityLabel}</span>
                          <span class="merge-arrow">→</span>
                          <span class="keep-entity">{action.keepEntityLabel}</span>
                        </span>
                        <span class="action-hint">all facts from "{action.dropEntityLabel}" will move to "{action.keepEntityLabel}"</span>
                      {:else if action.type === 'confirm_source'}
                        <span class="action-badge">confirm source</span>
                        <span class="action-desc">{action.sourceTitle}</span>
                      {:else if action.type === 'adjust_view'}
                        <span class="action-badge badge-nav">navigate</span>
                        <span class="action-desc">{action.label}</span>
                        {#if action.layout || action.filters?.length}
                          <span class="action-hint">
                            {[action.layout ? `layout: ${action.layout}` : '', action.filters?.length ? `filters: ${action.filters.join(', ')}` : ''].filter(Boolean).join(' · ')}
                          </span>
                        {/if}
                      {:else if action.type === 'query_kb'}
                        <span class="action-badge badge-query">query graph</span>
                        <span class="action-desc">{action.label}</span>
                        <span class="action-hint">runs filter and returns results so I can help with next steps</span>
                      {:else if action.type === 'scrape_url'}
                        <span class="action-badge badge-scrape">scrape URL</span>
                        <span class="action-desc">{action.label}</span>
                        <span class="action-hint">{action.url}</span>
                      {:else if action.type === 'queue_jobs'}
                        {@const plan = validateJobPlan(action.jobs, generationJobs.capabilities)}
                        <span class="action-badge badge-query">local jobs</span>
                        <span class="action-desc">{action.label}</span>
                        {#if queuedJobs[key]}
                          <JobStatusList ids={queuedJobs[key]} />
                        {:else if plan.ok}
                          <span class="action-hint">{#each describePlan(plan.items) as line}{line}<br />{/each}runs on your computer, one job at a time; each result is added here for review</span>
                        {:else}
                          <span class="action-hint">{plan.error}</span>
                          {#if !generationJobs.capabilities}<RunnerConnect />{/if}
                        {/if}
                      {/if}
                      {#if !(action.type === 'queue_jobs' && queuedJobs[key])}
                        <div class="action-btns">
                          <button class="primary sm" onclick={() => acceptAction(action, key)}
                            disabled={action.type === 'queue_jobs' && (generationJobs.busy || !validateJobPlan(action.jobs, generationJobs.capabilities).ok)}>
                            {action.type === 'query_kb' ? 'run' : action.type === 'scrape_url' ? 'scrape' : action.type === 'queue_jobs' ? `queue ${action.jobs?.length ?? 0}` : 'accept'}
                          </button>
                          <button class="sm" onclick={() => dismissAction(key)}>dismiss</button>
                        </div>
                      {/if}
                    </div>
                  {/if}
                {/each}
              </div>
            {/if}
          </div>
        {/each}

        {#if loading}
          <div class="msg assistant">
            <img src="/svg/head1.svg" alt="" class="msg-icon" />
            <div class="msg-body thinking">
              <span></span><span></span><span></span>
            </div>
          </div>
        {/if}

        {#if interimText}
          <div class="msg user interim-msg">
            <div class="msg-body interim-body">{interimText}<span class="interim-cursor">|</span></div>
          </div>
        {/if}
      </div>

      {#if errorMsg}
        <p class="error">
          {errorMsg}
          {#if errorLink}
            <a href={errorLink.href} class="error-link">{errorLink.label}</a>
          {/if}
        </p>
      {/if}

      {#if isWasmProvider && wasmStatus() !== 'ready'}
        <div class="wasm-status" class:wasm-error={wasmStatus() === 'error'}>
          {#if wasmStatus() === 'error'}
            <span class="wasm-label">model error: {wasmStatusText()}</span>
          {:else}
            <span class="wasm-label">
              {wasmStatus() === 'idle' ? 'wasm model not loaded' : wasmStatusText() || 'loading model…'}
            </span>
            <div class="wasm-bar-track">
              {#if wasmPct() > 0}
                <div class="wasm-bar-fill" style="width: {wasmPct()}%"></div>
              {:else if wasmStatus() === 'loading'}
                <div class="wasm-bar-fill wasm-bar-pulse"></div>
              {/if}
            </div>
            {#if wasmPct() > 0}
              <span class="wasm-pct">{wasmPct()}%</span>
            {/if}
          {/if}
        </div>
      {/if}

      <div class="input-row">
        <textarea
          bind:value={input}
          onkeydown={onKeydown}
          placeholder="ask shelly…"
          rows="2"
          disabled={loading || (isWasmProvider && wasmStatus() === 'loading')}
        ></textarea>
        <button class="send primary" onclick={sendMessage} disabled={loading || !input.trim() || (isWasmProvider && wasmStatus() === 'loading')}>
          ↑
        </button>
        {#if !voiceEnabled}
          <button
            class="mic-btn voice-off"
            onclick={() => goto('/settings?for=shelly')}
            title="Voice is off by default — enable it in Shelly settings"
            aria-label="Voice is off; open voice settings"
          >🎤×</button>
        {:else if humeVoiceSelected}
          {#await import('./ShellyVoice.svelte')}
            <span class="voice-control-loading mono">voice…</span>
          {:then voiceModule}
            {@const ShellyVoice = voiceModule.default}
            <ShellyVoice
              onclose={() => {}}
              onmessage={handleVoiceMessage}
              oninterim={(t) => { interimText = t; tick().then(() => { if (msgListRef) msgListRef.scrollTop = msgListRef.scrollHeight; }); }}
              onvolume={(v) => { voiceVolume = v; }}
            />
          {:catch}
            <a class="voice-error-link mono" href="/settings?for=shelly">voice unavailable</a>
          {/await}
        {:else}
          <button
            class="mic-btn"
            class:recording={whisperRecording}
            class:transcribing={whisperTranscribing}
            onclick={toggleWhisperMic}
            disabled={whisperTranscribing || loading}
            title={whisperRecording ? 'Stop recording' : whisperTranscribing ? 'Transcribing...' : 'Voice input (Whisper)'}
          >
            {whisperTranscribing ? '...' : whisperRecording ? '■' : '🎤'}
          </button>
        {/if}
      </div>
    </div>
  </Tabs.Content>

  <!-- ── Explore tab (stories + LLM tour) ── -->
  <Tabs.Content value="explore" class="tcp-tab-content">
    {#if currentStory?.interaction === 'generate-assets'}
      <GenerationStory onexit={() => { stopAutoPlay(); stopStory(); currentStory = null; }} />
    {:else if currentStory}
      <!-- Story playback -->
      <div class="chat">
        <div class="msg-list" bind:this={storyListRef}>
          {#each storyMessages as msg, i (i)}
            {#if msg.role === 'shelly'}
              <div class="msg assistant" class:step-msg={msg.isStep}>
                <img src="/svg/head1.svg" alt="" class="msg-icon" />
                <div class="msg-body">
                  {@html renderMarkdown(msg.content)}
                  <!-- F261: what the step offers, one click each. Offered, never applied: the reader's
                       click is the consent, and story-offers.ts limits what may be offered at all. -->
                  {#if msg.isStep && msg.stepIdx !== undefined && currentStory?.steps[msg.stepIdx]?.offers?.length}
                    {@render offerButtons(currentStory.steps[msg.stepIdx].offers ?? [])}
                  {/if}
                </div>
              </div>
            {:else}
              <div class="msg user">
                <div class="msg-body">{@html renderMarkdown(msg.content)}</div>
              </div>
            {/if}
          {/each}

          {#if storyLoading}
            <div class="msg assistant">
              <img src="/svg/head1.svg" alt="" class="msg-icon" />
              <div class="msg-body thinking"><span></span><span></span><span></span></div>
            </div>
          {/if}

          {#if storyErrorMsg}
            <p class="error">
              {storyErrorMsg}
              {#if errorLink}
                <a href={errorLink.href} class="error-link">{errorLink.label}</a>
              {/if}
            </p>
          {/if}
        </div>

        <div class="story-footer">
          <!-- Progress bar -->
          <div class="story-progress">
            <div class="story-progress-bar" style="width: {(() => {
              const total = currentStory.steps.length;
              if (total === 0) return 0;
              const basePct = (storyStepIdx / total) * 100;
              const stepFrac = (1 / total) * 100;
              const withinStep = storyAutoPlaying && storyCountdown > 0 && currentStory.pace > 0
                ? (1 - storyCountdown / currentStory.pace) * stepFrac
                : stepFrac;
              return basePct + withinStep;
            })()}%"></div>
          </div>
          {#if voiceConfirmPending}
            <div class="voice-confirm">
              <span class="voice-confirm-text">Enable voice narration? Downloads ~87 MB on first use.</span>
              <div class="voice-confirm-btns">
                <button class="primary sm" onclick={() => confirmVoice(true)}>Enable voice</button>
                <button class="sm" onclick={() => confirmVoice(false)}>No, just auto-advance</button>
              </div>
            </div>
          {/if}
          <div class="story-controls">
            <span class="story-step-label mono">{storyStepIdx + 1} / {currentStory.steps.length}</span>
            <div class="story-nav">
              <button class="story-btn" onclick={storyPrev} disabled={storyStepIdx <= 0 || storyLoading} title="Previous step" aria-label="Previous step">←</button>
              <button class="story-btn" class:active={storyAutoPlaying} onclick={toggleAutoPlay} disabled={storyLoading} title={storyAutoPlaying ? 'Pause' : 'Auto-play'}>
                {storyAutoPlaying ? '⏸' : '▶'}
              </button>
              <button class="story-btn" onclick={storyNext} disabled={storyStepIdx >= currentStory.steps.length - 1 || storyLoading} title="Next step" aria-label="Next step">→</button>
            </div>
            <div class="story-audio">
              {#if voiceBlocked && turtleSettings().voiceEnabled}
                <!-- The click IS the permission: browsers allow sound after a gesture on the page. -->
                <button class="story-btn story-voice-blocked mono" onclick={() => { voiceBlocked = false; speakText(blockedText || (currentStory?.steps[storyStepIdx] ? `${currentStory.steps[storyStepIdx].title}. ${currentStory.steps[storyStepIdx].content}` : '')); }}
                  title="Your browser holds sound back until you click the page once" aria-label="Tap to hear Shelly">▶ tap to hear</button>
              {:else if ttsBroken}
                <a href="/settings?for=shelly" class="tts-broken-hint mono">try Hume.AI voice</a>
              {:else if turtleSettings().voiceEnabled && !kokoroReady}
                <span class="tts-loading mono" title="Downloading Kokoro voice model — first time only">{kokoroPhase === 'init' ? 'starting voice…' : kokoroLoadPct > 0 ? `voice ${kokoroLoadPct}%` : 'loading voice…'}</span>
              {:else}
                <button
                  class="story-btn story-voice-toggle"
                  class:muted={!turtleSettings().voiceEnabled}
                  onclick={() => {
                    const ts = turtleSettings();
                    if (!ts.voiceEnabled) {
                      ttsBroken = false;
                      updateTurtleSettings({ voiceEnabled: true, voiceType: 'tts' });
                    } else {
                      updateTurtleSettings({ voiceEnabled: false });
                      stopSpeaking();
                    }
                  }}
                  title={turtleSettings().voiceEnabled ? 'Mute voice' : 'Enable voice'}
                >
                  ♪
                </button>
                <button class="story-btn story-vol-toggle" onclick={() => showVolumeSlider = !showVolumeSlider} title={kokoroReady ? 'Volume · Kokoro' : kokoroPhase === 'init' ? 'Volume · starting voice…' : 'Volume · loading voice model...'}>
                  {turtleSettings().voiceEnabled ? '🔊' : '🔇'}
                </button>
              {/if}
            </div>
            {#if storyAutoPlaying && storyCountdown > 0}
              <span class="story-timer mono" class:speaking={storySpeaking}>
                {storyCountdown}s
              </span>
            {/if}
            <button class="story-btn story-exit" onclick={exitStory} title="Exit story mode" aria-label="Exit story mode">✕ exit story mode</button>
          </div>
          {#if showVolumeSlider}
            <div class="story-volume-row">
              <span class="vol-label mono">vol</span>
              <input
                type="range"
                min="0"
                max="100"
                value={turtleSettings().volume ?? 75}
                oninput={(e) => updateTurtleSettings({ volume: +(e.target as HTMLInputElement).value })}
                class="vol-slider"
              />
              <span class="vol-val mono">{turtleSettings().volume ?? 75}</span>
            </div>
          {/if}

          <!-- Q&A input -->
          <div class="input-row">
            <textarea
              bind:value={storyInput}
              onkeydown={onStoryKeydown}
              placeholder="ask about this step…"
              rows="2"
              disabled={storyLoading}
            ></textarea>
            <button class="send primary" onclick={sendStoryQuestion} disabled={storyLoading || !storyInput.trim()}>
              ↑
            </button>
          </div>
          {#if storyDetoured}
            <button class="story-resume" onclick={resumeStory}>
              continue story →
            </button>
          {/if}
        </div>
      </div>
    {:else}
      <!-- Story picker + LLM explore -->
      <div class="chat">
        {#if kbStories.length > 0}
          <div class="explore-stories">
            <p class="explore-stories-label mono">stories</p>
            <div class="explore-story-chips">
              {#each kbStories as story (story.id)}
                <button class="explore-story-chip" onclick={() => openStory(story)}>
                  <span class="chip-title">{story.label}</span>
                  <span class="chip-meta mono">{story.steps.length} steps</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}

        <div class="msg-list" bind:this={exploreListRef}>
          {#if exploreMessages.length === 0 && exploreLoading}
            <div class="msg assistant">
              <img src="/svg/head1.svg" alt="" class="msg-icon" />
              <div class="msg-body thinking" role="status">
                <span class="thinking-label mono">reading your graph…</span>
                <span class="thinking-dots" aria-hidden="true">
                  <span></span><span></span><span></span>
                </span>
              </div>
            </div>
          {/if}

          {#each exploreMessages as msg, i (i)}
            {#if msg.role === 'shelly'}
              <div class="msg assistant">
                <img src="/svg/head1.svg" alt="" class="msg-icon" />
                <div class="msg-body">{@html renderMarkdown(msg.content)}</div>
              </div>
            {:else}
              <div class="msg user">
                <div class="msg-body">{@html renderMarkdown(msg.content)}</div>
              </div>
            {/if}
          {/each}

          {#if exploreLoading && exploreMessages.length > 0}
            <div class="msg assistant">
              <img src="/svg/head1.svg" alt="" class="msg-icon" />
              <div class="msg-body thinking" role="status">
                <span class="thinking-label mono">thinking…</span>
                <span class="thinking-dots" aria-hidden="true">
                  <span></span><span></span><span></span>
                </span>
              </div>
            </div>
          {/if}

          {#if exploreErrorMsg}
            <p class="error">
              {exploreErrorMsg}
              {#if errorLink}
                <a href={errorLink.href} class="error-link">{errorLink.label}</a>
              {/if}
            </p>
          {/if}
        </div>

        <div class="explore-footer">
          <div class="input-row">
            <textarea
              bind:value={exploreInput}
              onkeydown={onExploreKeydown}
              placeholder="answer or ask Shelly…"
              rows="2"
              disabled={exploreLoading}
            ></textarea>
            <button class="send primary" onclick={sendExploreInput} disabled={exploreLoading || !exploreInput.trim()}>
              ↑
            </button>
          </div>
          <button class="next-stop" onclick={() => sendExploreMessage('Continue to the next stop.')} disabled={exploreLoading}>
            next stop →
          </button>
          <!-- F248: the tour ends with the person's first real decision. Not left to the model:
               a first visit usually has no model, and the tour would never get there. -->
          {#if tourPendingCount > 0}
            <a class="tour-review" href="/review">
              {tourPendingCount} {tourPendingCount === 1 ? 'fact waits' : 'facts wait'} for your decision in Review →
            </a>
          {/if}
        </div>
      </div>
    {/if}
  </Tabs.Content>
</AdaptivePanel>
</Tabs.Root>

{#snippet offerButtons(offers: StoryOffer[])}
  <div class="step-offers">
    {#each offers as offer (offer.label)}
      {#if offer.kind === 'setting'}
        {@const done = offerApplied(offer, settings())}
        <button class="step-offer" class:done disabled={done}
          onclick={() => updateSettings({ [offer.key]: offer.value })}>
          {done ? '✓ ' : ''}{offer.label}
        </button>
      {:else}
        <button class="step-offer" onclick={() => goto(offer.path)}>{offer.label} →</button>
      {/if}
    {/each}
  </div>
{/snippet}

{#if walkBar && walkStep && currentStory}
  <!--
    The phone's story bar carries what the desktop story view does (Matt, 2026-11-25: "heavily test mobile and desktop
    for full story"): the step's offers (the ring step's jump was missing here), play and the voice gate, "tap to
    hear" when the browser holds sound back, and the alpha note.
  -->
  <section class="walk-bar" aria-label="Story: {currentStory.label}">
    {#if !alphaNoteDismissed}
      <p class="alpha-line walk-alpha" role="note">
        <span><strong>Alpha</strong> · v{__APP_VERSION__}, one maintainer. Expect rough edges.</span>
        <button class="alpha-line-x" onclick={dismissAlphaNote} aria-label="Dismiss the alpha note" title="Dismiss">✕</button>
      </p>
    {/if}
    <div class="walk-text">
      <strong class="walk-title">{walkStep.title}</strong>
      <p class="walk-caption">{walkStep.content}</p>
    </div>
    {#if walkStep.offers?.length}{@render offerButtons(walkStep.offers)}{/if}
    {#if voiceConfirmPending}
      <div class="voice-confirm">
        <span class="voice-confirm-text">Enable voice narration? Downloads ~87 MB on first use.</span>
        <div class="voice-confirm-btns">
          <button class="primary sm" onclick={() => confirmVoice(true)}>Enable voice</button>
          <button class="sm" onclick={() => confirmVoice(false)}>No, just auto-advance</button>
        </div>
      </div>
    {/if}
    {#if voiceBlocked && turtleSettings().voiceEnabled}
      <button class="story-btn story-voice-blocked mono" onclick={() => { voiceBlocked = false; speakText(blockedText || `${walkStep.title}. ${walkStep.content}`); }}
        title="Your browser holds sound back until you tap the page once" aria-label="Tap to hear Shelly">▶ tap to hear</button>
    {/if}
    <div class="walk-controls">
      <span class="story-step-label mono" aria-live="polite">{storyStepIdx + 1} / {currentStory.steps.length}</span>
      {#if storyAutoPlaying && storyCountdown > 0}<span class="story-timer mono" class:speaking={storySpeaking}>{storyCountdown}s</span>{/if}
      <button class="story-btn" onclick={storyPrev} disabled={storyStepIdx <= 0} aria-label="Previous step">←</button>
      <button class="story-btn" class:active={storyAutoPlaying} onclick={toggleAutoPlay} aria-label={storyAutoPlaying ? 'Pause' : 'Auto-play'}>{storyAutoPlaying ? '⏸' : '▶'}</button>
      <button class="story-btn" onclick={storyNext} disabled={storyStepIdx >= currentStory.steps.length - 1} aria-label="Next step">→</button>
      <button class="story-btn" onclick={() => (sheetOverride = true)} aria-label="Open Shelly chat">chat</button>
      <button class="story-btn story-exit" onclick={() => { exitStory(); onclose(); }} aria-label="Exit story mode">✕</button>
    </div>
  </section>
{/if}


<style>
  .walk-bar {
    position: fixed; left: 0; right: 0; bottom: calc(env(safe-area-inset-bottom, 0px) + 58px); z-index: 350;
    display: flex; flex-direction: column; gap: 0.35rem; padding: 0.55rem 0.75rem;
    /* Opaque: at 94% the perspective switch beneath showed through the caption (seen on a 412px phone, 2026-11-25). */
    background: var(--surface, #111); border-top: 1px solid var(--line, #333);
    box-shadow: 0 -6px 20px rgba(0,0,0,0.35);
  }
  .walk-text { max-height: 26vh; overflow-y: auto; }
  .walk-title { color: var(--accent); font-size: 0.9rem; }
  .walk-caption { margin: 0.2rem 0 0; font-size: 0.82rem; line-height: 1.4; }
  .walk-controls { display: flex; align-items: center; gap: 0.35rem; justify-content: space-between; }
  .walk-bar .step-offers { margin-top: 0; }
  .walk-alpha { margin: -0.55rem -0.75rem 0; }
  /* ── Header ── */
  .panel-header {
    display: flex;
    align-items: center;
    width: 100%;
    box-sizing: border-box;
    gap: 0.5rem;
    padding: 0.6rem 0.75rem;
    border-bottom: 1px solid var(--line);
    background: rgba(26, 155, 142, 0.08);
    cursor: grab; /* drag handle for SnapPanel */
    user-select: none;
  }
  .turtle-icon { height: 1.1rem; width: auto; }
  :global(.tcp-tab-list) {
    display: flex;
    gap: 0.2rem;
    flex: 1;
  }
  :global(.tcp-tab) {
    padding: 0.25rem 0.65rem;
    font-size: 0.7rem;
    font-family: var(--font-mono);
    text-transform: lowercase;
    border-radius: 999px;
    border: 1px solid transparent;
    color: var(--muted);
    background: none;
    cursor: pointer;
    transition: all 0.15s;
  }
  /* Explore, until first opened: a soft ring that breathes. Reduced motion gets the ring without the breathing. */
  :global(.tcp-tab-pulse) {
    border-color: var(--accent);
    color: var(--accent);
    animation: -global-tcp-explore-pulse 1.8s ease-in-out infinite;
  }
  @keyframes -global-tcp-explore-pulse {
    0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 55%, transparent); }
    50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent) 0%, transparent); }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.tcp-tab-pulse) { animation: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 45%, transparent); }
  }
  .alpha-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin: 0;
    padding: 0.3rem 0.75rem;
    font-size: 0.72rem;
    line-height: 1.35;
    color: var(--ink-2);
    background: var(--data-soft);
    border-bottom: 1px solid color-mix(in srgb, var(--data) 40%, transparent);
  }
  .alpha-line strong { color: var(--ink); letter-spacing: 0.04em; }
  .alpha-line-x {
    background: none;
    border: none;
    color: var(--muted);
    cursor: pointer;
    font-size: 0.7rem;
    padding: 0.15rem 0.3rem;
    min-width: 24px;
    min-height: 24px;
  }
  .alpha-line-x:hover { color: var(--ink); }
  .story-voice-blocked {
    border-color: var(--accent);
    color: var(--accent);
    animation: -global-tcp-explore-pulse 1.8s ease-in-out infinite;
    white-space: nowrap;
  }
  @media (prefers-reduced-motion: reduce) { .story-voice-blocked { animation: none; } }
  :global(.tcp-tab[data-state="active"]) {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }
  /*
   * THE PANEL BODY IS A COLUMN, SO A TAB FILLS WHAT THE CONSENT BOX LEAVES. SnapPanel's content box
   * is a plain block, so the active tab took the panel's whole height and then started below the
   * consent prompt: with a tour message on screen the explore footer (the input, "next stop" and the
   * link to Review) sat below the panel's bottom edge. Found by tests/visual/first-visit-surfaces
   * on 2026-10-09 (the link painted at y=935 in a 900px window). Scoped with :has() to the box that
   * holds these tabs, so no other panel changes.
   */
  :global(.snap-content:has(> .tcp-tab-content)) {
    display: flex;
    flex-direction: column;
  }
  :global(.snap-content:has(> .tcp-tab-content) > :not(.tcp-tab-content)) {
    flex-shrink: 0;
  }
  :global(.tcp-tab-content) {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
    overflow: hidden;
  }
  :global(.tcp-tab-content[hidden]) {
    display: none;
  }
  .close {
    background: none;
    border: none;
    color: var(--muted);
    cursor: pointer;
    font-size: 0.85rem;
    padding: 0.2rem 0.4rem;
    border-radius: var(--rad-sm);
    transition: color 0.15s;
  }
  .close:hover { color: var(--ink); }

  /* ── Interim transcript bubble ── */
  .interim-msg { opacity: 0.65; }
  .interim-body { font-style: italic; }
  .interim-cursor {
    display: inline-block;
    width: 1px;
    height: 0.9em;
    background: currentColor;
    margin-left: 2px;
    vertical-align: text-bottom;
    animation: blink 1s step-end infinite;
  }
  @keyframes blink {
    0%, 100% { opacity: 1; }
    50%       { opacity: 0; }
  }

  /* ── Tutorial ── */
  /*
   * CONSENT PROMPT — above the tabs, so every path that needs permission can also grant it.
   * Styled as a statement rather than an alert: it is a question about what the user wants, not a
   * warning that something went wrong.
   */
  .ai-consent {
    padding: 0.85rem 1rem;
    border-bottom: 1px solid var(--surface-3, #2a3a4d);
    background: var(--surface-2, #131c26);
  }
  .ai-consent-q { font-size: 0.85rem; margin: 0 0 0.35rem; color: var(--ink-2); line-height: 1.45; }
  .ai-consent-where { font-size: 0.72rem; color: var(--muted); margin: 0 0 0.7rem; }
  .ai-consent-actions { display: flex; gap: 0.5rem; }
  .ai-consent-actions button {
    min-height: 44px;
    padding: 0 1rem;
    border-radius: var(--rad, 8px);
    border: 1px solid var(--surface-3, #2a3a4d);
    background: var(--surface-3, #1b2734);
    color: var(--ink-2);
    cursor: pointer;
    font-size: 0.85rem;
  }
  .ai-consent-actions button.primary { background: var(--accent); border-color: var(--accent); color: #05231f; font-weight: 600; }

  /* Help block on the learn tab — quiet, at the end, found by someone looking for it. */
  .help-block {
    flex: 0 0 auto;
    padding: 0.9rem 1.1rem;
    border-bottom: 1px solid var(--surface-3, #2a3a4d);
  }
  .help-heading {
    font-size: 0.68rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
    margin: 0 0 0.45rem;
  }
  .help-alpha { font-size: 0.82rem; margin: 0 0 0.6rem; color: var(--ink-2); line-height: 1.45; }
  .help-links { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; }
  .help-links a,
  .help-link-btn {
    font-size: 0.82rem;
    color: var(--accent);
    text-decoration: none;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    /* 44px tap target, same rule as the landing's standalone links. */
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
  .help-links a:hover, .help-link-btn:hover { text-decoration: underline; }
  .help-note { font-size: 0.72rem; color: var(--muted); margin: 0.3rem 0 0; line-height: 1.5; }

  /*
   * THE WHOLE TAB SCROLLS, NOT A WINDOW INSIDE IT (Matt, 2026-09-18: the guide "should go below
   * the new content and not be in a small scroll, full height").
   *
   * .step-body used to own `overflow-y: auto` inside a 65vh cap, so the guide read through a short
   * porthole with the panel's own scrollbar beside it — two scrollbars, and the shorter one hid
   * most of the text. One scrolling container, full height, and the help block above it stays
   * where somebody looking for help will meet it first.
   */
  .tutorial {
    display: flex;
    flex-direction: column;
    min-height: 380px;
    max-height: none;
    overflow-y: auto;
  }

  /* ── Starter templates (shown when KB is empty) ── */
  .starter-section {
    padding: 0.75rem 1rem 0;
  }
  .starter-heading {
    font-size: 0.65rem;
    color: var(--accent);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    margin: 0 0 0.5rem;
  }
  .starter-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-bottom: 0.25rem;
  }
  .starter-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    padding: 0.45rem 0.6rem;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm, 6px);
    cursor: pointer;
    font-family: inherit;
    transition: border-color 0.12s, background 0.12s;
    min-width: 58px;
  }
  .starter-card:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .starter-card:disabled { opacity: 0.5; cursor: default; }
  .starter-card.starter-blank { border-style: dashed; opacity: 0.7; }
  .starter-card.starter-blank:hover:not(:disabled) { opacity: 1; border-style: solid; }
  .starter-icon { font-size: 1.2rem; line-height: 1; }
  .starter-label {
    font-family: var(--font-mono);
    font-size: 0.58rem;
    color: var(--muted);
    text-align: center;
    letter-spacing: 0.03em;
  }
  .starter-loading {
    font-size: 0.6rem;
    color: var(--accent);
  }
  .starter-divider {
    height: 1px;
    background: var(--line);
    margin: 0.75rem 0 0;
  }
  .intro-or {
    font-size: 0.65rem;
    color: var(--muted);
    text-align: center;
    margin: 0.6rem 0 0.2rem;
  }
  .step-body {
    flex: 1 0 auto;
    padding: 1rem 1.1rem 0.5rem;
  }
  .step-title {
    font-size: 0.95rem;
    color: var(--accent);
    margin: 0 0 0.6rem;
    font-family: var(--font-display);
  }
  .step-content {
    font-size: 0.82rem;
    line-height: 1.55;
    color: var(--ink-2);
  }
  :global(.step-content code) {
    font-family: var(--font-mono);
    font-size: 0.74rem;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 4px;
    padding: 0.15rem 0.35rem;
    color: var(--data);
    display: block;
    margin: 0.4rem 0;
    white-space: pre-wrap;
  }
  :global(.step-content strong) { color: var(--ink); }
  :global(.step-content .check) { color: var(--ok); }

  .step-nav {
    padding: 0.75rem 1rem;
    border-top: 1px solid var(--line);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .step-dots { display: flex; gap: 0.3rem; }
  .dot {
    width: 6px; height: 6px;
    border-radius: 50%;
    border: none;
    background: var(--line);
    cursor: pointer;
    padding: 0;
    transition: background 0.15s;
  }
  .dot.active { background: var(--accent); }
  .step-buttons { display: flex; gap: 0.4rem; }
  .step-buttons button { font-size: 0.78rem; padding: 0.35rem 0.8rem; }

  /* ── Chat ── */
  .chat {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
    overflow: hidden;
  }
  .msg-list {
    flex: 1;
    overflow-y: auto;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-height: 0;
  }
  .intro {
    color: var(--muted);
    font-size: 0.8rem;
    padding: 0.5rem;
  }
  .intro p { margin: 0 0 0.4rem; }
  .intro ul { margin: 0; padding-left: 1.2rem; }
  .intro li { margin: 0.15rem 0; }

  .msg {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .msg.user { align-items: flex-end; }
  .msg.assistant { align-items: flex-start; }
  .msg-icon { height: 0.9rem; width: auto; flex-shrink: 0; }

  .msg-body {
    max-width: 88%;
    font-size: 0.8rem;
    line-height: 1.45;
    padding: 0.5rem 0.75rem;
    border-radius: var(--rad-sm);
    border-radius: 12px;
  }
  .msg.user .msg-body {
    background: var(--accent-soft);
    border: 1px solid var(--accent);
    color: var(--ink);
    border-radius: 12px 12px 2px 12px;
  }
  .msg.assistant .msg-body {
    background: var(--surface-2);
    border: 1px solid var(--line);
    color: var(--ink-2);
    border-radius: 2px 12px 12px 12px;
  }
  :global(.step-content pre),
  :global(.msg-body pre) {
    background: var(--surface-3, var(--surface-2));
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    padding: 0.6rem 0.75rem;
    margin: 0.5rem 0;
    overflow-x: auto;
    white-space: pre;
  }
  :global(.step-content pre code),
  :global(.msg-body pre code) {
    background: none;
    border: none;
    padding: 0;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    color: var(--data);
    display: block;
    white-space: pre;
  }
  :global(.msg-body code) {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    background: var(--surface-3);
    border-radius: 3px;
    padding: 0.1rem 0.3rem;
    color: var(--data);
  }
  :global(.msg-body strong) { color: var(--ink); }

  /* Typing indicator */
  .thinking {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: 1.2rem;
  }
  .thinking-label {
    color: var(--muted);
    font-size: 0.66rem;
    white-space: nowrap;
  }
  .thinking-dots {
    display: inline-flex;
    gap: 4px;
    align-items: center;
  }
  .thinking-dots span {
    width: 6px; height: 6px;
    border-radius: 50%;
    background: var(--accent);
    animation: bounce 1.1s infinite;
  }
  .thinking-dots span:nth-child(2) { animation-delay: 0.18s; }
  .thinking-dots span:nth-child(3) { animation-delay: 0.36s; }
  @keyframes bounce {
    0%, 80%, 100% { transform: translateY(0); opacity: 0.4; }
    40% { transform: translateY(-5px); opacity: 1; }
  }

  /* Action cards */
  .actions { display: flex; flex-direction: column; gap: 0.35rem; width: 100%; }
  .action-card {
    background: var(--surface);
    border: 1px solid var(--accent);
    border-radius: var(--rad-sm);
    padding: 0.5rem 0.65rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .action-badge {
    font-family: var(--font-mono);
    font-size: 0.62rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--accent);
  }
  .badge-danger { color: var(--danger); }
  .badge-merge { color: var(--data); }
  .badge-nav { color: var(--accent); }
  .badge-query { color: var(--ok, #4caf50); }
  .badge-scrape { color: #63b3ed; }

  .action-danger {
    border-color: color-mix(in srgb, var(--danger) 40%, var(--line));
    background: color-mix(in srgb, var(--danger) 6%, var(--surface));
  }
  .action-merge {
    border-color: color-mix(in srgb, var(--data) 40%, var(--line));
    background: color-mix(in srgb, var(--data) 6%, var(--surface));
  }

  .action-desc { font-size: 0.78rem; color: var(--ink-2); }
  .merge-desc { display: flex; align-items: center; gap: 0.3rem; flex-wrap: wrap; }
  .drop-entity { color: var(--danger); font-weight: 600; }
  .keep-entity { color: var(--data); font-weight: 600; }
  .merge-arrow { color: var(--muted); }
  .action-hint { font-size: 0.66rem; color: var(--muted); font-style: italic; }
  .action-btns { display: flex; gap: 0.35rem; margin-top: 0.1rem; }
  button.sm { padding: 0.25rem 0.6rem; font-size: 0.72rem; }

  /* Input area */
  .error {
    font-size: 0.74rem;
    color: var(--danger);
    padding: 0 0.75rem;
    margin: 0;
  }
  .error-link {
    display: inline-block;
    margin-left: 0.25rem;
    color: var(--accent);
    text-decoration: underline;
    cursor: pointer;
  }
  .wasm-status {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.5rem 0.75rem;
    border-top: 1px solid var(--line);
    background: rgba(26, 155, 142, 0.06);
  }
  .wasm-status.wasm-error { background: rgba(239, 68, 68, 0.06); }
  .wasm-label {
    font-size: 0.7rem;
    font-family: var(--font-mono);
    color: var(--muted);
  }
  .wasm-error .wasm-label { color: var(--danger); }
  .wasm-bar-track {
    height: 3px;
    background: var(--surface-3);
    border-radius: 999px;
    overflow: hidden;
  }
  .wasm-bar-fill {
    height: 100%;
    background: var(--accent);
    border-radius: 999px;
    transition: width 0.4s ease-out;
  }
  .wasm-bar-pulse {
    width: 40%;
    animation: wasm-pulse 1.4s ease-in-out infinite;
  }
  @keyframes wasm-pulse {
    0%   { transform: translateX(-100%); }
    100% { transform: translateX(350%); }
  }
  .wasm-pct {
    font-size: 0.65rem;
    font-family: var(--font-mono);
    color: var(--accent);
    text-align: right;
  }
  .input-row {
    padding: 0.6rem 0.75rem;
    border-top: 1px solid var(--line);
    display: flex;
    gap: 0.5rem;
    align-items: flex-end;
  }
  .input-row textarea {
    flex: 1;
    resize: none;
    font-size: 0.82rem;
    line-height: 1.4;
    padding: 0.45rem 0.6rem;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    color: var(--ink);
    font-family: var(--font-body);
    transition: border-color 0.15s;
  }
  .input-row textarea:focus { outline: none; border-color: var(--accent); }
  .send {
    padding: 0.45rem 0.75rem;
    font-size: 1rem;
    line-height: 1;
    border-radius: var(--rad-sm);
    align-self: flex-end;
  }

  .mic-btn {
    padding: 0.45rem 0.55rem;
    font-size: 0.85rem;
    line-height: 1;
    border-radius: var(--rad-sm);
    align-self: flex-end;
    background: var(--surface-2);
    border: 1px solid var(--line);
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }
  .mic-btn:hover { background: var(--surface-3); }
  .mic-btn.recording {
    background: color-mix(in srgb, var(--danger, #ef4444) 15%, var(--surface));
    border-color: var(--danger, #ef4444);
    color: var(--danger, #ef4444);
    animation: mic-pulse 1s infinite;
  }
  .mic-btn.transcribing {
    opacity: 0.6;
    cursor: wait;
  }
  @keyframes mic-pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.6; }
  }

  /* ── Explore tab ── */
  .explore-footer {
    border-top: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  .explore-footer .input-row {
    border-top: none;
  }
  .next-stop {
    margin: 0 0.75rem 0.6rem;
    background: var(--surface-2);
    border: 1px solid var(--accent);
    border-radius: var(--rad-sm);
    color: var(--accent);
    padding: 0.35rem 0.6rem;
    font-size: 0.7rem;
    font-family: var(--font-mono);
    letter-spacing: 0.05em;
    cursor: pointer;
    transition: background 0.12s;
  }
  .next-stop:not(:disabled):hover { background: var(--accent-soft); }
  .next-stop:disabled { opacity: 0.35; cursor: not-allowed; }
  .tour-review {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    margin: 0 0.75rem 0.6rem;
    border-radius: var(--rad-sm);
    background: var(--accent);
    color: var(--bg);
    font-family: var(--font-mono);
    font-size: 0.72rem;
    letter-spacing: 0.04em;
    text-decoration: none;
  }
  .tour-review:hover { filter: brightness(1.08); }

  /* ── Story tab ── */
  /* ── Explore story chips ── */
  .explore-stories {
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--line);
    flex-shrink: 0;
  }
  .explore-stories-label {
    font-size: 0.58rem;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    margin: 0 0 0.35rem;
  }
  .explore-story-chips {
    display: flex;
    gap: 0.3rem;
    flex-wrap: wrap;
  }
  .explore-story-chip {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.25rem 0.55rem;
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: 999px;
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s;
  }
  .explore-story-chip:hover {
    border-color: var(--data);
    background: var(--data-soft);
  }
  .chip-title {
    font-size: 0.72rem;
    color: var(--ink-2);
  }
  .chip-meta {
    font-size: 0.55rem;
    color: var(--muted);
  }

  .step-offers { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.6rem; }
  .step-offer {
    padding: 0.4rem 0.7rem; border-radius: var(--rad-sm); cursor: pointer; font-size: 0.8rem;
    background: var(--accent-soft); color: var(--accent); border: 1px solid var(--accent);
  }
  .step-offer:hover { background: color-mix(in srgb, var(--accent) 25%, transparent); }
  .step-offer.done { background: transparent; color: var(--muted); border-color: var(--line); cursor: default; }
  .step-msg .msg-body {
    border-left: 2px solid var(--data);
    padding-left: 0.5rem;
  }

  .story-footer {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.5rem 0 0;
    border-top: 1px solid var(--line);
  }
  .story-progress {
    height: 3px;
    background: var(--surface-3);
    border-radius: 2px;
    overflow: hidden;
  }
  .story-progress-bar {
    height: 100%;
    background: var(--data);
    border-radius: 2px;
    transition: width 0.3s ease;
  }
  .voice-confirm {
    background: var(--surface-2);
    border: 1px solid var(--accent-soft);
    border-radius: var(--rad);
    padding: 0.5rem 0.75rem;
    margin-bottom: 0.5rem;
    text-align: center;
  }
  .voice-confirm-text {
    font-size: 0.74rem;
    color: var(--muted);
    display: block;
    margin-bottom: 0.4rem;
  }
  .voice-confirm-btns {
    display: flex;
    gap: 0.4rem;
    justify-content: center;
  }
  .story-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .story-step-label {
    font-size: 0.62rem;
    color: var(--muted);
    letter-spacing: 0.05em;
  }
  .story-nav {
    display: flex;
    gap: 0.2rem;
  }
  .story-btn {
    padding: 0.25rem 0.5rem;
    font-size: 0.72rem;
    border-radius: var(--rad-sm);
    background: var(--surface-2);
    border: 1px solid var(--line);
    color: var(--muted);
    cursor: pointer;
    transition: all 0.12s;
  }
  .story-btn:not(:disabled):hover {
    color: var(--ink);
    border-color: var(--data);
  }
  .story-btn:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }
  .story-btn.active {
    background: var(--data-soft);
    border-color: var(--data);
    color: var(--data);
  }
  .story-timer {
    font-size: 0.6rem;
    color: var(--muted);
    min-width: 2.2rem;
    text-align: center;
  }
  .story-timer.speaking {
    color: var(--data);
  }
  .story-exit {
    margin-left: auto;
    font-size: 0.65rem;
    color: var(--muted);
    white-space: nowrap;
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 0.15rem 0.5rem;
  }
  .story-exit:hover { color: var(--fg, inherit); border-color: var(--muted); }
  .story-resume {
    padding: 0.35rem 0.75rem;
    background: var(--data-soft);
    border: 1px solid var(--data);
    border-radius: var(--rad-sm);
    color: var(--data);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    cursor: pointer;
    transition: background 0.12s;
  }
  .story-resume:hover {
    background: color-mix(in srgb, var(--data) 20%, var(--surface));
  }
  .story-audio {
    display: flex;
    gap: 0.15rem;
    align-items: center;
  }
  .story-btn.muted {
    opacity: 0.5;
  }
  .tts-broken-hint {
    font-size: 0.65rem;
    color: var(--accent);
    padding: 0.15rem 0.4rem;
    text-decoration: none;
    border: 1px solid var(--accent);
    border-radius: var(--rad-sm);
    opacity: 0.8;
    transition: opacity 0.15s;
  }
  .tts-broken-hint:hover { opacity: 1; }
  .tts-loading {
    font-size: 0.6rem;
    color: var(--data);
    padding: 0.1rem 0.35rem;
    opacity: 0.8;
    animation: tts-pulse 1.5s ease-in-out infinite;
  }
  @keyframes tts-pulse { 0%, 100% { opacity: 0.5; } 50% { opacity: 1; } }
  .story-vol-toggle {
    font-size: 0.65rem;
  }
  .story-volume-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.2rem 0.5rem;
  }
  .vol-label {
    font-size: 0.58rem;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .vol-slider {
    flex: 1;
    height: 3px;
    accent-color: var(--data);
    cursor: pointer;
  }
  .vol-val {
    font-size: 0.6rem;
    color: var(--muted);
    min-width: 1.6rem;
    text-align: right;
  }

  /* ── Mobile: prevent overlap with NavBar, enlarge touch targets ── */
  @media (max-width: 600px) {
    .panel-header { padding: 0.5rem 0.55rem; gap: 0.4rem; }
    /* Give the three tabs the whole middle and split it evenly, so the header reads as one tidy
       row (icon · learn | chat | explore · ✕) instead of cramped pills bunched to one side. */
    .turtle-icon { height: 1rem; flex: 0 0 auto; }
    :global(.tcp-tab-list) { flex: 1; gap: 0.3rem; min-width: 0; }
    :global(.tcp-tab) {
      flex: 1;
      text-align: center;
      padding: 0.4rem 0.2rem;
      font-size: 0.72rem;
      min-width: 44px;
      min-height: 44px;
    }
    .close {
      font-size: 1.1rem;
      min-width: 44px;
      min-height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
    }
    /* Story controls: wrap onto two lines so exit button stays visible */
    .story-controls {
      flex-wrap: wrap;
      gap: 0.35rem;
      padding: 0.3rem 0.1rem;
    }
    .story-exit {
      font-size: 0.85rem;
      min-width: 44px;
      min-height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: color-mix(in srgb, var(--danger) 12%, var(--surface-2));
      border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
      color: var(--danger);
    }
    .story-btn {
      min-width: 44px;
      min-height: 44px;
      padding: 0.3rem 0.55rem;
    }
    .input-row textarea,
    .send,
    .mic-btn,
    .next-stop,
    .story-resume,
    .explore-story-chip,
    .starter-card,
    .step-buttons button {
      min-height: 44px;
    }
    .send,
    .mic-btn,
    .story-resume,
    .step-buttons button {
      min-width: 44px;
    }
  }
</style>
