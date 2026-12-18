---
title: "Mobile Voice Capture (Design)"
slug: "mobile-voice-capture"
order: 1025
section: "Architecture"
parent: "mobile-access"
template: doc
status: published
nav: sidebar
excerpt: "Planned: async voice memo capture on iOS/Android via n8n webhook."
generated: "docs-kb"
---

# Mobile Voice Capture (Design)

Planned: async voice memo capture on iOS/Android via n8n webhook. Record memo → n8n receives audio → Whisper transcription → extract triples → write to pending.jsonl → appears in review queue on next app load. No mobile app required — uses native voice recorder + Shortcuts/Tasker to POST to webhook.

## Why it is this way

**Decided**

- Decided by Matt, 2026-12-01: capture goes to one generic webhook that any client can send to and retry against. An iOS Shortcut is one optional client among others, not the design.
- Decided by Matt, 2026-12-01: the notes waiting on the automation server need storage that lasts, with a sync that delivers them into Reckons.AI. Two candidates are open: Google Drive, or a self-hosted Nextcloud. This is a direction, not yet a design.

## Detail

**Proposed**

Proposed, not decided (Opus, 2026-12-01): a phone shortcut keeps no queue of its own, so a note made with no signal has to be retried by the client, and a retried send means the webhook should recognize a repeat instead of saving the note twice.

**Status**

planned
