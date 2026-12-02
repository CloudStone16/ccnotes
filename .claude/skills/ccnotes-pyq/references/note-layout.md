# Layout of the two PYQ notes

Both are single-page notebooks (`singlePage: true`, see NOTES_SPEC section 12): one section HTML each,
built from the placeholder `tools/new-exam-note.mjs create` writes. Keep the `<html data-ccnotes-section>`
root, the `/note-kit/note-kit.css` + `/note-kit/note-kit.js` includes and the `.note-head` header.
Allowed blocks: `<h2>/<h3>`, tables, `<div data-callout="key|warn|example|note">`, `<div data-reveal="Title">`,
`<div data-tabs><section data-tab="Label">`, math `\( \)` / `$$ $$`, inline `style` for frequency bars.
No other scripts, no external URLs. Cite papers as `Dec 2025 UE23 Q1.a`.

Frequency bar (inline, no script):
```html
<td><span style="display:inline-block;height:8px;border-radius:4px;background:#6cc4c0;width:77%"></span> 10/13</td>
```

## A. Analysis note (`esa-analysis`, label `ESA`)
1. **TL;DR** (`data-callout="key"`): the must-do topics per unit in one list, plus the 2-3 strongest exploits.
2. **What was analysed**: papers table (session, code, course name, set, units, #questions) and the method
   (unit rule, which codes count as current syllabus, recency weighting, how topics were normalised).
3. **Paper format**: marks per unit, sub-parts, numerical vs theory share, how the format changed across codes.
4. **Unit by unit** (one `<h2>` per unit, ordered by unit): ranking table (topic, asked all/current, frequency bar,
   typical marks and kind, last seen, verdict), then "What they ask" (recurring templates with citations), then
   the unit prediction with confidence %. Mention topics that moved between units.
5. **Setter patterns you can exploit**: numbered findings, each with evidence and "how to use it".
6. **Prediction blueprint** for the coming paper: slot | likely topic | kind | marks | confidence.
7. **Study priority**: tiered list (Tier 1 must-do, Tier 2 likely, Tier 3 if time), with the question shapes to drill.
8. **Caveats**: unreadable figures, interpreted values, small sample sizes, new topics with no history.

## B. Sample paper note (`esa-sample-paper`, label `MOCK`)
1. Paper header block (course, total marks, duration if known, instructions copied in the house style,
   e.g. "Use three decimal places").
2. One `<h2>` per unit; each sub-question as the student would see it, marks in brackets, datasets as tables.
3. Directly under each sub-question: `<div data-reveal="Solution & marking scheme">` with the worked solution
   (math in KaTeX, intermediate values to the paper's precision) and the marking scheme as a list.
4. After the paper: "Why these questions" table mapping every sub-question to the pattern/prediction it tests.
5. Optional "Backup questions" (dark horses) with solutions in reveals.
