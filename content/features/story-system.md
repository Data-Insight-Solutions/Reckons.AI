---
title: "Story System"
slug: "story-system"
order: 1075
section: "Features"
parent: "shelly"
template: doc
status: published
nav: sidebar
excerpt: "Guided walkthroughs defined as triples using the story: vocabulary."
generated: "docs-kb"
---

# Story System

> **Production** — built, tested, and in use.

Guided walkthroughs defined as triples using the story: vocabulary. Steps can highlight entities, trigger prompts, and pose questions. Playback with countdown timer and TTS. Shareable via .ttl files. The Generated assets example also offers an interactive Create an asset with Shelly story: describe an image, wait for local generation, then choose video, Gaussian splat or another image. The story waits for your choices and checked results instead of auto-advancing. Previously imported Generated assets examples get the same story entry.

<p class="derived">This is built, working, and in daily use here. It has 12 parts below, 7 of which are not built yet.</p>

- Local generation is optional. Start npm run gen:serve -- --workspace=/path/to/private-workspace on the machine with the tools installed by scripts/content/gen-setup.sh, then connect that same folder in the story (desktop Chrome or Edge). The runner advertises installed image, video and splat tools; missing tools are shown as unavailable. A browser without workspace folder access cannot dispatch these jobs. No model downloads or jobs start merely from opening a story.
- Requests and receipts live in .reckons-generation inside the private workspace. Each job has a stable ID; reopening the story resumes it. Generation writes new assets, never overwrites an example, and adds checked outputs as pending facts with prompt, model, seed, license, time and source-image links. The browser verifies file hashes before attachment. Cancelling prevents attachment; failed images cannot feed derivations. Done for now exits the story, and an active job continues when the panel closes. General free-form chat dispatch and arbitrary derivation tools are not implemented.

## In this section

**[A showcase whose story plays from a link](../features/showcase-example)**

An example can be unlisted: it has no card and no tab in the app, so it appears only to someone who has its link.

**[Agent setup and installation permissions](../features/agent-setup)**

An external coding or automation agent can help install generation tools, plugins, or an optional integration when you give it the appropriate terminal or SSH access.

**[Demo videos made from the same steps the tests play](../features/demo-videos)** — **scaffolded**

A demo video here is not a second script.

**[Generation tools and setup](../features/generation-setup)**

The Generated assets story works in two layers.

**[Guided walks: a story you step through](../features/guided-walks)**

A story is a short guided tour stored inside a collection.

**[Make a picture book](../features/picture-books)** — **scaffolded**

You can make an eight-page picture book in a few minutes, without an account and without AI.

**[Make your own game by answering questions](../features/game-maker)** — **in-progress**

Open `/interact` and press **Start**.

**[Physical scene simulator (early, command line only)](../features/physical-scene-simulator)** — **in-progress**

A collection of facts can describe a small physical scene, and a command checks whether a goal comes true in it.

**[Play a game you downloaded](../features/play-a-downloaded-game)** — **scaffolded**

A game from Reckons.AI is one file that ends in **.html**.

**[Reckons.AI and itch.io, for people who make games](../features/games-and-itch-io)** — **scaffolded**

**Make the game here.

**[Spell Canvas: play and edit the same spaces](../features/spell-canvas)**

Spell Canvas is an early example of an application built from editable spaces.

**[Three.js examples on nodes](../features/threejs-examples)** — **in-progress**

Attach an interactive example from [the Three.js gallery](https://threejs.org/examples/) to a node.
