---
title: "Make a picture book"
slug: "picture-books"
order: 1040
section: "Features"
parent: "story-system"
template: doc
status: published
nav: sidebar
excerpt: "You can make an eight-page picture book in a few minutes, without an account and without AI."
generated: "docs-kb"
---

# Make a picture book

> **Scaffolded** — the structure exists, but it is incomplete. Expect gaps.

You can make an eight-page picture book in a few minutes, without an account and without AI. If your computer has a good graphics card, it can also write a story and draw a new character from one sentence. Start with the first way: the second builds on the same pages.

## Make a book by answering three questions

1. Open [the book page](/book) and press **Start**.
2. Pick a story, give the badger a name, and say who made it. You can skip the last two.
3. Turn the pages. The book is finished already, and everything in it can be changed.

![A page of a book open for changes: a badger under an oak, the words of the page, and rows of small pictures to choose another place or another pose.](/assets/book-help/page.webp)

## Change it until it is yours

- **Change this page** lets you write other words, pick another place, or choose what the badger does. You can also use a drawing of your own, move a page, add one or take one out.
- **Tell Shelly what to change** does the same in your own words. Try "page 3 at the lake, running", "call him Otto" or "take out page 5". **Undo** takes a change back. These need no AI. Asking for something open, such as a whole new story, uses the AI you have chosen in Settings, if any.
- **Read it to me** reads aloud and lights up the sentence it is reading.

Changes are saved in your browser as you make them. Your books wait for you at the bottom of the book page.

## Give it to somebody

**Send it** offers two ways. A **link** holds the whole book inside it, so the book is not kept on a website, and anybody who has the link can open it. A **file** opens in any browser, also without the internet, and carries your own drawings too. Whoever gets it can keep a copy and change it. **Print** puts it on paper.

## A new character, from one sentence

For this, your own computer does the writing and the drawing. Nothing you type leaves it. The six drawings below are one sheet as it came out. The dragon stays the same, but the poses are not always right: the last one was asked to wave, and it cries as well.

![Six drawings of the same small green dragon with orange wings, a red scarf and blue boots: with a lantern, looking down, cheering, asleep, sitting and crying.](/assets/book-help/drawn.webp)

### What you need

- Windows 10 or 11 on a normal (x64) computer, a Mac with Apple silicon, or Linux
- A graphics card with about 8 GB of memory
- [Node.js](https://nodejs.org) 20 or newer. The normal installer is fine
- 8 GB free on the drive. The first start downloads about 7 GB
- Chrome, Edge or Firefox

### Setting it up on Windows

1. Install Node.js, then open **PowerShell** from the Start menu.
2. On [the book page](/book), find **A new character, from one sentence** and press **Copy**. Paste the two lines into PowerShell and press Enter. The first fetches one readable file, `runner.mjs`. The second starts it.
3. It lists what it found and what it wants to download, with the maker and license of each part. Type `y` to go on. If the download breaks off, run the second line again and it continues.
4. The book page opens again, connected. If the browser asks to reach your local network, say yes: that is how the page talks to the program on your computer.
5. Write one sentence, such as "a small dragon who is afraid of the dark", and press **Make the book**. You can read the story while the pictures are made.

Leave the PowerShell window open while you make books, and press Ctrl+C in it to stop. Next time, only the second line is needed. To see what would happen without downloading anything, add `--check` to it. To remove everything, delete `runner.mjs` and the folder `%LOCALAPPDATA%\Reckons\runner`.

On a Mac or Linux the steps are the same, in a terminal.

### If something goes wrong

- **It stops when a picture starts.** Update the graphics driver first. A card with little memory can be too small.
- **The page does not connect.** Copy the address the program prints into Chrome or Edge. It holds a private code, so do not send that address to anybody.
- **It says the port is taken.** The program is probably open in another window already.

## If you are trying this for us

We would most like to know:

1. Did you finish a book without help? Where did you stop and wonder what to do?
2. On Windows: which graphics card do you have, did a picture appear, and about how long did the whole book take?
3. Was the story good enough to read to a child? Did a page show the wrong pose?

Tell whoever sent you this page, or [open an issue on GitHub](https://github.com/Data-Insight-Solutions/Reckons.AI/issues), which everybody can read. If something failed, copy the last lines from the PowerShell window.

<p class="derived">This exists in outline, with gaps.</p>

## Why it is this way

**Honest Note**

AS OF 2026-12-30. On Windows and on a Mac, the programs that write and draw were started on test machines, and nobody has made a picture there yet. On Linux, with a 24 GB card held to 7 GB, one sentence became a finished book in 108 seconds, on one try. The writer is a small model: its stories hold together but are plain, and a grown-up should read them first. A page sometimes shows another pose than the one asked for. Books stay in the browser they were made in, so clearing its data removes them: save the file of one you want to keep. Reading aloud and sending have not been tried on a real phone.

## Related

**Relates To**

- [Make your own game by answering questions](../features/game-maker)
