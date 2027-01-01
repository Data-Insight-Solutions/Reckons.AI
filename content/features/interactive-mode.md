---
title: "Interactive mode: place the facts, then move among them and act"
slug: "interactive-mode"
order: 1036
section: "Features"
parent: "graph3-d"
template: doc
status: published
nav: sidebar
excerpt: "A space's free layout can become a place you move in."
generated: "docs-kb"
---

# Interactive mode: place the facts, then move among them and act

> **Functional** — built and working, with rough edges still being smoothed.

A space's free layout can become a place you move in. Drag a marker to where it belongs and the position is kept on its entity: it survives a reload, a saved copy keeps it, and no other layout moves it. Beside the layout control there is one switch, interactive. Flipped on, the connections between entities are hidden and only the entities that have a preview — an image, a GIF, a video or a 3D model — or that declare an action are drawn; each shows its thumbnail, labeled, ready to click. Toggling changes what is shown and never where anything is; the rest stay in the arrangement underneath. A space with nothing to preview says 'nothing here has a preview yet' rather than drawing an empty view. Two actions exist so far, both read-only: open shows the preview large, or opens the entity's panel when it has none, and leap takes you where the entity links — another space, a page or a website — falling back to open when there is nowhere to go. Each thumbnail says what a click will do. An entity declares its action with one fact; an unknown value is ignored, so a typo opens rather than doing something unexpected, and when an entity carries the action twice the later one wins. Whatever a click does, a result that would change a fact goes through the review path as a proposal, never a silent write — though no writing action exists yet.

<p class="derived">This is built and working.</p>

PHYSICS. With interactive on, a second switch, physics, turns the previews into solid cards. They fall and pile up; pick one up and throw it, press Shake to stir them all, or Start again to drop them afresh. Touch a card and the bar at the bottom says how it moves: falls, bounces, floats, swings or stays put. Your choice is kept as a fact about that thing. A click still opens it. Turn physics off and everything is back where it was.

## Why it is this way

**Honest Note**

WORKS IN 2D ONLY, AS OF 2026-12-18. The 3D view has no interactive mode and does not place markers; the walkable 3D world was planned for this family and moved to a later 0.3.x (decision, 2026-12-01). Positions are pinned by dragging in the 2D force layout; an automatic layout never writes one, and every other layout ignores placements. Only entities are kept in a position — a dragged literal stays put for the session only. The marker still draws beneath its thumbnail, because the marker is the handle a person drags to place it; replacing the marker with the picture needs dragging on the picture first, and thumbnails can overlap until a person drags them apart. Actions are declared per entity, not per type: an entity type that declares an action for all its members is not built. No action that writes exists yet; when one is added it must record a proposal through review. The switch appears only in the free layout of the 2D view. Tested with 6 unit tests and browser cases on desktop Chrome (interactive mode, free layout, interactions); nothing has been checked on a phone or a headset yet. One question was answered for now and marked to revisit: when an entity has several previews, the one shown is the one the app already ranks first (GIF over photo over icon).
