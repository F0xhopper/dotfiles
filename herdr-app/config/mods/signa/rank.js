// Which files in a project could be its logo, best first. Pure: no Herdr imports.
//
// It works on paths alone. The caller reads the winners and drops the ones that
// turn out to be stock, blank or not square (see inspect.js and resolve.js).

const EXT_BONUS = { svg: 8, png: 4, webp: 2, jpg: 0, jpeg: 0, gif: -5, ico: -30 };

// Folders whose images are never the project's own mark.
const NEVER = new Set([
  "node_modules", "vendor", "vendors", "third_party", "third-party", "bower_components",
  "dist", "out", ".next", ".nuxt", ".output", ".svelte-kit", "coverage", "storybook-static",
  "__tests__", "__mocks__", "__snapshots__", "__fixtures__", "fixtures", "fixture", "testdata",
  "test", "tests", "e2e", "spec", "specs", "cypress", "playwright",
  "examples", "example", "samples", "sample", "demo", "demos", "templates", "template",
  "stories", ".storybook", "tmp", "temp", ".cache", "cache", "archive", "backup", "old", "legacy",
  "site-packages", "venv", ".venv", "target", "pods", "carthage", "deriveddata",
]);

// Folders that hold other people's logos: a file called "logo" there is not ours.
const OTHERS = new Set([
  "data", "content", "contents", "uploads", "upload", "media", "clients", "client-logos",
  "customers", "partners", "sponsors", "logos", "brands", "testimonials", "portfolio",
  "team", "people", "authors", "users", "avatars", "posts", "blog", "press", "integrations",
]);

// Where a project root may sit inside a repo: "apps/web/public/..." counts as "public/...".
const ROOTS = /^(?:(?:apps|packages|services|projects)\/[^/]+|web|frontend|client|site|www|ui|desktop|mobile|docs|website|app)\//;

// Folders, seen from a project root, where a project keeps its own mark.
const USUAL = new Set([
  "", "app", "src/app", "public", "static", "assets", "src/assets", "resources", "res",
  "img", "images", "public/images", "public/img", "public/assets", "public/icons", "public/brand",
  "static/img", "static/images", "static/icons", "assets/images", "assets/img", "assets/icons",
  "assets/brand", "src/images", "src/img", "src/assets/images", ".github", "brand", "branding",
  "build", "src-tauri/icons", "icons",
]);

// A file name without its extension, lower-case -> [score, kind]. First match wins.
const NAMES = [
  [/^icon$/, 100, "icon"],
  [/^favicon$/, 90, "favicon"],
  [/^apple-(?:touch-)?icon(?:-precomposed)?(?:-\d+x\d+)?$/, 84, "touch"],
  [/^(?:app-?icon|icon-?(?:app|main|square))$/, 82, "icon"],
  [/^(?:android-chrome|icon|favicon|logo|apple-touch-icon)[-_]?\d{2,4}(?:x\d{2,4})?(?:@\dx)?$/, 80, "sized"],
  [/^(?:logo|logomark|logo-?mark|brandmark|brand-?mark|mark|symbol|emblem)$/, 70, "logo"],
  [/^ic_launcher(?:_round)?$/, 60, "launcher"],
  [/^mstile-\d+x\d+$/, 50, "sized"],
];

const squash = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// The largest pixel size a name states: "icon-512", "android-chrome-192x192", "logo192".
function statedSize(stem) {
  const sizes = [...stem.matchAll(/\d{2,4}/g)].map((m) => Number(m[0])).filter((n) => n >= 16 && n <= 2048);
  return sizes.length ? Math.max(...sizes) : 0;
}

function classify(stem, dirs, repo) {
  for (const [pattern, score, kind] of NAMES) if (pattern.test(stem)) return [score, kind];
  // Xcode: every PNG in AppIcon.appiconset is the app's icon at some size.
  if (dirs[dirs.length - 1]?.endsWith(".appiconset")) return [75, "sized"];
  // "acme-logo.png", "Acme_Icon.svg": a logo that carries the project's own name.
  const flat = squash(stem);
  const own = squash(repo ?? "");
  if (own.length >= 3 && flat.includes(own) && /logo|icon|mark|brand/.test(flat)) return [78, "logo"];
  return null;
}

// paths: files relative to the repo root, "/" separated.
// repo:  the project's name, to spot "acme-logo.png".
// under: where the space sits inside the repo ("apps/web"), "" at its root.
export function rank(paths, { repo = "", under = "", limit = 8 } = {}) {
  const here = under.replace(/^\/+|\/+$/g, "");
  const found = [];
  for (const path of paths) {
    const parts = path.split("/");
    const file = parts.pop();
    const dot = file.lastIndexOf(".");
    if (dot <= 0) continue;
    const ext = file.slice(dot + 1).toLowerCase();
    if (!(ext in EXT_BONUS)) continue;
    const dirs = parts.map((part) => part.toLowerCase());
    if (dirs.some((dir) => NEVER.has(dir))) continue;
    const stem = file.slice(0, dot).toLowerCase();
    const match = classify(stem, dirs, repo);
    if (!match) continue;
    const [base, kind] = match;
    if (kind === "logo" && dirs.some((dir) => OTHERS.has(dir))) continue;

    const dir = dirs.join("/");
    const root = ROOTS.exec(`${dir}/`)?.[0] ?? "";
    const inner = dir.slice(root.length).replace(/\/$/, "");
    let score = base + EXT_BONUS[ext];
    if (kind === "sized" || kind === "touch") score += Math.min(statedSize(stem), 512) / 64;
    if (USUAL.has(inner) || dirs[dirs.length - 1]?.endsWith(".appiconset")) score += 10;
    score -= 2 * dirs.length;
    if (/^(?:docs|website)\//.test(root)) score -= 6;
    if (here && (dir === here || dir.startsWith(`${here}/`))) score += 15;
    found.push({ path, score, kind, ext });
  }
  return found
    .sort((a, b) => b.score - a.score || a.path.length - b.path.length || (a.path < b.path ? -1 : 1))
    .slice(0, limit);
}

// The git pathspecs that list every file rank() could accept, and little else.
export const PATHSPECS = [
  "*icon*", "*logo*", "*mark.*", "symbol.*", "emblem.*", "ic_launcher*", "mstile-*", "android-chrome-*",
].map((glob) => `:(icase,glob)**/${glob}`);

// Folders worth listing when the project is not a git repo.
export const PROBE_DIRS = [...new Set(["", "web", "frontend", "client", "site", "app"].flatMap((root) =>
  ["", "app", "src/app", "public", "public/images", "static", "assets", "src/assets"].map((dir) =>
    [root, dir].filter(Boolean).join("/"))))];
