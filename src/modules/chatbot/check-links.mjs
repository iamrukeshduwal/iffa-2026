// Checks that every page the chatbot may link to still exists on the site.
//
//   node src/modules/chatbot/check-links.mjs
//
// The bot only links to the pages listed in lib/links.ts. If a developer
// renames or removes a page (say /AboutUs becomes /about) and forgets that
// list, the bot keeps sending visitors to a 404. This script compares the list
// with the real pages in src/app and fails if one is missing. No server, no AI
// calls, no network: it only reads files, so it takes a second.
//
// It also lists site pages the bot doesn't know about yet (a warning, not a
// failure), so new pages can be added to SITE_PAGES when they are worth it.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".."); // the iffa-2026 folder
const read = (file) => readFileSync(join(ROOT, file), "utf8");

// ---- the site's real pages: every page.tsx under src/app -------------------
// "(root)" style folders are route groups and don't appear in the URL;
// "[year]" style folders match any one segment.
function findPages(dir, found = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) findPages(full, found);
    else if (/^page\.(tsx|ts|jsx|js|mdx)$/.test(name)) found.push(dirname(full));
  }
  return found;
}

const routes = findPages(join(ROOT, "src", "app")).map((dir) =>
  relative(join(ROOT, "src", "app"), dir)
    .split(/[\\/]/)
    .filter((seg) => seg && !/^\(.*\)$/.test(seg)),
);

const matches = (path) => {
  const segs = path.split("/").filter(Boolean);
  return routes.some(
    (route) => route.length === segs.length && route.every((r, i) => /^\[.+\]$/.test(r) || r === segs[i]),
  );
};

// ---- the links the bot may use (lib/links.ts and the files it reads) -------
const linksFile = read("src/modules/chatbot/lib/links.ts");
const sitePages = linksFile.slice(linksFile.indexOf("SITE_PAGES"), linksFile.indexOf("];", linksFile.indexOf("SITE_PAGES")));
const listed = [...sitePages.matchAll(/path:\s*"([^"]+)"/g)].map((m) => m[1]);

const extraBlock = linksFile.slice(linksFile.indexOf("EXTRA_PATHS"), linksFile.indexOf("];", linksFile.indexOf("EXTRA_PATHS")));
const extra = [...extraBlock.matchAll(/"(\/[^"]*)"/g)].map((m) => m[1]);

// EXTRA_PATHS also adds the IFFA Global festival pages and the program stream pages.
const globalSlugs = [...read("src/modules/iffa-global/lib/festival-data.ts").matchAll(/slug:\s*"([\w-]+)"/g)].map((m) => `/iffa-global/${m[1]}`);
const programPages = [...read("src/modules/festivals/data/programs-data.ts").matchAll(/href:\s*"(\/[^"]+)"/g)].map((m) => m[1]);

// PATH_PATTERNS: one example path per pattern (the ids come from live data).
const patternExamples = [
  "/festivals/screening/example",
  "/festivals/film/example",
  "/events/2025/nominations",
  "/events/2025/winners",
  "/events/2025/submissions",
  "/talent-lab/events/example",
];

const checks = [
  ...listed.map((p) => [p, "SITE_PAGES"]),
  ...extra.map((p) => [p, "EXTRA_PATHS"]),
  ...globalSlugs.map((p) => [p, "IFFA Global festival (festival-data.ts)"]),
  ...programPages.map((p) => [p, "program stream (programs-data.ts)"]),
  ...patternExamples.map((p) => [p, "PATH_PATTERNS"]),
];

if (listed.length < 10) {
  console.error(`Only found ${listed.length} SITE_PAGES entries in lib/links.ts; has its format changed? Update this script.`);
  process.exit(1);
}

let missing = 0;
for (const [path, from] of checks) {
  if (!matches(path)) {
    missing++;
    console.log(`MISSING  ${path.padEnd(40)} (from ${from}): no such page in src/app`);
  }
}

// Pages the bot doesn't know about (not an error).
const known = new Set(checks.map(([p]) => p.toLowerCase()));
const unknown = routes
  .filter((r) => !r.some((seg) => /^\[.+\]$/.test(seg))) // skip dynamic pages; patterns cover the ones that matter
  .map((r) => `/${r.join("/")}`)
  .filter((p) => !known.has(p.toLowerCase()))
  .sort();

if (unknown.length) {
  console.log(`\nPages the bot doesn't link to (fine; add one to SITE_PAGES in lib/links.ts if visitors ask about it):`);
  for (const p of unknown) console.log(`  ${p}`);
}

// ---- the submission form's fields vs the bot's labels (lib/submission-guide.ts)
// The bot reads the form's rules itself, so a new field still reaches it, but
// under its code name. This lists fields that have no friendly label yet.
const formFile = read("src/modules/AboutUs/SubmitFilmForm.tsx");
const stepsBlock = formFile.slice(formFile.indexOf("const STEPS"), formFile.indexOf("const LAST"));
const formFields = [...stepsBlock.matchAll(/fields:\s*\[([^\]]*)\]/g)].flatMap((m) =>
  [...m[1].matchAll(/"(\w+)"/g)].map((f) => f[1]),
);
const guideFile = read("src/modules/chatbot/lib/submission-guide.ts");
const labelled = new Set([...guideFile.matchAll(/^\s+(\w+):\s*\[\d,/gm)].map((m) => m[1]));
const unlabelled = formFields.filter((f) => !labelled.has(f));
if (!formFields.length) {
  console.log("\nCouldn't read the steps of SubmitFilmForm.tsx; has the form's STEPS list moved? Update this script.");
} else if (unlabelled.length) {
  console.log(
    `\nSubmission form fields with no label for the bot (add them to FIELDS in lib/submission-guide.ts): ${unlabelled.join(", ")}`,
  );
} else {
  console.log(`\nAll ${formFields.length} submission form fields have a label for the bot.`);
}

console.log(
  missing
    ? `\n${missing} link(s) point to pages that no longer exist. Fix the path in lib/links.ts (or the data file named above).`
    : `\nAll ${checks.length} chatbot links point to real pages.`,
);
process.exitCode = missing ? 1 : 0;
