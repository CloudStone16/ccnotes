#!/usr/bin/env node
/* Scaffold (or finalize) a single-page exam-prep notebook, e.g. a PYQ analysis or a sample paper.
 *
 *   node tools/new-exam-note.mjs create "<Subject>" <slotNo> "<Title>" --slug <section-slug> \
 *        --source "<source file name>" --pages <N> [--label ESA] [--summary "..."] [--topics "a,b,c"]
 *   node tools/new-exam-note.mjs finalize <id|alias>
 *
 * create   makes content/<subjectSlug>/<id>/ with manifest.json (singlePage, navLabel), index.html
 *          (redirect to the one section), build/decks.json, build/<deck>/coverage.json (all N source
 *          pages counted: the analysis reads every page) and a placeholder sections/01-<slug>.html,
 *          and adds a "draft" registry entry. <slotNo> becomes unitNo; pick 90+ so exam notes sort
 *          after the real units (alias <subjectSlug>-u<slotNo> must be unique).
 * finalize runs tools/validate-notebook.mjs and flips the registry status to "ready" only on pass.
 * Zero dependencies.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { CONTENT, slugify, loadRegistry, saveRegistry, writeJson } from "./lib.mjs";
import { validateNotebook } from "./validate-notebook.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const usage = () => {
  console.error('usage:\n  new-exam-note.mjs create "<Subject>" <slotNo> "<Title>" --slug <slug> --source "<file>" --pages <N> [--label ESA] [--summary "..."] [--topics "a,b"]\n  new-exam-note.mjs finalize <id|alias>');
  process.exit(2);
};

if (cmd === "finalize") {
  const key = rest[0];
  if (!key) usage();
  const reg = loadRegistry();
  const nb = reg.notebooks.find((n) => n.id === key || n.alias === key);
  if (!nb) { console.error("not found: " + key); process.exit(2); }
  const r = validateNotebook(path.join(CONTENT, nb.path));
  if (!r.ok) { console.error(`FAIL  ${r.path}\n` + r.errors.map((e) => "  - " + e).join("\n")); process.exit(1); }
  nb.status = "ready";
  saveRegistry(reg);
  console.log(`OK  ${r.path}  (${nb.id}, ${nb.alias}) -> ready`);
  process.exit(0);
}
if (cmd !== "create") usage();

const pos = [], opt = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--")) opt[rest[i].slice(2)] = rest[++i];
  else pos.push(rest[i]);
}
const [subject, slotRaw, title] = pos;
const slotNo = parseInt(slotRaw, 10);
const pages = parseInt(opt.pages, 10);
if (!subject || !title || !Number.isInteger(slotNo) || slotNo < 1 || !opt.slug || !opt.source || !Number.isInteger(pages) || pages < 1) usage();
const label = opt.label || "ESA";
if (label.length > 6) { console.error("--label must be at most 6 characters"); process.exit(2); }

const subjectSlug = slugify(subject);
const alias = `${subjectSlug}-u${slotNo}`;
const slug = slugify(opt.slug);
const reg = loadRegistry();
if (reg.notebooks.some((n) => n.alias === alias)) {
  console.error(`alias "${alias}" already exists (${reg.notebooks.find((n) => n.alias === alias).id}); pick another slotNo`);
  process.exit(1);
}
let id;
do { id = "ccnotes_" + crypto.randomBytes(4).toString("hex").slice(0, 6); }
while (reg.notebooks.some((n) => n.id === id));

const rel = `${subjectSlug}/${id}`;
const dir = path.join(CONTENT, rel);
const deckSlug = "01-" + (slugify(path.parse(opt.source).name) || "source");
const file = `sections/01-${slug}.html`;
fs.mkdirSync(path.join(dir, "sections"), { recursive: true });
fs.mkdirSync(path.join(dir, "build", deckSlug), { recursive: true });

writeJson(path.join(dir, "manifest.json"), {
  id, alias, subject, subjectSlug, unitNo: slotNo, title,
  summary: opt.summary || title,
  singlePage: true,
  navLabel: label,
  builtAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  sourceDecks: [{ slug: deckSlug, file: opt.source, kind: "pdf", slides: pages }],
  sections: [{ n: 1, slug, title, file, deckSlug, topics: (opt.topics || "").split(",").map((s) => s.trim()).filter(Boolean) }],
  slideCoverage: { total: pages, covered: pages },
  counts: { sectionMcqs: 0, flashcards: 0, mcq1: 0, mcq2: 0, theory4: 0, viz: 0 }
});
writeJson(path.join(dir, "build", "decks.json"), { decks: [{ slug: deckSlug, file: opt.source, kind: "pdf", slides: pages }] });
writeJson(path.join(dir, "build", deckSlug, "coverage.json"), { covered: Array.from({ length: pages }, (_, i) => i + 1) });
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
fs.writeFileSync(path.join(dir, "index.html"),
  `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${file}"><title>${esc(title)}</title></head>\n<body><a href="${file}">${esc(title)}</a></body></html>\n`);
if (!fs.existsSync(path.join(dir, file))) {
  fs.writeFileSync(path.join(dir, file), `<!DOCTYPE html>
<html lang="en" data-ccnotes-section>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/note-kit/note-kit.css">
</head>
<body>
<article class="note">
<header class="note-head">
  <p class="crumb">${esc(subject)} &nbsp;/&nbsp; ${esc(label)}</p>
  <h1>${esc(title)}</h1>
</header>
<main class="prose">
<p>Placeholder. Replace with the authored note.</p>
</main>
</article>
<script src="/note-kit/note-kit.js"></script>
</body>
</html>
`);
}
reg.notebooks.push({ id, alias, subject, subjectSlug, unitNo: slotNo, title, path: rel, status: "draft", createdAt: new Date().toISOString() });
saveRegistry(reg);
console.log(`created ${id}  (${alias}, label ${label})`);
console.log(`  section:  content/${rel}/${file}`);
console.log(`  then:     author the section, then node tools/new-exam-note.mjs finalize ${id}`);
