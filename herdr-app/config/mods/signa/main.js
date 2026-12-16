// Signa: every space shows its project's own logo, or two letters when it has none.
//
// One mod, two jobs, told apart by props:
//   { role: "service" }  draws nothing. It lives in the layout as an empty floating
//                        block, finds each space's mark and publishes them all in
//                        shared "signa" for the sidebar to draw.
//   opened as an overlay the chooser: every space with its mark and why it got it,
//                        and a way to pick an image, force letters or go back to auto.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, theme, props, shared, setShared, checking, window as appWindow, pickFiles, notify, closeOverlay } from "herdr";
import * as fs from "fs/promises";
import { Finder, signature, MARKS, WHY, PINS, RESCAN, FRESH_MS } from "./resolve.js";
import { blobId } from "./inspect.js";
import { monogram } from "./monogram.js";
import { markOf, fillOf } from "./mark.js";

const BACKINGS = [undefined, "light", "dark", "none"];
const BACKING_LABEL = { undefined: "auto", light: "light", dark: "dark", none: "none" };

// What should outlive a restart: which files were seen where, and which were refused.
const store = {
  get() {
    try {
      return JSON.parse(localStorage.getItem("state") ?? "null");
    } catch {
      return null;
    }
  },
  set(value) {
    localStorage.setItem("state", JSON.stringify(value));
  },
};

export default class Signa extends View {
  init(_props, cx) {
    this.service = props()?.role === "service";
    if (!this.service) {
      this.finder = new Finder(null);
      return;
    }
    this.finder = new Finder(store);
    this.want = "";
    this.done = null;
    this.token = shared(RESCAN) ?? 0;
    this.busy = false;
    if (checking()) return;
    // render() notes what the marks depend on; this only compares two strings.
    cx.timer.every(1000, (cx) => this.look(cx, false));
    // Files change outside Herdr too: read them again now and then, while shown.
    cx.timer.every(FRESH_MS, (cx) => appWindow()?.visible !== false && this.look(cx, true));
  }

  look(cx, force) {
    if (this.busy) return;
    const want = this.want;
    const token = shared(RESCAN) ?? 0;
    // The first look after a start reads everything, as "Look again" does.
    const again = force || token !== this.token || this.done === null;
    if (!again && want === this.done) return;
    this.busy = true;
    cx.spawn(async () => {
      try {
        await this.finder.sweep(again);
      } catch (e) {
        console.warn(`signa: ${e}`);
      }
      this.done = want;
      this.token = token;
      this.busy = false;
    });
  }

  render() {
    if (this.service) {
      this.want = signature();
      return div();
    }
    return this.chooser(theme());
  }

  // ---- the chooser ---------------------------------------------------------------

  pin(key, change) {
    const pins = { ...(shared(PINS) ?? {}) };
    if (change === null) delete pins[key];
    else {
      const next = { ...pins[key], ...change };
      for (const name of Object.keys(next)) if (next[name] === undefined) delete next[name];
      if (Object.keys(next).length) pins[key] = next;
      else delete pins[key];
    }
    setShared(PINS, pins);
  }

  pickImage(key, cx) {
    cx.spawn(async (cx) => {
      const picked = await pickFiles({ prompt: "Use as logo" }).catch(() => null);
      if (!picked?.[0]) return;
      let made;
      try {
        const bytes = await fs.readFile(picked[0]);
        made = await this.finder.prepare(bytes, blobId(bytes), picked[0]);
      } catch {
        made = { no: "outside your home folder, which mods can't read" };
      }
      if (made.no) notify({ title: "Signa can't use that image", body: `It is ${made.no}.`, level: "warning" });
      else this.pin(key, { mode: "image", image: made.image, tile: made.tile ?? undefined, backing: undefined });
      cx.notify();
    });
  }

  button(t, id, label, action, tip) {
    return h_flex().id(id).h(24).px(9).flex_none().items_center().rounded(6)
      .border_1().border_color(t.border).text_size(11.5).text_color(t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click(action).child(label);
  }

  row(t, space, mark, why, pins) {
    const key = why?.key;
    const pin = key ? pins[key] : undefined;
    const fill = fillOf(shared("space.colors")?.[space.id]);
    const shown = mark ?? { letters: monogram(space.name) };
    const backing = BACKINGS[(BACKINGS.indexOf(pin?.backing) + 1) % BACKINGS.length];
    return h_flex().id(`signa-${space.id}`).h(54).flex_none().px(18).gap(12).items_center()
      .border_b(1).border_color(t.border)
      .child(markOf(shown, fill, 28))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_color(t.foreground).child(space.name))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(why?.text || "Waiting for Signa to look")))
      .when(Boolean(key), (el) => el
        .when(Boolean(shown.image), (el) => el.child(this.button(t, `back-${space.id}`, `Backing: ${BACKING_LABEL[pin?.backing]}`,
          () => this.pin(key, { backing }), "What sits behind the logo: auto, a light or dark tile, or nothing")))
        .child(this.button(t, `image-${space.id}`, "Image…", (_e, cx) => this.pickImage(key, cx), "Choose your own image for this project"))
        .when(pin?.mode !== "letters", (el) => el.child(this.button(t, `letters-${space.id}`, "Letters",
          () => this.pin(key, { mode: "letters", image: undefined, tile: undefined, backing: undefined }), "Show letters even if a logo is found")))
        .when(Boolean(pin), (el) => el.child(this.button(t, `auto-${space.id}`, "Auto", () => this.pin(key, null), "Forget your choice and let Signa decide"))));
  }

  chooser(t) {
    const list = spaces();
    const marks = shared(MARKS)?.marks;
    const why = shared(WHY) ?? {};
    const pins = shared(PINS) ?? {};
    const logos = list.filter((space) => marks?.[space.id]?.image).length;
    const summary = marks
      ? `${list.length} ${list.length === 1 ? "space" : "spaces"} · ${logos} with a logo · ${list.length - logos} with letters`
      : "Signa isn't in this layout yet, so nothing is looking for logos. RECIPE.md says how to add it.";
    return v_flex().id("signa").size_full().min_h(0).rounded(8).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().h(50).flex_none().px(18).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(15).font_semibold().child("Signa"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child("Each space's own logo, or two letters"))
        .child(h_flex().id("signa-close").h(22).px(7).items_center().rounded(5).text_size(11).text_color(t.dim)
          .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => closeOverlay(props()?.overlay)).child("Esc")))
      .child(v_flex().id("signa-list").flex_1().min_h(0).overflow_y_scrollbar()
        .children(list.map((space) => this.row(t, space, marks?.[space.id], why[space.id], pins))))
      .child(h_flex().h(46).flex_none().px(18).gap(10).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(summary))
        .child(this.button(t, "signa-rescan", "Look again", () => setShared(RESCAN, Date.now()), "Read every project's files again")));
  }
}
