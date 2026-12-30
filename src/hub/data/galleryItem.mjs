/**
 * Publisher pages include artwork and page decorations in the same carousels.
 * Run exclusions before classification, including for previously tagged rows.
 */
export function galleryItem(item) {
  if (!item || typeof item.url !== "string") return [item];
  if (item.alt || item.altEn) return [item];
  const path = item.url.split(/[?#]/)[0].toLowerCase();
  const name = path.split("/").pop() || "";
  const width = Number(item.width);
  const height = Number(item.height);
  if (
    width &&
    height &&
    (width < 230 || height < 140 || width / height > 4.2 || height / width > 3)
  )
    return [];
  if (/\/(?:10_share_images|11_square_images|05_packshots)\//.test(path)) return [];
  if (
    /(?:^|[_-])(?:logo|banner|btn|header|footer|button|icon|arrow|divider|bg[a-z]*|background|spacer|badge|rating|pegi|eshop|frame|howtobuy|downloaddemo|preorder)(?:[0-9._-]|$)/.test(
      name,
    )
  )
    return [];
  if (!item.category) return [{ ...item, category: "screenshot" }];
  if (item.category !== "art") return [item];
  if (/(?:^|[_-])(?:scr(?:een(?:shot)?)?|screenshot|shot)(?:[0-9._-]|$)/.test(name))
    return [{ ...item, category: "screenshot" }];
  if (/(?:^|[_-])(?:char(?:acter)?s?|riders?|hero)(?:[0-9._-]|$)/.test(name) && width >= 240)
    return [{ ...item, category: "characters" }];
  return [item];
}
