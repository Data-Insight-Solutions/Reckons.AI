SOURCE-TYPES CORPUS — how well does a model read each KIND of source?

notes-corpus/ holds dictated notes and one briefing. This holds ten other kinds of thing people
add, each with the damage that kind really carries: page furniture on a web page, a slip of the
tongue in a transcript, a quoted older date in an email, hyphenated line breaks in a PDF, columns
in a table, misread characters on a photographed receipt.

Everything here is SYNTHETIC. The people, places and firms are invented.

expectations.json is the ground truth, written by hand from the text BEFORE any model was run.
Each expected fact lists the accepted forms of its subject, predicate and object. `forbidden`
names things a correct reading never states: a price somebody misspoke, a date that was
replaced, a cookie banner. Do not edit an expectation to match what a model produced. If a
model's wording is a fair reading, add the wording and say so in the commit.

Run: npx tsx tests/bench/run-source-types-bench.ts --models=gemma3:4b --repeat=3
