---
title: "Compare two documents side by side as a Venn diagram"
slug: "compare-two-documents"
order: 1011
section: "Features"
parent: "compare"
template: doc
status: published
nav: sidebar
excerpt: "Put two documents next to each other and see what they have in common and where they differ."
generated: "docs-kb"
---

# Compare two documents side by side as a Venn diagram

> **Functional** — built and working, with rough edges still being smoothed.

Put two documents next to each other and see what they have in common and where they differ. FEEDING IT: on the Ingest page, the compare-two tab (an entry on a page you already use, not a new tab in the main navigation) takes a name for the comparison and, for each side, a web address or a file (a PDF or plain text). Each side is read in turn by the same ingest you already use: the original is kept, the claims are pulled out, and they are checked against the facts already held. The pair is recorded as one named comparison, and every claim keeps the document it came from. While it runs, each side shows its stage and the seconds elapsed. If one side fails or is refused, it is shown as failed with the reason, and the comparison still opens with the side that arrived. When it finishes, you get a direct link of the form /?layout=compare&a=&lt;first&gt;&b=&lt;second&gt;. SEEING IT: that link draws the comparison on the main canvas as a Venn diagram, not on a separate screen. Claims only the first document makes sit in one lobe, in blue; claims only the second makes sit in the other, in red; claims both make sit in the overlap, in purple. Two claims count as shared when they mean nearly the same thing, even in different words, not only when the text is identical. The three colors are defaults you can change and revert. The panel shows a legend and a count for each color. The layout only reads the facts; turning it off leaves them exactly as it was. If fewer than two documents exist yet, the panel says what it needs.

<p class="derived">This is built and working.</p>

## Why it is this way

**Honest Note**

MEASURED ON ONE MACHINE, 2026-12-08: the two-document read ran with the app's own Automatic model choice, which loaded mistral-small3.2:24b, and the numbers below are that one run on short synthetic documents. Page A 28.4 s (3 claims), page B 36.7 s (4), PDF A 9.8 s (4), PDF B 22.2 s (7) — every one inside the five-minute bound the plan proposes. The PDF text was read on the device by pdf.js, with no Mistral key: that is the local PDF path, and these runs were local end to end, the claims included. Said with the result: one run; short synthetic documents; the normalization step ran without embeddings, so a person who accepts the 33 MB download pays that time on the first run and it is not in these numbers; documents with CJK fonts may read poorly. The compare entry is also a plugin in Settings → plugins (filterable by kind and locality; five plugins there as of 2026-12-15), but a full run from that panel through to the canvas link on real documents has not been verified, and the chips show raw labels (local-service, this-device) that would read better as plain words. Whether a color choice applies everywhere or only here is not settled.
