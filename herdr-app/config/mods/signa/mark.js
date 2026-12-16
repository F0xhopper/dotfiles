// How one mark is drawn: a project's logo, or two letters on the space's color.
// Signa's own dialog uses it; a sidebar that shows marks draws them the same way.

import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { monogramSize } from "./monogram.js";

// What sits behind a one-tone glyph that would vanish against the sidebar.
export const TILE = { light: "#f4f4f5", dark: "#1c1c1f" };

// The strong colors Herdr's sidebar puts under a letter, by the space's color name
// (shared "space.colors"), so the dialog and the sidebar show the same tile.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const HEX = /^#[0-9a-f]{6}$/i;

export const fillOf = (color) => (HEX.test(color ?? "") ? color : STRONG[color] ?? STRONG.ansi6);

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// mark: { letters, image?, tile? } as published in shared "signa".
// fill: the space's color, as a hex.  size: the tile's side in px.
export function markOf(mark, fill, size = 18) {
  const radius = Math.round(size * 0.28);
  if (mark?.image) {
    const picture = image(mark.image).size(size).rounded(radius).flex_none();
    if (!mark.tile) return picture;
    return div().size(size).flex_none().rounded(radius).bg(TILE[mark.tile] ?? TILE.light).child(picture);
  }
  const letters = mark?.letters ?? "?";
  // White on the strong colors; on a pale custom color, near-black reads better.
  const ink = HEX.test(fill) && !Object.values(STRONG).includes(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff";
  return h_flex().size(size).flex_none().rounded(radius).bg(fill)
    .items_center().justify_center()
    .text_size(monogramSize(letters, size)).font_bold().text_color(ink)
    .child(letters);
}
