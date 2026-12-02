---
name: ccnotes-pyq
description: Analyse a subject's past-year exam papers (PYQs, e.g. PES ESA papers in one or many PDFs), rank the most-asked topics per unit, find setter patterns, and write two single-page ccnotes notes in that subject - an ESA analysis + prediction note and a predicted sample paper with worked solutions. Use when the user drops PYQ / previous-year / ESA / end-sem papers in inbox/<subject>/ and asks for topic frequency, patterns, predictions or a sample/mock paper. Subject-agnostic.
---

# ccnotes-pyq — past-paper analysis, prediction and sample paper

You are the conductor. Heavy reading and analysis run in **subagents on a cheaper model
(Sonnet)** unless the user says otherwise; you keep only file paths, short reports and the
aggregated stats in context. Read `NOTES_SPEC.md` sections 3.1 (math), 5, 7 and 12 first.

Inputs: one or more PDFs of past papers under `inbox/<subjectSlug>/<folder>/`, plus the
user's unit rule. Default rule (PES): **the leading digit of a question number is its unit**
(`1.a` -> Unit 1, `3.c` -> Unit 3); papers have 4 or 5 units depending on the year.

Work dir: a scratch folder (session scratchpad, else `content/<subjectSlug>/_pyq-work/`, which is
git-ignored with the rest of `content/`). Call it `$W`. Never write into `inbox/`.

## 1. Map the PDFs (you, cheap)
- `pdfinfo` for page counts. For each page, grep the header/title block
  (`pdftotext -f p -l p file - | grep -iE 'UE[0-9]{2}|ESA|20[0-9]{2}|Marks'`) to find where each paper
  starts. Record `paper -> page range, course code, session, set` in `$W/papers.md`.
- Note which course codes belong to the **current syllabus family** (same course title as the
  user's; the newest codes) and which are older variants. Ask the user only if it is genuinely unclear.
- Look for the user's own decks in `inbox/<subjectSlug>/unit-*/` and existing notebooks in
  `content/<subjectSlug>/` — their titles tell you the current unit contents (e.g. a new topic
  that has never been examined).

## 2. Extract (parallel Sonnet subagents)
- Copy `references/extract-brief.md` to `$W/EXTRACT_BRIEF.md` and fill in the source path(s)
  and a **seed topic vocabulary** for this subject (from the unit decks / notebook topics / a first
  skim). The shared vocabulary is what makes later counting accurate.
- Split the papers into page ranges of ~15-20 pages, cut at paper boundaries. One subagent per range
  (`model: sonnet`, background), each writes `$W/extract_<X>.json`. They must *look at* the pages
  (Read tool with `pages`) because datasets, tables and figures are often images.
- When all return: list every raw topic string with counts, then write `$W/topic-map.json`
  merging variants (`"Deep Learning: CNN": "CNN"`). Don't merge genuinely different topics.

## 3. Aggregate (deterministic)
```
node tools/pyq-aggregate.mjs --out $W/stats --current <CODE1,CODE2> --topic-map $W/topic-map.json $W/extract_*.json
```
Produces `pyq-stats.md` / `.json`: per-unit topic frequency, current-syllabus counts, marks,
recency-weighted score, topics that moved between units, slot habits (`1.a`...), marks by
question kind, and near-verbatim repeats across papers. Read the `.md` yourself.

## 4. Analyse (parallel Sonnet subagents)
Copy `references/analysis-brief.md` to `$W/ANALYSIS_BRIEF.md` and fill the context block
(courses, current family, the user's exam session, new-syllabus topics). Then launch, in parallel:
- **one agent per unit** -> `$W/analysis_U<n>.md`: topic ranking with verdicts, recurring question
  templates, slot habits, prediction with confidence, and that unit's sample sub-questions
  (new numbers, full worked solutions verified with python3, marking scheme);
- **one paper-pattern agent** -> `$W/analysis_patterns.md`: format, cross-paper reuse (same session,
  different course code is a strong signal), rotation/overdue topics, wording habits, makeup-paper
  differences, and a slot-by-slot blueprint for the coming paper.
Use the per-unit task texts in `references/analysis-brief.md`. Group a stray 5th unit with the last unit.
If a subagent reports that it could not write its file, it returns the report inline: save that text to the
expected path yourself before moving on.

## 5. Check before writing
Spot-check at least one numerical solution per unit yourself (`python3`), and that each unit's
sample section sums to the paper's per-unit marks. Fix or send back anything that does not hold.

## 6. Write the two notes (single-page notebooks)
Scaffold both (pick free slot numbers >= 90 so they sort after the real units):
```
node tools/new-exam-note.mjs create "<Subject>" 90 "ESA Analysis & <Session> Prediction" --slug esa-analysis --source "<pdf name>" --pages <N> --label ESA --summary "..." --topics "a,b,c"
node tools/new-exam-note.mjs create "<Subject>" 91 "ESA Sample Paper (<Session>)" --slug esa-sample-paper --source "<pdf name>" --pages <N> --label MOCK --summary "..."
```
Then replace each placeholder section with the authored HTML following `references/note-layout.md`.
Write the analysis note from the stats + analysis files; write the sample paper from the unit
agents' questions, adjusted to the paper-pattern blueprint. Every claim in the analysis note cites
papers (`Dec 2025 UE23 Q1.a`). Math uses `\( \)` / `$$ $$` (NOTES_SPEC 3.1). No external URLs.

## 7. Finalize and verify
- `node tools/new-exam-note.mjs finalize <id>` for each (validates, then marks `ready`).
- Start the viewer (`node server.mjs`) and open both pages in the browser: math renders,
  tables fit, reveals open, no console errors. Fix and re-finalize if not.

## Report to the user
Papers found (count, sessions, codes), the top 3-5 topics per unit, the strongest exploitable
patterns, the prediction, both notebook ids/aliases, and anything unreadable or uncertain
(e.g. figures the extractors had to interpret).
