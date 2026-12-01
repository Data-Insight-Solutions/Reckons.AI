---
title: "Spell Canvas: play and edit the same spaces"
slug: "spell-canvas"
order: 1059
section: "Features"
parent: "story-system"
template: doc
status: published
nav: sidebar
excerpt: "Spell Canvas is an early example of an application built from editable spaces."
generated: "docs-kb"
---

# Spell Canvas: play and edit the same spaces

> **Scaffolded** — the structure exists, but it is incomplete. Expect gaps.

Spell Canvas is an early example of an application built from editable spaces. Open `/interact` to visit the Moon Study, Ember Workshop or Glass Grove. The spellbook is a fourth space holding spells, lessons, achievement records, treasure powers and shared settings. The game is still a draft; physical iPhone, iPad and headset acceptance is outstanding.

Choose **Spells**, then **Edit space** to open the space graph. Select a room or object and expand **Game attributes** in its node panel to change dimensions, colours, lighting, gravity or placement. Click the entity name to rename it; use its 3D model control to change appearance. **Edit in another tab** keeps the game open while editing. Game scenes, objects, spells, lessons, rewards, achievements and controls have portable entity types with editable fields. Accepted edits to supported attributes update the running game without a page reload. Room changes start a fresh practice attempt, preserving earned achievements. Pending or rejected proposals are not played. An invalid room definition shows an error and retains the last valid room until corrected.

**Settings** edits spellbook attributes such as balloon count, buoyancy, box timing, sound sensitivity and tap casting. A changed balloon count rebuilds the current attempt immediately. Spell and treasure definitions also come from the spellbook. Changing a supported attribute changes its corresponding behavior; adding an arbitrary predicate does not create new engine behavior. Object kinds and effect names must be ones the runtime supports, and model references use the bundled catalog or a self-contained GLB uploaded through the entity's 3D model control (up to 16 MB). Remote model URLs are not loaded in the game; unsupported uploads show a warning and use the built-in shape.

Custom mode lets you choose object types and counts plus a room's treasure pool. These are ordinary saved statements. Imported starter updates preserve personal edits, rejected facts and removed attributes. Physics during play stays transient; moving something with a spell does not silently rewrite its authored position.

The optional microphone responds to local sound energy, not recognized incantations. Moon Study includes WebXR entry and controller/gaze controls; synthetic browser checks do not certify headset tracking or comfort. Cold offline startup remains an app-wide gap. This example does not complete the general interactive mode planned for all free-layout spaces.

<p class="derived">This exists in outline, with gaps.</p>

Level editing happens in the space graph. Choose Edit space in the game, open the graph in the same tab or another tab, select an entity and expand Game attributes. Game scene, Game object, Game spell, Game lesson, Game reward, Game achievement and the settings types are portable EntityType definitions with schema-predicate fields. Position is x y z; object-scale and rotation-y control size and orientation. The regular entity model upload changes the game representation too. These types describe the current Spell Canvas adapter, not a general game-engine schema.
