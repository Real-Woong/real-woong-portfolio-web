/**
 * content/projects/*.json  ->  the PROJECTS and META blocks in
 * public/portfolio.html, plus the status and fix badges in its static markup.
 *
 * The page ships as one self-contained document (the worker inlines it at
 * build time), so generated data is written *into* the HTML between markers
 * rather than emitted as a separate file.
 *
 * Why this exists: the project write-ups used to be hand-copied from
 * Portfolio_info/*.md into an inline object. They drifted — TAPIoca claimed
 * 80 tests when it had 352, and 1 documented fix when it had 10. Now there
 * is one source, the HTML block is derived, and `--check` fails the build if
 * the two disagree.
 *
 *   node scripts/build-projects.mjs           # write
 *   node scripts/build-projects.mjs --check   # verify in sync, exit 1 if not
 */
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

const HTML = "public/portfolio.html";
const RESUME = "public/resume.html";

// Two regions, because live code (the modal refs, esc(), the uptime counter)
// sits between the two objects and must not be inside a generated span.
const REGIONS = {
  PROJECTS: {
    start: "  /* == GENERATED:PROJECTS — source content/projects, see scripts/build-projects.mjs == */",
    end: "  /* == END GENERATED:PROJECTS == */",
  },
  META: {
    start: "  /* == GENERATED:META — source content/projects, see scripts/build-projects.mjs == */",
    end: "  /* == END GENERATED:META == */",
  },
};

function replaceRegion(source, region, body) {
  const s = source.indexOf(region.start);
  const e = source.indexOf(region.end);
  if (s === -1 || e === -1 || e < s) {
    console.error(`markers not found or out of order in ${HTML}:\n${region.start}`);
    process.exit(1);
  }
  return source.slice(0, s) + region.start + "\n" + body + "\n" + region.end + source.slice(e + region.end.length);
}

const FIX_HEADINGS = ["해결한 기술적 문제", "해결한 문제"];

/** Collapse {ko, en} to {ko, en} only when a translation exists. */
function tr(v, where) {
  if (!v || typeof v !== "object" || !("ko" in v)) {
    throw new Error(`${where}: expected a {ko,...} value, got ${JSON.stringify(v)}`);
  }
  return v.en === undefined || v.en === null ? { ko: v.ko } : { ko: v.ko, en: v.en };
}

function load() {
  const files = readdirSync("content/projects").filter((f) => f.endsWith(".json")).sort();
  const docs = files.map((f) => JSON.parse(readFileSync(`content/projects/${f}`, "utf8")));
  // Archive order is the numbering shown on the page, not filename order.
  docs.sort((a, b) => Number(a.no) - Number(b.no));
  return docs;
}

function buildProject(doc) {
  const out = {
    no: doc.no,
    cat: doc.cat,
    year: doc.year,
    title: doc.title,
    tagline: tr(doc.tagline, `${doc.slug}.tagline`),
    github: doc.github ?? null,
    demo: doc.demo ?? null,
    // Most demo links are demos. One is not: BlockThon's landing page is the
    // live event site people actually apply through, and calling that button
    // "Live Demo" misdescribes the work. Projects that need a different word
    // say so here; everything else keeps the default.
    ...(doc.demoLabel ? { demoLabel: tr(doc.demoLabel, `${doc.slug}.demoLabel`) } : {}),
    // A walkthrough of the thing running, when one exists. The page cannot
    // embed a player — the portfolio is the root document and carries no
    // iframes — so this is a link out, not a frame.
    video: doc.video ?? null,
    // Pictures of the thing itself. Files come from img-source/<slug>/ via
    // scripts/prep-images.mjs and live under /projects/<slug>/. All of them form
    // the gallery at the top of the modal body; the cover (modal head + archive
    // thumbnail) is always the generated art, so it never depends on them.
    ...(doc.media?.length
      ? {
          media: doc.media.map((m, i) => ({
            src: m.src,
            alt: tr(m.alt, `${doc.slug}.media[${i}].alt`),
            ...(m.caption ? { caption: tr(m.caption, `${doc.slug}.media[${i}].caption`) } : {}),
          })),
        }
      : {}),
    stack: doc.stack ?? [],
    sections: doc.sections.map((s, i) => {
      const at = `${doc.slug}.sections[${i}]`;
      const sec = { h: tr(s.h, `${at}.h`) };
      if (s.type) sec.type = s.type;
      if (s.collapsed) sec.collapsed = true;
      if (s.note) sec.note = tr(s.note, `${at}.note`);
      if (s.body) sec.body = tr(s.body, `${at}.body`);
      // A drawn figure: inline SVG written in the data, so it follows the
      // theme tokens and the language toggle instead of being a flat image.
      if (s.svg) sec.svg = tr(s.svg, `${at}.svg`);
      if (s.caption) sec.caption = tr(s.caption, `${at}.caption`);
      if (s.groups) {
        sec.groups = s.groups.map((g, j) => {
          const grp = { h: tr(g.h, `${at}.groups[${j}].h`) };
          if (g.note) grp.note = tr(g.note, `${at}.groups[${j}].note`);
          if (g.entries) {
            grp.entries = g.entries.map((e, k) => {
              const row = { d: e.d, w: tr(e.w, `${at}.g[${j}].e[${k}].w`), l: tr(e.l, `${at}.g[${j}].e[${k}].l`) };
              if (e.k) row.k = true;
              return row;
            });
          }
          return grp;
        });
      }
      return sec;
    }),
  };
  return out;
}

/** Fix counts are counted, never typed: the badge cannot disagree with the log. */
function fixCount(doc) {
  const sec = doc.sections.find((s) => FIX_HEADINGS.includes(s.h.ko));
  return sec?.body?.ko?.length ?? 0;
}

/**
 * Both documents mark the total with data-fix-total, and both get it written
 * here. The resume ships as static print HTML with no script, so the markup is
 * its only copy — it read 12 while the log documented 21, having been typed
 * when TAPIoca still claimed a single fix. The portfolio does sum META in the
 * browser, but its markup value is what a crawler and a reader with no JS see,
 * and leaving that one hand-typed just moves the same drift somewhere quieter.
 */
function withFixTotal(source, total, where) {
  let found = 0;
  const next = source.replace(/(data-fix-total[^>]*>)\d+(<)/g, (_, open, close) => {
    found += 1;
    return `${open}${total}${close}`;
  });
  if (found === 0) {
    console.error(`no data-fix-total marker found in ${where}`);
    process.exit(1);
  }
  return next;
}

/**
 * The archive cards, the selected-work rows and the "live projects" figure are
 * static markup, so META never reached them: TAPIoca's card read ×10 while its
 * log documented 21, and two paused projects still read as live. Rewrite them
 * from the same META. Awards are not project status, so they are kept as typed.
 */
function withCardStatus(source, meta) {
  const lookup = (slug) => {
    if (!meta[slug]) throw new Error(`${HTML}: no content/projects entry for "${slug}"`);
    return meta[slug];
  };
  let cards = 0;
  let next = source.replace(/<article class="a-item[^>]*data-project="([^"]+)"[\s\S]*?<\/article>/g, (card, slug) => {
    const [kind, label, fixed] = lookup(slug);
    return card.replace(/<span class="badges">.*<\/span>/, (old) => {
      cards += 1;
      const awards = old.match(/<span class="badge award">[^<]*<\/span>/g) ?? [];
      const fix = fixed ? `<span class="badge fixed">Fixed &times;${fixed}</span>` : "";
      return `<span class="badges"><span class="badge ${kind}">${label.ko}</span>${awards.join("")}${fix}</span>`;
    });
  });
  if (cards !== Object.keys(meta).length) {
    throw new Error(`${HTML}: wrote badges on ${cards} cards for ${Object.keys(meta).length} projects`);
  }
  next = next.replace(/<div class="ledger-row" data-project="([^"]+)">[\s\S]*?<\/div>/g, (row, slug) => {
    const [kind, label] = lookup(slug);
    // A "win" cell shows an award in place of the status.
    return row.replace(/<span class="state (?!win")[^"]*">[^<]*<\/span>/, () =>
      `<span class="state ${kind === "live" ? "live" : ""}">${label.ko}</span>`);
  });
  const live = Object.values(meta).filter(([kind]) => kind === "live").length;
  const marker = /(data-live-total[^>]*>)\d+(<)/;
  if (!marker.test(next)) throw new Error(`${HTML}: no data-live-total marker`);
  return next.replace(marker, (_, open, close) => `${open}${live}${close}`);
}

const docs = load();
const PROJECTS = Object.fromEntries(docs.map((d) => [d.slug, buildProject(d)]));
const META = Object.fromEntries(
  docs.map((d) => [d.slug, [d.status.kind, tr(d.status.label, `${d.slug}.status`), fixCount(d)]]),
);

const indent = (o) => JSON.stringify(o, null, 2).replace(/\n/g, "\n  ");

const html = readFileSync(HTML, "utf8");
let next = replaceRegion(html, REGIONS.PROJECTS, `  var PROJECTS = ${indent(PROJECTS)};`);
next = replaceRegion(
  next,
  REGIONS.META,
  [
    "  // [statusKind, statusLabel, documentedFixes]. Fix counts are counted from",
    "  // the defect section, so a badge cannot drift from the log it summarises.",
    `  var META = ${indent(META)};`,
  ].join("\n"),
);

const fixTotal = Object.values(META).reduce((n, meta) => n + meta[2], 0);
next = withFixTotal(next, fixTotal, HTML);
next = withCardStatus(next, META);
const resume = readFileSync(RESUME, "utf8");
const nextResume = withFixTotal(resume, fixTotal, RESUME);

if (process.argv.includes("--check")) {
  const stale = [next !== html && HTML, nextResume !== resume && RESUME].filter(Boolean);
  if (stale.length) {
    console.error(
      `${stale.join(" and ")} out of sync with content/projects.\n` +
        `Run: node scripts/build-projects.mjs`,
    );
    process.exit(1);
  }
  console.log(`in sync: ${docs.length} projects, ${fixTotal} documented fixes`);
} else {
  writeFileSync(HTML, next);
  writeFileSync(RESUME, nextResume);
  const translated = JSON.stringify(PROJECTS).match(/"en":/g)?.length ?? 0;
  console.log(
    `wrote ${docs.length} projects into ${HTML} (${translated} translated strings)\n` +
      `wrote ${fixTotal} documented fixes into ${HTML} and ${RESUME}`,
  );
}
