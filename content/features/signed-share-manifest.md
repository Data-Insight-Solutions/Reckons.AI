---
title: "A signed package proves what it is before you open it"
slug: "signed-share-manifest"
order: 1005
section: "Features"
parent: "published-docs"
template: doc
status: published
nav: sidebar
excerpt: "When you save a space as a signed package (.zip), the package carries its own proof."
generated: "docs-kb"
---

# A signed package proves what it is before you open it

> **Functional** — built and working, with rough edges still being smoothed.

When you save a space as a signed package (.zip), the package carries its own proof. Inside sits a manifest (manifest.ttl) stating the publisher's public key, the time, and a content hash (SHA-256) and byte size for every other file, signed in your browser (Ed25519 through WebCrypto — no server sees the key). Opening the .zip through the import path that adds a graph checks it before anything is imported and tells you which of four states it is in: signed and intact; signed but altered, naming each file changed, missing or added; signed but not checkable in this browser (no Ed25519); or unsigned. It names the key ('key ab12 cd34 …'), never a person, and marks this device's own key or an earlier one. The result is evidence, not a gate: every state still imports, and the result is kept on the import's record. A key is made on first use, one for every space on the device, and kept in the app-wide database; Settings → signing key carries a passphrase-protected backup (PBKDF2-SHA-256, 600,000 iterations, then AES-GCM with the public key bound in), restore from it, and move to a new key, where the old key signs a handover and later packages carry the chain. Keys are generated on the device, exportable for backup, and never sent anywhere. An unsigned package still imports: the manifest adds evidence, it does not gate private sharing.

<p class="derived">This is built and working.</p>

## Why it is this way

**Honest Note**

ONE SPACE PER PACKAGE, AS OF 2026-12-18. A publication of several spaces released together, and its profile field, are not built; the single-file 'full copy for another device' .ttl and the published website are not signed. The signature result is shown before import and stored on the import's record, but not yet shown in Review. The private key is stored unencrypted in this browser profile: anyone using the profile can sign as it. A signature proves a key, not a person; binding a key to an identity is later work. A lost key cannot sign an update to an old listing — the backup file is the recovery, and it needs its passphrase. Tested with 31 unit tests and 2 browser cases on desktop Chrome as of 2026-12-02; the visual check of the settings page, the space list and the ingest page showed no page errors.
