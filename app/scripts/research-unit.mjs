// Unit checks for src/lib/research.ts (tag parsing, streaming tag filter, formatting).  node app/scripts/research-unit.mjs
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(os.tmpdir(), `research-unit-${process.pid}.mjs`);
await build({ entryPoints: [path.join(APP, "src/lib/research.ts")], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
const R = await import(pathToFileURL(out).href);
const assert = (c, m) => { if (!c) { console.error("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
assert(R.parseResearchCall('Let me check.\n<research mode="quick">latest python version</research>')?.mode === "quick", "parse quick");
assert(R.parseResearchCall("<research mode='deep'>compare X and Y</research>")?.mode === "deep", "parse deep single quotes");
assert(R.parseResearchCall("<research>who won</research>")?.mode === "quick", "default mode quick");
assert(R.parseResearchCall("no tag here") === null, "no tag");
assert(R.parseResearchCall("<research mode=\"quick\">x</research>") === null, "too short ignored");
assert(R.stripResearchTags('Checking.\n<research mode="quick">abc def</research>') === "Checking.", "strip");
for (const chunks of [['Sure. <res', 'earch mode="quick">la', 'test python</resea', 'rch> done'], ['a <b>bold</b> and 3 < 5', ' ok']]) {
  let seen = ""; const f = new R.TagFilter((t) => (seen += t)); chunks.forEach((c) => f.push(c)); f.flush();
  const expect = chunks.join("").replace(/<research[\s\S]*?<\/research>/, "");
  assert(seen === expect, `TagFilter ${JSON.stringify(seen)}`);
}
const a = { question: "q", answer: "A [1].", sources: [{ n: 1, url: "https://x.com", title: "X", published: "2026-12-08T00:00:00Z" }], citation_report: { claims: 1, supported: 1 }, stats: { pages_fetched: 5, elapsed_s: 30 } };
assert(R.formatForModel(a).includes("[1] X (2026-12-08) - https://x.com"), "formatForModel");
assert(R.formatReport(a).startsWith("**Deep research complete:**"), "formatReport");
assert(R.stripResearchTags("Here you go.\n[research result] USA won 2-2") === "Here you go.", "strip fabricated result");
assert(R.hasFabricatedResult("ok\n[research result] x") && !R.hasFabricatedResult("normal text"), "detect fabricated");
assert(R.failedPrompt({ mode: "quick", query: "q", raw: "" }, "boom").includes("Do NOT state any specific result"), "failedPrompt");

const run = R.parseResearchCall('<research mode="run">\n1. What is the price of X?\n- Who makes Y?\n</research>');
assert(run?.mode === "run" && R.parseEditedPlan(run.query).length === 2, "parse run with edited plan lines");
assert(R.parseResearchCall('<research mode="run"></research>')?.mode === "run", "parse empty run");
assert(R.parseResearchCall('<research mode="deep" approve="yes">compare A and B in depth</research>')?.approve === true, "approve attr");
assert(R.parseResearchCall('<research mode="deep">compare A and B</research>')?.approve === false, "deep default needs approval");
const plan = { effort: "deep", sub_questions: [{ question: "What does A cost?" }, { question: "How does B scale?" }], max_pages: 120 };
assert(R.formatPlan("A vs B", plan).includes("1. What does A cost?") && R.formatPlan("A vs B", plan).includes("Say **go**"), "formatPlan");
assert(R.planReadyPrompt({ mode: "deep", query: "A vs B", raw: "" }).includes("NOTHING has been started"), "planReadyPrompt");
assert(R.stripResearchTags('Sure.\n<research mode="run">\n1. a long question here\n</research>') === "Sure.", "strip run tag");
assert(R.stripResearchTags("</research>\n\nCrawl4AI is Apache 2.0.") === "Crawl4AI is Apache 2.0.", "strip stray closing tag");
assert(R.stripResearchTags("- Answer: **[research result]** Python 3.15 is current.") === "- Answer:  Python 3.15 is current.", "strip mid-line echoed label");
{ let seen = ""; const f = new R.TagFilter((t) => (seen += t)); ["</res", "earch>\nHello"].forEach((c) => f.push(c)); f.flush(); assert(seen === "\nHello", `TagFilter drops stray closing tag ${JSON.stringify(seen)}`); }
assert(R.parseResearchCall('<research mode="deep">compare A and B in depth</research mode="deep">')?.mode === "deep", "tolerates a malformed closing tag");
assert(R.parseEditedPlan("compare A and B and C in a very long single line of text").length === 0, "one-line run body = approval, not an edit");
assert(R.stripResearchTags('x <research mode="deep">compare A and B</research mode="deep"> y').replace(/\s+/g, " ") === "x y", "strip malformed closing tag");
{ let seen = ""; const f = new R.TagFilter((t) => (seen += t)); ['ok <research mode="deep">a b c</research', ' mode="deep"> done'].forEach((c) => f.push(c)); f.flush(); assert(seen.replace(/\s+/g, " ") === "ok done", `TagFilter malformed close ${JSON.stringify(seen)}`); }
assert(R.parseResearchCall('<research mode="revise">drop privacy and add rate limits</research>')?.mode === "revise", "parse revise");
for (const [t, k] of [["go", "approve"], ["Looks good, go.", "approve"], ["yes please run it", "approve"], ["Perfect, go.", "approve"], ["ok", "approve"],
  ["Good, but also add a sub-question about rate limits and drop privacy.", "edit"], ["add a part on pricing history", "edit"],
  ["What is the weather today?", null], ["Is that plan going to take long?", null]]) {
  assert(R.classifyPlanReply(t) === k, `classifyPlanReply(${JSON.stringify(t)}) = ${k}`);
}
assert(R.parseResearchCall('[research mode="quick">delimitation bill india Dec 2026</research>')?.query === "delimitation bill india Dec 2026", "parse bracket research tag fallback");
assert(R.isPlaceholderQuery("complete standalone question with names, dates, and constraints") === true, "placeholder query detected");
assert(R.isPlaceholderQuery("your actual search query") === true, "new placeholder query detected");
assert(R.isPlaceholderQuery("India delimitation bill Dec 2026") === false, "real query not flagged as placeholder");
