// Signa's host work: where each space is, which file in that project is its logo,
// and a copy of it that Herdr can draw. The judging is in rank.js and inspect.js;
// this file only runs git, reads files and remembers.

import { exec, appHome, spaces, panes, shared, setShared } from "herdr";
import * as fs from "fs/promises";
import { rank, PATHSPECS, PROBE_DIRS } from "./rank.js";
import { inspect, blobId } from "./inspect.js";
import { monogram } from "./monogram.js";
import { STOCK } from "./defaults.js";

// Shared state, the whole contract with whatever draws the marks:
//   signa        { v: 1, marks: { [space id]: { letters, image?, tile? } } }
//                image: a path in the app home, for image(); tile: "light" | "dark",
//                the backing a one-tone glyph needs to be seen
//   signa.why    { [space id]: { key, text, pinned } }: what the chooser explains
//   signa.pins   { [project key]: { mode?: "image" | "letters", image?, tile?,
//                                   backing?: "light" | "dark" | "none" } }
//   signa.rescan a number: change it to make the service look again
export const MARKS = "signa";
export const WHY = "signa.why";
export const PINS = "signa.pins";
export const RESCAN = "signa.rescan";

// How long a project's answer is trusted before its files are read again.
export const FRESH_MS = 10 * 60 * 1000;
// Where copies live, inside the app home: image() draws only from there.
const FOLDER = "signa";
// Files read per project before giving up on it, and projects looked at together.
const TRIES = 6;
const AT_ONCE = 4;
const MAX_BYTES = 4 << 20;
// Raster images larger than this are shrunk: they are drawn at 18 to 28 px.
const BIG_PX = 256;
const BIG_BYTES = 256 << 10;
// Bump when inspect.js judges differently, so remembered verdicts are dropped.
const STORE = 2;

const slashes = (path) => path.replace(/\\/g, "/").replace(/\/+$/, "");
const base = (path) => slashes(path).split("/").pop() ?? "";
// A path a mod may not read throws at the call, before there is a promise to
// catch on, so every fs call that can meet one goes through here.
async function quiet(work, otherwise) {
  try {
    return await work();
  } catch {
    return otherwise;
  }
}
const inHome = (path) => quiet(() => fs.exists(`${appHome()}/${path}`), false);

async function pool(items, worker) {
  let next = 0;
  const run = async () => {
    while (next < items.length) await worker(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, run));
}

// A space is where its first pane is now, else where it was made: the rule Herdr
// uses for a space's name, so the logo and the name always agree.
export function folders(allSpaces, allPanes) {
  const spaceOf = new Map();
  for (const space of allSpaces) for (const tab of space.tabs ?? []) spaceOf.set(tab.id, space.id);
  const out = new Map();
  for (const pane of allPanes) {
    const id = spaceOf.get(pane.tab);
    if (id && pane.cwd && !out.has(id)) out.set(id, pane.cwd);
  }
  for (const space of allSpaces) if (!out.has(space.id) && space.folder) out.set(space.id, space.folder);
  return out;
}

// What the marks depend on. When this changes, they may have too.
export function signature() {
  const sp = spaces();
  const where = folders(sp, panes());
  return JSON.stringify([sp.map((s) => [s.id, s.name, s.machine ?? null, where.get(s.id) ?? ""]), shared(PINS) ?? {}, shared(RESCAN) ?? 0]);
}

export class Finder {
  // store: { get(), set(value) } for what should outlive a restart.
  constructor(store) {
    this.store = store;
    const kept = store?.get();
    const usable = kept?.v === STORE ? kept : {};
    this.seen = usable.seen ?? {}; // file id -> the projects it was found in: [{ dir, origin }]
    this.files = usable.files ?? {}; // file id -> { image, tile } | { no }
    this.places = new Map(); // folder -> its project
    this.answers = new Map(); // project key -> { at, result }
    this.sips = true;
  }

  save() {
    this.store?.set({ v: STORE, seen: this.seen, files: this.files });
  }

  shared(id) {
    return (this.seen[id]?.length ?? 0) > 1;
  }

  // A folder's project: its git checkout if it has one, else the folder itself.
  // `key` names what a mark belongs to: the repo (shared by its worktrees), plus
  // the sub-folder when the space sits in one. `dir` and `origin` say whose files
  // these are: two clones of one project share an origin, and count as one.
  async place(cwd) {
    const known = this.places.get(cwd);
    if (known) return known;
    const here = slashes(cwd);
    let found = { key: here, dir: here, origin: "", root: here, under: "", name: base(here), git: false };
    try {
      const r = await exec("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { timeout: 8000 });
      const [top, common] = r.stdout.trim().split("\n").map(slashes);
      if (r.code === 0 && top && common) {
        const under = here.startsWith(`${top}/`) ? here.slice(top.length + 1) : "";
        const origin = await exec("git", ["-C", cwd, "config", "--get", "remote.origin.url"], { timeout: 8000 }).catch(() => null);
        const name = common.endsWith("/.git") ? base(common.slice(0, -5)) : base(common).replace(/\.git$/, "");
        found = { key: under ? `${common}:${under}` : common, dir: common, origin: origin?.stdout.trim() ?? "", root: top, under, name: name || base(top), git: true };
      }
    } catch {
      // No git, or not a repository: the folder stands for itself.
    }
    this.places.set(cwd, found);
    return found;
  }

  // Every file in the project that could be its logo, by name.
  async list(place) {
    if (place.git) {
      try {
        const r = await exec("git", ["-c", "core.quotepath=off", "-C", place.root, "ls-files", "--cached", "--others", "--exclude-standard", "--", ...PATHSPECS], { timeout: 20000 });
        if (r.code === 0) return r.stdout.split("\n").filter(Boolean);
      } catch {
        // Fall through to the folders worth a look.
      }
    }
    const out = [];
    for (const dir of PROBE_DIRS) {
      const names = await quiet(() => fs.readdir(dir ? `${place.root}/${dir}` : place.root), []);
      for (const name of names) out.push(dir ? `${dir}/${name}` : name);
    }
    return out;
  }

  // Notes that this project holds the file. The same folder is always the same
  // project, and so is the same origin in another folder.
  note(id, place) {
    const owners = (this.seen[id] ??= []);
    const here = owners.find((owner) => owner.dir === place.dir);
    if (here) here.origin = place.origin;
    else if (!(place.origin && owners.some((owner) => owner.origin === place.origin)) && owners.length < 3) owners.push({ dir: place.dir, origin: place.origin });
  }

  // Forgets projects that are gone, so a logo stops counting as shared once the
  // other project holding it has been deleted or moved.
  async prune() {
    for (const [id, owners] of Object.entries(this.seen)) {
      const kept = [];
      for (const owner of owners) if (await quiet(() => fs.exists(owner.dir), true)) kept.push(owner);
      if (kept.length) this.seen[id] = kept;
      else delete this.seen[id];
    }
  }

  // The best few candidates, read and identified: { list, unread }. Also notes
  // which project each file was seen in, so a file that projects share can be
  // told from a project's own.
  async gather(place) {
    const list = [];
    let unread = 0;
    for (const candidate of rank(await this.list(place), { repo: place.name, under: place.under }).slice(0, TRIES)) {
      const path = `${place.root}/${candidate.path}`;
      const bytes = await quiet(() => fs.readFile(path), null);
      if (!bytes) unread++;
      if (!bytes?.length || bytes.length > MAX_BYTES) continue;
      const id = blobId(bytes);
      this.note(id, place);
      list.push({ path, shown: candidate.path, bytes, id });
    }
    return { list, unread };
  }

  // A copy of the image in the app home, sized for a tile: { image, tile } or { no: why }.
  async prepare(bytes, id, path) {
    const kept = this.files[id];
    if (kept?.no) return kept;
    if (kept && (await inHome(kept.image))) return kept;
    let info = inspect(bytes);
    const reject = (no) => (this.files[id] = { no });
    if (!info.kind) return reject("not an image Herdr draws");
    if (!info.square) return reject("not square");
    if (info.blank) return reject("blank");
    if (info.w && Math.max(info.w, info.h) < 16) return reject("too small");

    await fs.mkdir(`${appHome()}/${FOLDER}`, { recursive: true });
    const raster = info.kind !== "svg" && info.kind !== "ico";
    const shrink = raster && (info.kind !== "png" || Math.max(info.w, info.h) > BIG_PX || bytes.length > BIG_BYTES);
    let image = `${FOLDER}/${id.slice(0, 16)}.${info.kind}`;
    let written = false;
    if (shrink && this.sips) {
      // macOS: a small PNG. Elsewhere there is no sips and the file is used as it is.
      const small = `${FOLDER}/${id.slice(0, 16)}.png`;
      try {
        const r = await exec("sips", ["-s", "format", "png", "-Z", "128", path, "--out", `${appHome()}/${small}`], { timeout: 20000 });
        const made = r.code === 0 ? await quiet(() => fs.readFile(`${appHome()}/${small}`), null) : null;
        const again = made?.length ? inspect(made) : null;
        if (again?.kind) {
          if (again.blank) return reject("blank");
          image = small;
          written = true;
          info = again;
        }
      } catch {
        this.sips = false;
      }
    }
    if (!written) await fs.writeFile(`${appHome()}/${image}`, bytes);
    return (this.files[id] = { image, tile: info.tile });
  }

  // One project's own logo, given what gather() has seen across every project.
  async choose({ list, unread }) {
    let lost = null;
    for (const { path, shown, bytes, id } of list) {
      if (STOCK.has(id)) {
        lost ??= `only the stock ${STOCK.get(id)} icon`;
        continue;
      }
      if (this.shared(id)) {
        lost ??= "its icon is in another project too";
        continue;
      }
      const made = await this.prepare(bytes, id, path).catch((e) => ({ no: `unreadable (${e})` }));
      if (made.no) lost ??= `${shown} is ${made.no}`;
      else return { image: made.image, tile: made.tile, text: shown, id };
    }
    // Mods read inside the home folder only: a project elsewhere can be listed, not read.
    return { text: `Letters: ${lost ?? (unread ? "Herdr mods can't read this folder" : "no icon in the project")}` };
  }

  // Deletes copies that no mark or pin uses any more.
  async tidy(marks, pins) {
    const used = new Set([...Object.values(marks), ...Object.values(pins)].map((entry) => entry.image).filter(Boolean));
    for (const name of await quiet(() => fs.readdir(`${appHome()}/${FOLDER}`), [])) {
      if (!used.has(`${FOLDER}/${name}`)) await quiet(() => fs.unlink(`${appHome()}/${FOLDER}/${name}`));
    }
    for (const [id, file] of Object.entries(this.files)) if (file.image && !used.has(file.image)) delete this.files[id];
  }

  // Looks at every space and publishes its mark. Local spaces only: a remote
  // space's files are on another machine, so it gets letters.
  // force: read every project again, not only the new and the stale.
  async sweep(force = false) {
    if (force) {
      this.places.clear();
      await this.prune();
    }
    const sp = spaces();
    const where = folders(sp, panes());
    const pins = shared(PINS) ?? {};
    const placed = new Map(); // space id -> its project
    await pool(sp.filter((s) => !s.machine && where.get(s.id)), async (space) => {
      placed.set(space.id, await this.place(where.get(space.id)));
    });
    const projects = new Map(); // project key -> { place, found }
    for (const place of placed.values()) if (!projects.has(place.key)) projects.set(place.key, { place });

    // A pin settles a project's mark without reading it, if its image is still there.
    const settled = new Map();
    for (const { place } of projects.values()) {
      const pin = pins[place.key];
      if (pin?.mode === "letters" || (pin?.mode === "image" && pin.image && (await inHome(pin.image)))) settled.set(place.key, pin);
    }

    // Read every project that needs it before choosing for any, so a file found
    // in two projects is known to be shared when the first of them is decided.
    const open = [...projects.values()].filter((p) => !settled.has(p.place.key));
    const now = Date.now();
    const trusted = (p) => {
      const answer = this.answers.get(p.place.key);
      return !force && answer && now - answer.at < FRESH_MS && !(answer.result.id && this.shared(answer.result.id));
    };
    const read = async (p) => {
      p.found = await this.gather(p.place).catch(() => ({ list: [], unread: 0 }));
    };
    const first = open.filter((p) => !trusted(p));
    await pool(first, read);
    // Reading those may have shown that a file trusted until now is shared.
    const second = open.filter((p) => !first.includes(p) && !trusted(p));
    await pool(second, read);
    await pool([...first, ...second], async (p) => {
      this.answers.set(p.place.key, { at: now, result: await this.choose(p.found) });
      p.found = null;
    });

    const marks = {};
    const why = {};
    for (const space of sp) {
      const mark = { letters: monogram(space.name) };
      const place = placed.get(space.id);
      if (!place) {
        marks[space.id] = mark;
        why[space.id] = { key: null, text: space.machine ? "Letters: on another machine" : "Letters: no folder", pinned: false };
        continue;
      }
      const pin = settled.get(place.key);
      const found = this.answers.get(place.key)?.result;
      let text = found?.text ?? "";
      if (pin?.mode === "letters") text = "Letters: your choice";
      else if (pin?.mode === "image") {
        mark.image = pin.image;
        if (pin.tile) mark.tile = pin.tile;
        text = "Your image";
      } else if (found?.image) {
        mark.image = found.image;
        if (found.tile) mark.tile = found.tile;
      }
      // The backing can be set by hand whichever image shows: "none" removes it.
      const backing = pins[place.key]?.backing;
      if (mark.image && backing === "none") delete mark.tile;
      else if (mark.image && backing) mark.tile = backing;
      marks[space.id] = mark;
      why[space.id] = { key: place.key, text, pinned: Boolean(pin) };
    }

    if (force) await this.tidy(marks, pins);
    this.save();
    // setShared redraws every mod, so only real changes are published.
    const next = { v: 1, marks };
    if (JSON.stringify(next) !== JSON.stringify(shared(MARKS))) setShared(MARKS, next);
    if (JSON.stringify(why) !== JSON.stringify(shared(WHY))) setShared(WHY, why);
  }
}
