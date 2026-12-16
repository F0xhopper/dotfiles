// Two letters for a space with no logo of its own. Pure: no Herdr imports.
//
//   two or more words   their initials             "acme-web"  -> "AW"
//   one word            its first two letters      "acme"      -> "Ac"
//
// The lower-case second letter tells a prefix from a pair of initials. The result
// depends on the name alone, so a space keeps its letters whatever else is open.

// Words: split on anything that is not a letter or digit, and at camelCase humps.
// An apostrophe joins: "Sam's notes" is two words, not three.
export function words(name) {
  return String(name ?? "")
    .replace(/['\u2019]/g, "")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function monogram(name) {
  let list = words(name);
  if (list.length > 1 && list[0].toLowerCase() === "the") list = list.slice(1);
  if (list.length === 0) return [...String(name ?? "").trim()][0] ?? "?";
  const [first, second] = list.map((word) => [...word]);
  if (second) return (first[0] + second[0]).toUpperCase();
  if (first.length === 1) return first[0].toUpperCase();
  // An acronym stays as written: "CV" is not "Cv".
  const acronym = list[0] === list[0].toUpperCase() && list[0] !== list[0].toLowerCase();
  return first[0].toUpperCase() + (acronym ? first[1] : first[1].toLowerCase());
}

// The text size that fits two letters in a square tile `size` px wide.
// Two wide capitals ("WM") need a point less than the rest.
export function monogramSize(letters, size = 18) {
  const chars = [...letters];
  if (chars.length < 2) return size * 0.58;
  return size * (chars.every((c) => /[MW]/.test(c)) ? 0.44 : 0.5);
}
