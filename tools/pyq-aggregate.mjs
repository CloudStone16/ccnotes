#!/usr/bin/env node
/* Aggregate extracted past-year exam questions (PYQs) into topic-frequency stats.
 *
 *   node tools/pyq-aggregate.mjs --out <dir> [--current CODE[,CODE]] [--topic-map map.json] extract1.json [extract2.json ...]
 *
 * Input files follow the extraction schema in .claude/skills/ccnotes-pyq/references/extract-brief.md:
 *   { "papers": [ { paperId, header, course, courseName, session, pages, totalMarks, unitsInPaper,
 *                   structureNotes, questions: [ { q, unit, marks, text, topic, subtopic, kind, hasDataset, notes } ] } ] }
 *
 * --current   course codes of the syllabus the student will sit (their papers weigh 2x).
 * --topic-map JSON object { "variant topic name": "canonical name" } applied before counting.
 *
 * Writes <dir>/pyq-stats.json (machine-readable) and <dir>/pyq-stats.md (compact report for agents).
 * Recency weight per paper: 0.5 ^ (months before the newest paper / 12), x2 when the course is current.
 * Zero dependencies.
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
let out = null, current = [], topicMap = {};
const files = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--out") out = args[++i];
  else if (a === "--current") current = args[++i].split(",").map((s) => s.trim()).filter(Boolean);
  else if (a === "--topic-map") topicMap = JSON.parse(fs.readFileSync(args[++i], "utf8"));
  else files.push(a);
}
if (!out || !files.length) {
  console.error("usage: pyq-aggregate.mjs --out <dir> [--current CODE,...] [--topic-map map.json] extract.json ...");
  process.exit(2);
}

// ---------- load ----------
const papers = [];
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const p of j.papers || []) papers.push(p);
}
const seen = new Set();
for (const p of papers) {
  if (seen.has(p.paperId)) throw new Error("duplicate paperId " + p.paperId);
  seen.add(p.paperId);
}
const ym = (p) => {
  const m = /^(\d{4})-(\d{2})/.exec(p.paperId || "");
  return m ? +m[1] * 12 + (+m[2] - 1) : 0;
};
papers.sort((a, b) => ym(a) - ym(b) || a.paperId.localeCompare(b.paperId));
const newest = Math.max(...papers.map(ym));
const isCurrent = (p) => current.some((c) => String(p.course || "").includes(c));
for (const p of papers) {
  p._months = newest - ym(p);
  p._w = Math.pow(0.5, p._months / 12) * (isCurrent(p) ? 2 : 1);
}
const canon = (t) => topicMap[t] || t || "Unclassified";

// ---------- per (unit, topic) ----------
const units = new Map(); // unit -> { papers:Set, marks, topics: Map }
for (const p of papers) {
  for (const q of p.questions || []) {
    const u = q.unit;
    if (!units.has(u)) units.set(u, { papers: new Set(), currentPapers: new Set(), marks: 0, topics: new Map() });
    const U = units.get(u);
    U.papers.add(p.paperId);
    if (isCurrent(p)) U.currentPapers.add(p.paperId);
    U.marks += q.marks || 0;
    const t = canon(q.topic);
    if (!U.topics.has(t)) U.topics.set(t, { topic: t, questions: [], papers: new Set(), marks: 0, kinds: {}, subtopics: {}, w: 0 });
    const T = U.topics.get(t);
    if (!T.papers.has(p.paperId)) T.w += p._w;
    T.papers.add(p.paperId);
    T.marks += q.marks || 0;
    T.kinds[q.kind || "?"] = (T.kinds[q.kind || "?"] || 0) + 1;
    if (q.subtopic) T.subtopics[q.subtopic] = (T.subtopics[q.subtopic] || 0) + 1;
    T.questions.push({ paperId: p.paperId, session: p.session, course: p.course, q: q.q, marks: q.marks, kind: q.kind, current: isCurrent(p) });
  }
}
const totalW = papers.reduce((s, p) => s + p._w, 0);
const unitStats = [...units.entries()].sort((a, b) => a[0] - b[0]).map(([u, U]) => {
  const uW = papers.filter((p) => U.papers.has(p.paperId)).reduce((s, p) => s + p._w, 0);
  const topics = [...U.topics.values()].map((T) => {
    const last = T.questions.reduce((m, x) => (ym({ paperId: x.paperId }) > ym({ paperId: m.paperId }) ? x : m), T.questions[0]);
    return {
      topic: T.topic,
      papersAsked: T.papers.size,
      papersInUnit: U.papers.size,
      frequency: +(T.papers.size / U.papers.size).toFixed(3),
      currentSyllabusPapers: T.questions.filter((x) => x.current).map((x) => x.paperId).filter((v, i, a) => a.indexOf(v) === i).length,
      questionCount: T.questions.length,
      totalMarks: T.marks,
      avgMarks: +(T.marks / T.questions.length).toFixed(2),
      shareOfUnitMarks: +(T.marks / (U.marks || 1)).toFixed(3),
      weightedScore: +(T.w / (uW || 1)).toFixed(3),
      lastSeen: last.session || last.paperId,
      kinds: T.kinds,
      topSubtopics: Object.entries(T.subtopics).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s, n]) => ({ subtopic: s, n })),
      appearances: T.questions
    };
  }).sort((a, b) => b.weightedScore - a.weightedScore || b.papersAsked - a.papersAsked || b.totalMarks - a.totalMarks);
  return { unit: u, papers: U.papers.size, currentSyllabusPapers: U.currentPapers.size, totalMarks: U.marks, topics };
});

// topics that move between units across syllabus versions
const topicUnits = {};
for (const U of unitStats) for (const T of U.topics) (topicUnits[T.topic] ||= {})[U.unit] = T.papersAsked;
const movers = Object.entries(topicUnits).filter(([, m]) => Object.keys(m).length > 1).map(([topic, byUnit]) => ({ topic, byUnit }));

// ---------- paper structure ----------
const structure = papers.map((p) => {
  const byUnit = {};
  for (const q of p.questions || []) {
    (byUnit[q.unit] ||= { slots: [], marks: 0 });
    byUnit[q.unit].slots.push({ q: q.q, marks: q.marks, kind: q.kind, topic: canon(q.topic) });
    byUnit[q.unit].marks += q.marks || 0;
  }
  return {
    paperId: p.paperId, session: p.session, course: p.course, current: isCurrent(p), weight: +p._w.toFixed(3),
    unitsInPaper: p.unitsInPaper || Object.keys(byUnit).length, totalMarks: p.totalMarks,
    questions: (p.questions || []).length, byUnit, structureNotes: p.structureNotes || ""
  };
});
// slot habits: what kind/marks typically sit at "U.x" (e.g. 1.a)
const slots = {};
for (const p of papers) for (const q of p.questions || []) {
  const s = String(q.q).replace(/\s/g, "").toLowerCase();
  (slots[s] ||= { slot: s, n: 0, marks: {}, kinds: {}, topics: {} });
  const S = slots[s];
  S.n++;
  S.marks[q.marks] = (S.marks[q.marks] || 0) + 1;
  S.kinds[q.kind || "?"] = (S.kinds[q.kind || "?"] || 0) + 1;
  const t = canon(q.topic);
  S.topics[t] = (S.topics[t] || 0) + 1;
}
const kindsOverall = {};
for (const p of papers) for (const q of p.questions || []) kindsOverall[q.kind || "?"] = (kindsOverall[q.kind || "?"] || 0) + (q.marks || 0);

// ---------- near-duplicate questions across papers ----------
const STOP = new Set("the a an of and or to in for on with by is are be using use given find following from this that as at it its what how why explain describe compute calculate show marks dataset data".split(" "));
const toks = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
const flat = [];
for (const p of papers) for (const q of p.questions || []) flat.push({ paperId: p.paperId, q: q.q, unit: q.unit, topic: canon(q.topic), t: toks(q.text) });
const repeats = [];
for (let i = 0; i < flat.length; i++) for (let j = i + 1; j < flat.length; j++) {
  const A = flat[i], B = flat[j];
  if (A.paperId === B.paperId || A.t.size < 4 || B.t.size < 4) continue;
  let inter = 0; for (const w of A.t) if (B.t.has(w)) inter++;
  const jac = inter / (A.t.size + B.t.size - inter);
  if (jac >= 0.5) repeats.push({ a: `${A.paperId} ${A.q}`, b: `${B.paperId} ${B.q}`, topic: A.topic, similarity: +jac.toFixed(2) });
}
repeats.sort((a, b) => b.similarity - a.similarity);

const stats = {
  generatedAt: new Date().toISOString(),
  currentCourses: current,
  papers: papers.length,
  totalQuestions: flat.length,
  weighting: "paper weight = 0.5^(monthsBeforeNewest/12), x2 if course is current; weightedScore = sum of weights of papers asking the topic / sum of weights of papers having that unit",
  units: unitStats,
  topicsAcrossUnits: movers,
  structure,
  slots: Object.values(slots).sort((a, b) => a.slot.localeCompare(b.slot, undefined, { numeric: true })),
  marksByKind: kindsOverall,
  repeats
};
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "pyq-stats.json"), JSON.stringify(stats, null, 2) + "\n");

// ---------- compact markdown ----------
const L = [];
const pct = (x) => Math.round(x * 100) + "%";
L.push(`# PYQ stats — ${papers.length} papers, ${flat.length} questions`, "");
L.push(`Current syllabus: ${current.join(", ") || "(not set)"}. ${stats.weighting}.`, "");
L.push("## Papers", "", "| paper | course | units | Qs | weight |", "|---|---|---|---|---|");
for (const s of structure) L.push(`| ${s.paperId} | ${s.course} | ${s.unitsInPaper} | ${s.questions} | ${s.weight} |`);
for (const U of unitStats) {
  L.push("", `## Unit ${U.unit} — ${U.papers} papers (${U.currentSyllabusPapers} current), ${U.totalMarks} marks`, "",
    "| topic | asked in | freq | current | marks | avg | weighted | last seen | kinds |", "|---|---|---|---|---|---|---|---|---|");
  for (const T of U.topics) L.push(`| ${T.topic} | ${T.papersAsked}/${T.papersInUnit} | ${pct(T.frequency)} | ${T.currentSyllabusPapers} | ${T.totalMarks} | ${T.avgMarks} | ${T.weightedScore} | ${T.lastSeen} | ${Object.entries(T.kinds).map(([k, n]) => k + ":" + n).join(" ")} |`);
}
if (movers.length) {
  L.push("", "## Topics asked under more than one unit (syllabus drift)", "");
  for (const m of movers) L.push(`- ${m.topic}: ` + Object.entries(m.byUnit).map(([u, n]) => `U${u}×${n}`).join(", "));
}
L.push("", "## Slot habits", "", "| slot | n | marks | kinds | top topics |", "|---|---|---|---|---|");
for (const s of stats.slots) {
  const top = Object.entries(s.topics).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, n]) => `${t} (${n})`).join("; ");
  L.push(`| ${s.slot} | ${s.n} | ${Object.entries(s.marks).map(([m, n]) => m + "×" + n).join(" ")} | ${Object.entries(s.kinds).map(([k, n]) => k + ":" + n).join(" ")} | ${top} |`);
}
L.push("", "## Marks by question kind", "");
for (const [k, m] of Object.entries(kindsOverall).sort((a, b) => b[1] - a[1])) L.push(`- ${k}: ${m}`);
L.push("", `## Near-repeats across papers (${repeats.length})`, "");
for (const r of repeats.slice(0, 60)) L.push(`- ${r.similarity} · ${r.a} ≈ ${r.b} (${r.topic})`);
fs.writeFileSync(path.join(out, "pyq-stats.md"), L.join("\n") + "\n");
console.log(`pyq-aggregate: ${papers.length} papers, ${flat.length} questions, ${unitStats.length} units, ${repeats.length} near-repeats -> ${out}`);
