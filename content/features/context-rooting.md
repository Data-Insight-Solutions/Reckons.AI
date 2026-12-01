---
title: "Context Rooting — give the output something to stand on"
slug: "context-rooting"
order: 1013
section: "Features"
parent: "add-menu"
template: doc
status: published
nav: sidebar
excerpt: "A model can know how a resume usually reads."
generated: "docs-kb"
---

# Context Rooting — give the output something to stand on

A model can know how a resume usually reads. It cannot know which work you did, what you want next or which claims you can support from the request ‘generate my resume’. Context Rooting connects a task to those specifics: your sources, experience, goals and constraints. **Add gives an output its roots.** Start with something you already have; you do not need to describe your whole life.

<video controls preload="metadata" playsinline poster="/video/demos/context-rooting.webp"><source src="/video/demos/context-rooting.mp4" type="video/mp4"><track kind="captions" srclang="en" label="English" src="/video/demos/context-rooting.vtt" default></video>

### Watch the idea in 72 seconds

This captioned explainer combines actual Add and Review screen captures with clearly labelled illustrative drafts. The person and documents are fictional. It shows document selection and a separate manual-statement path; it does not show automated extraction or a model benchmark.

[Read the transcript](/video/demos/context-rooting-transcript.txt) · [Download the video](/video/demos/context-rooting.mp4)

### Start with one useful root

Open **Add → source** and bring a relevant document, or **Add → note** and write the detail the model would otherwise have to ask you for. For a resume, start with your work history and the role you want. Review the extracted statements against the source. In Reckoning, choose the relevant situation and describe the target, such as a concise, factual introduction for that role.

Adding a source alone does not mean every answer will use every fact in it. Select the context for the task. Keep unrelated personal details out. A source can also be incomplete, wrong or out of date; confirming an extracted statement does not independently prove it true.

| Add choice | What it roots the task in | Example |
| --- | --- | --- |
| Source or link | Evidence you can return to | Work history, project report or the job description |
| Note | Your situation and intentions | The responsibility you want next; a detail absent from a formal document |
| Statement | One explicit, editable claim | Trained four new volunteers |
| Folder or repository | Related material already collected | A project portfolio or the code the change must fit |
| Calendar or reminder | Timing and commitments | An application deadline |
| Set or space | A useful boundary | Keep the few things for this application together |

### The difference is in the specifics

The example person below is fictional. These are **illustrative drafts**, not results of a model comparison.

**Request alone:** ‘Generate my resume.’ A responsible draft needs placeholders or follow-up questions: `[your role]`, `[your experience]`, `[an achievement you can support]`.

**Add the roots:** Riley Brooks coordinated a weekly rota for 12 volunteers and trained four new starters. The target role asks for volunteer scheduling and onboarding. Riley wants a concise, factual tone. The supplied material contains no budget responsibility or measured retention improvement.

**A supported draft can now say:** ‘Coordinated a weekly rota for 12 volunteers and trained four new starters.’ It can explain why that experience fits scheduling and onboarding. It should leave budget experience unanswered and avoid inventing a retention percentage. Each concrete claim has a source to inspect.

The work is reusable: correct the experience once, then choose it again for a cover letter or interview preparation. The benefit comes from relevant, checkable context, not from filling every field or adding more files.

### A tree is the picture

![Sources, experience, goals and constraints root the chosen situation and target, which branch into a supported draft and open questions.](/examples/context-rooting.svg)

Roots stand for connected evidence and circumstances. The trunk is the situation and goal you chose. Branches are possible approaches; the resulting draft is something you can inspect and revise. A visible gap is a missing root to investigate. A larger tree is not an accuracy score, and an accepted proposal is not proof that it helped someone.

[Casmo/tree.js](https://github.com/Casmo/tree.js) is the tree-generation visual reference for future forest-theme work. This explanation does not add an animated tree or switch the app's theme.

### Specificity helps development too

ThreeNative offers a useful scope example: a specific 3D-game purpose, asset formats, platform targets and playtesting conventions give development a concrete frame. Reckons.AI serves more kinds of work, so each task needs its own small frame. ‘Improve the game’ becomes ‘editing this entity's position changes this object in the open room, survives reload, and passes this check’. That is a testable target. It is not evidence that one project or model is universally better.

Model choice still matters. Choose a model that can do the task, then supply the relevant evidence and constraints it cannot recover from general training. This is Reckons.AI's product emphasis; it is not a measured ranking of every factor that affects AI quality.

### Try it

Use the [fictional work-history example](/examples/context-rooting-resume.txt) or the [short task brief](/examples/context-rooting-brief.txt). Add one useful source, check one claim against it, then describe the output you need. Ask what is still missing before accepting the draft.

