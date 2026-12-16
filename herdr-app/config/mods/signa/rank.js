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
  "playground", "playgrounds", "sandbox", "sandboxes", "benchmark", "benchmarks",
  "stories", ".storybook", "tmp", "temp", ".cache", "cache", "archive", "backup", "old", "legacy",
  "site-packages", "venv", ".venv", "target", "pods", "carthage", "deriveddata",
]);

// Folders that hold other people's logos: a file called "logo" there is not ours.
const OTHERS = new Set([
  "data", "content", "contents", "uploads", "upload", "media", "clients", "client-logos",
  "customers", "partners", "sponsors", "brands", "testimonials", "portfolio",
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

// Folders a project keeps its own identity in: a file there that carries the
// project's name is its logo, whatever else the name says.
const BRAND = new Set(["logo", "logos", "brand", "branding"]);

// Folders that hold one icon at several sizes: Android densities, "48x48", "@2x".
const SIZES = /(?:^|[-_.@])(?:(?:x{0,3}h|[lm]|tv|no|any)dpi(?:-v\d+)?|\d+x\d+|\d+(?:px|w)?|\dx|scalable)$/;

// How many sibling folders must hold the same name before it is taken for a set
// of other things' icons (integrations, plugins, sample apps).
const SET = 3;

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
// "favicon" as a word anywhere in the name: "favicon-dark", "5f3a_Favicon-9c1e".
const FAVICON = /(?:^|[^a-z])favicon(?:[^a-z]|$)/;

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
  // Linux desktops: "hicolor/<size>/apps/<app id>.svg" is the app's icon.
  if (dirs[dirs.length - 1] === "apps" && dirs.includes("hicolor")) return [75, "launcher"];
  // "acme-logo.png", "Acme_Icon.svg": a logo that carries the project's own name.
  const flat = squash(stem);
  const own = squash(repo ?? "");
  if (own.length >= 3 && flat.includes(own)) {
    if (/logo|icon|mark|brand/.test(flat)) return [78, "logo"];
    // "logo/acme-term.svg", "branding/acme.png": named for the project, kept with its identity.
    if (dirs.some((dir) => BRAND.has(dir))) return [74, "logo"];
  }
  if (FAVICON.test(stem)) return [76, "favicon"];
  return null;
}

// The same name in three or more sibling folders of one project is a set of
// other things' icons, not the project's own: "integrations/*/icon.svg". Folders
// that differ only by size hold one icon. A conventional folder is never part of
// a set, nor is the folder the space sits in.
function sets(found) {
  const groups = new Map(); // the path with one folder left open -> [candidate, that folder]
  for (const item of found) {
    if (item.usual) continue;
    const parts = item.inner.split("/");
    parts.forEach((part, at) => {
      const open = parts.map((name, i) => (i === at ? "*" : name)).join("/");
      const key = `${item.root}${open}/${item.stem}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push([item, part]);
    });
  }
  const out = new Set();
  for (const members of groups.values()) {
    if (members.length < SET || members.every(([, part]) => SIZES.test(part))) continue;
    for (const [item] of members) if (!item.near) out.add(item);
  }
  return out;
}

// paths: files relative to the repo root, "/" separated.
// repo:  the project's name, to spot "acme-logo.png".
// under: where the space sits inside the repo ("apps/web"), "" at its root.
export function rank(paths, { repo = "", under = "", limit = 8 } = {}) {
  const here = under.replace(/^\/+|\/+$/g, "").toLowerCase();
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
    const usual = USUAL.has(inner) || Boolean(dirs[dirs.length - 1]?.endsWith(".appiconset"));
    const near = Boolean(here) && (dir === here || dir.startsWith(`${here}/`));
    let score = base + EXT_BONUS[ext];
    if (kind === "sized" || kind === "touch") score += Math.min(statedSize(stem), 512) / 64;
    if (usual) score += 10;
    score -= 2 * dirs.length;
    if (/^(?:docs|website)\//.test(root)) score -= 6;
    if (near) score += 15;
    found.push({ path, score, kind, ext, stem, root, inner, usual, near });
  }
  const set = sets(found);
  return found
    .filter((item) => !set.has(item))
    .sort((a, b) => b.score - a.score || a.path.length - b.path.length || (a.path < b.path ? -1 : 1))
    .slice(0, limit)
    .map(({ path, score, kind, ext }) => ({ path, score, kind, ext }));
}

// The git pathspecs that list every file rank() could accept, and little else.
export const PATHSPECS = [
  "*icon*", "*logo*", "*mark.*", "symbol.*", "emblem.*", "ic_launcher*", "mstile-*", "android-chrome-*",
  "logo/**", "logos/**", "brand/**", "branding/**", "hicolor/**",
].map((glob) => `:(icase,glob)**/${glob}`);

// Folders worth listing when the project is not a git repo.
export const PROBE_DIRS = [...new Set(["", "web", "frontend", "client", "site", "app"].flatMap((root) =>
  ["", "app", "src/app", "public", "public/images", "static", "assets", "src/assets"].map((dir) =>
    [root, dir].filter(Boolean).join("/"))))];
