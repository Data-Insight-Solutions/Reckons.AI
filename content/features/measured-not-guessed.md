---
title: "Measured, not guessed: numbers for people who build with us"
slug: "measured-not-guessed"
order: 1046
section: "Features"
parent: "local-jobs-mcp"
template: doc
status: published
nav: sidebar
excerpt: "This page is for developers."
generated: "docs-kb"
---

# Measured, not guessed: numbers for people who build with us

> **Scaffolded** — the structure exists, but it is incomplete. Expect gaps.

This page is for developers. None of it is a button in the app. Each tool answers a question with a count, so that nobody has to go by feeling.

**How complete is a collection?** `npm run offline:spaces` counts how many things are named, described, connected or waiting for an answer. It prints numbers and never the contents, so a private one can be measured too.

**How much AI work ran on this computer?** `npm run local:share` prints one table per day: how much text local models and the cloud model read and wrote, and the local part of the total. It counts tokens, the small pieces of text a model works with.

**Is a helper worth listening to?** Programs and local models send suggestions to Review. For each of them we count how many were accepted and how many could be decided at all. After ten decisions, one whose suggestions are accepted less than three times in ten is paused. One with 50 suggestions still waiting is held until somebody looks at them.

**Does a video show what it should?** One sampler takes still pictures from a video at chosen times, and rules look for blank pictures, unwanted margins and pictures that do not change. It needs ffmpeg.

**Will it run on a small web plan?** Before building on Payload, a system for managing websites, we ran it on an ordinary small web plan. It kept its pages through a restart and a new version, and answered again in about two seconds.

<p class="derived">This exists in outline, with gaps.</p>

## Why it is this way

**Honest Note**

AS OF 2026-12-31. Tokens are not effort: the size of a cloud model is not published, so nobody can honestly say which part of the computing was local. The Payload test was made on one plan on one day, and its restart was forced by us, not caused by the web company's own idle stop. Only a person can retire a helper for good.
