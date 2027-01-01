// Examples offered on /about (and, by id, on the landing page). An entry with unlisted: true opens by
// link (/about?example=<id>) but is not rendered in the list (F292.3: the ring, which a website links
// to). Unlisted is not private.
export interface ExampleKb {
  id: string; icon: string; title: string; label?: string; body: string; file: string; space?: string;
  unlisted?: boolean; entities: number; triples: number;
  /** Open this route instead of importing `file`. For an example that creates and maintains its own
   *  databases (F314.2: the game), an imported copy would be one the game never reads. */
  href?: string;
}

/** The four bundled Turtle files the game loads (see its loader under src/lib/game/spells). */
export const SPELL_CANVAS_FILES = ['/starter-spellbook.ttl', '/starter-spell-room.ttl', '/starter-spell-workshop.ttl', '/starter-spell-grove.ttl'] as const;

export const EXAMPLE_KBS: ExampleKb[] = [
  { id: 'data-insight-solutions', icon: '◆', title: 'Data Insight Solutions', label: 'Built with Reckons.AI', body: 'A real website published by Data Insight Solutions LLC: the person and company behind it, its services, credentials and posts as connected nodes, a scanned ring, and a link to the live site.', file: '/starter-data-insight-solutions.ttl', space: 'Data Insight Solutions', entities: 73, triples: 572 },
  // F314.2: /spells creates the game's four linked databases and keeps them in step itself, so this
  // opens the game rather than importing a copy. Counts cover all four files (SPELL_CANVAS_FILES).
  { id: 'spell-canvas', icon: '✶', title: 'Spell Canvas', label: 'Interactive', body: 'A small spell game whose rooms, objects, spells and lessons are four linked spaces. Play it, then choose Edit space to change a room and watch the game follow.', file: SPELL_CANVAS_FILES[0], href: '/spells', entities: 167, triples: 1964 },
  { id: 'triple-check', icon: '✓', title: 'Triple Check walkthrough', body: 'Four documents disagree about a fictional home battery, and an owners\' forum space comes with them. A guided story shows how Triple Check brings what it finds into Review.', file: '/starter-triple-check.ttl', space: 'Triple Check walkthrough', entities: 3, triples: 14 },
  { id: 'make-a-meme', icon: '☻', title: 'Make a meme', label: 'Guided', body: 'An invented office, a coffee machine with a 60-page manual, and a short story that shows how to make a meme and keep what you meant by it.', file: '/starter-make-a-meme.ttl', space: 'Make a meme', entities: 9, triples: 44 },
  {
    id: 'quickstart',
    icon: '🚀',
    title: 'Quick-Start Example',
    body: 'People, projects, research notes, decisions, and metrics — see how real-world data maps to facts.',
    file: '/starter-quickstart.ttl',
    space: 'Quick-Start Example',
    entities: 15,
    triples: 90
  },
  {
    // F58.9.4: opens as its OWN space, so trying it never mixes into the one you are working in.
    id: 'generated-assets',
    icon: '✦',
    title: 'Generated assets',
    body: 'Pictures, clips and Gaussian splats made by local models on one machine, each linked to the prompt it came from. Opens as its own space.',
    file: '/starter-generated-assets.ttl',
    space: 'Generated assets',
    entities: 9,
    triples: 81
  },
  {
    // F58.9.10: a guided space. The room in it is SYNTHETIC; the steps say how to use a real scan.
    id: 'your-room',
    icon: '⌂',
    title: 'Your room',
    body: 'Scan a room, bring it in as the background, and place generated objects inside it. Four steps, with a made-up room so you can try them first. Opens as its own space.',
    file: '/starter-your-room.ttl',
    space: 'Your room',
    entities: 7,
    triples: 53
  },
  {
    // F34.5: a generated space of the release's visual tests, for manual review. Verdicts are set from the node panel.
    // Unlisted 2026-11-12 (Matt: review examples are not public); still opened by /about?example=review-0.2.6 for the F34.5 release review.
    id: 'review-0.2.6',
    unlisted: true,
    icon: '✓',
    title: 'Review 0.2.6',
    body: 'The main workflows of v0.2.6 as visual tests: each step with its screenshot and what the test checks, ready for you to mark pass, fail or a note. Opens as its own space.',
    file: '/review-0.2.6.ttl',
    space: 'Review 0.2.6',
    entities: 21,
    triples: 119
  },
  {
    // F34.5: a generated space of the release's visual tests, for manual review. Verdicts are set from the node panel.
    // Unlisted 2026-11-12 (Matt: review examples are not public); still opened by /about?example=review-0.2.7 for the F34.5 release review.
    id: 'review-0.2.7',
    unlisted: true,
    icon: '✓',
    title: 'Review 0.2.7',
    body: 'The main workflows of v0.2.7 as visual tests: each step with its screenshot and what the test checks, ready for you to mark pass, fail or a note. Opens as its own space.',
    file: '/review-0.2.7.ttl',
    space: 'Review 0.2.7',
    entities: 7,
    triples: 31
  },
  {
    // F34.5: the release's visual tests, for manual review.
    // Unlisted 2026-11-12 (Matt: review examples are not public); still opened by /about?example=review-0.2.8 for the F34.5 release review.
    id: 'review-0.2.8',
    unlisted: true,
    icon: '✓',
    title: 'Review 0.2.8',
    body: 'The main workflows of v0.2.8 as visual tests: each step with its screenshot and what the test checks, ready for you to mark pass, fail or a note.',
    file: '/review-0.2.8.ttl',
    space: 'Review 0.2.8',
    entities: 42,
    triples: 209
  },
  {
    // F34.5: the release's visual tests, for manual review.
    // Unlisted 2026-11-12 (Matt: review examples are not public); still opened by /about?example=review-0.2.9 for the F34.5 release review.
    id: 'review-0.2.9',
    unlisted: true,
    icon: '✓',
    title: 'Review 0.2.9',
    body: 'The main workflows of v0.2.9 as visual tests: each step with its screenshot and what the test checks, ready for you to mark pass, fail or a note.',
    file: '/review-0.2.9.ttl',
    space: 'Review 0.2.9',
    entities: 42,
    triples: 317
  },
  {
    // F34.5: the release's visual tests, for manual review.
    // Unlisted (Matt, 2026-11-12: review examples are not public); still opened by /about?example=review-0.3.0 for the F34.5 release review.
    id: 'review-0.3.0',
    unlisted: true,
    icon: '✓',
    title: 'Review 0.3.0',
    body: 'The main workflows of v0.3.0 as visual tests: each step with its screenshot and what the test checks, ready for you to mark pass, fail or a note.',
    file: '/review-0.3.0.ttl',
    space: 'Review 0.3.0',
    entities: 8,
    triples: 35
  },
  {
    // F34.5: the release's visual tests, for manual review.
    // Unlisted (Matt, 2026-11-12: review examples are not public); still opened by /about?example=review-0.3.1 for the F34.5 release review.
    id: 'review-0.3.1',
    unlisted: true,
    icon: '✓',
    title: 'Review 0.3.1',
    body: 'The main workflows of v0.3.1 as visual tests: each step with its screenshot and what the test checks, ready for you to mark pass, fail or a note.',
    file: '/review-0.3.1.ttl',
    space: 'Review 0.3.1',
    entities: 22,
    triples: 91
  },
  {
    // F300.5: UNLISTED, because the Getting started space is offered by the welcome page's own button, not as a card.
    // It is listed here so the README path's story, which lives INSIDE it, resolves through the same table as the other walks.
    id: 'getting-started',
    icon: '⛺',
    title: 'Getting started',
    body: 'Two friends plan a camping weekend: the sample the welcome page opens, with its sample sources and their review.',
    file: '/starter-everyday-reviewed.ttl',
    space: 'Getting started',
    unlisted: true,
    entities: 356,
    triples: 3249
  },
  {
    // F292.3: UNLISTED. Opened by /about?example=ring-scan (the Data Insight Solutions site links to it) and never shown in the list.
    // Unlisted is not private: the file is public. The ring is RECONSTRUCTED from photographs, not generated.
    id: 'ring-scan',
    icon: '◎',
    title: 'The ring',
    body: 'A ring filmed on a scan board and reconstructed into a 3D Gaussian splat, with the story of how.',
    file: '/starter-ring-scan.ttl',
    space: 'The ring',
    unlisted: true,
    entities: 41,
    triples: 257
  },
  {
    // F304.1: UNLISTED (Matt, 2026-11-19, recorded on kb:personal-showcase: an unlisted example is a public
    // example — unlisted is not private). Opens by /about?example=matthew-roe and never appears in the list.
    // Facts come only from the eight captions of its walk; the Claude Code figure in it is measured from git
    // by the F304.3 measurement script (scripts/showcase/), never typed.
    id: 'matthew-roe',
    icon: '☍',
    title: 'Matthew Roe',
    body: 'A personal showcase: a life in facts, walked in eight steps and ending in leaps. It opens by itself, apart from your own.',
    file: '/starter-matthew-roe.ttl',
    space: 'Matthew Roe',
    unlisted: true,
    entities: 23,
    triples: 155
  },
  {
    // F304.2: UNLISTED (same 2026-11-19 decision as the showcase). The personal example behind the
    // showcase's last step: archery, hand-made wooden bows and arrows, a dog, cats, chickens and
    // darkling beetles, and swimming — and nothing else. No pictures, and no picture of a child.
    id: 'matthew-roe-personal',
    icon: '☍',
    title: 'Matthew Roe — personal',
    body: 'The personal example the showcase leaps to: off-the-clock facts only. It opens by itself, apart from your own.',
    file: '/starter-matthew-roe-personal.ttl',
    space: 'Matthew Roe — personal',
    unlisted: true,
    entities: 5,
    triples: 29
  },
  {
    // F303.7: UNLISTED until Matt decides whether it is shown publicly; opens only by
    // /about?example=multi-device, like the review examples above. The five device profiles are
    // synthetic on purpose: no machine here is real, because the point is which NEEDS pin a step.
    id: 'multi-device',
    unlisted: true,
    icon: '⧉',
    title: 'Multi-device pipelines',
    body: 'Five synthetic kinds of machine and four worked pipelines: which machine runs each step and why every other machine is refused, in the matcher\'s own words. It opens by itself, apart from your own.',
    file: '/starter-multi-device-pipelines.ttl',
    space: 'Multi-device pipelines',
    entities: 64,
    triples: 311
  },
  {
    // UNLISTED, reachable by a public link (Matt, 2026-12-14; his request is quoted in HANDOFF.md
    // and the commit that added it). Unlisted is not private (F304): this file is a public example.
    // Its two sample documents are FICTIONAL — a Chamber of Commerce newsletter and an "Ava Citizen
    // Action League" proposal packet — and the five claims both hold identically are the purple
    // center of the compare layout: /?layout=compare&a=coc-newsletter&b=ava-proposals.
    id: 'community-calendar',
    unlisted: true,
    icon: '📅',
    title: 'Community calendar',
    body: 'The community-calendar topic: free fun events and volunteering opportunities, open suggestions with moderation, one coordinator gathering announcements from community channels — and the Venn overlap between Chamber of Commerce activity and citizen action. It opens by itself, apart from your own.',
    file: '/starter-community-calendar.ttl',
    space: 'Community calendar',
    entities: 18,
    triples: 94
  },
  {
    // Airframe design fork (a tethered-relay design comparison, 2026-12-11). UNLISTED: opened by
    // /about?example=airframe-designs, not rendered in the public examples list — a link, not a
    // product-shape addition. Honest status: the balloon and wing-VTOL have running sims + GIFs;
    // the aerostat is still speculative. Which airframe the relay uses is still an open decision.
    id: 'airframe-designs',
    unlisted: true,
    icon: '🎈',
    title: 'Airframe designs',
    body: 'An airframe design fork for an eye-in-the-sky relay: tethered balloon vs wing-VTOL vs aerostat, compared by physics. The balloon and wing-VTOL designs each carry their Blender physics GIF.',
    file: '/starter-airframe-designs.ttl',
    space: 'Airframe Designs',
    entities: 5,
    triples: 42
  },
  {
    // F336.1: UNLISTED, opened by /about?example=fox-adventure. What the fox game is today, read from its own
    // code by scripts/starter/build-fox-adventure.ts, and a Reckoning about it with the three games it should be like and what the checks found.
    id: 'fox-adventure',
    unlisted: true,
    icon: '🦊',
    title: 'Fox adventure',
    body: 'The fox game as facts: its places, clues and goals, and a Reckoning about making it more like three real games, with what was checked. Opens as its own space.',
    file: '/starter-fox-adventure.ttl',
    space: 'Fox adventure',
    entities: 9,
    triples: 58
  }
];

/** The entries shown in the examples list. */
export const listedExampleKbs = (kbs: readonly ExampleKb[] = EXAMPLE_KBS): ExampleKb[] => kbs.filter((k) => !k.unlisted);

/** Resolve an id from a /about?example=<id> link; unlisted entries resolve too. */
export const findExampleKb = (id: string | null, kbs: readonly ExampleKb[] = EXAMPLE_KBS): ExampleKb | undefined =>
  id ? kbs.find((k) => k.id === id) : undefined;
