import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { currentLang, useI18n } from "@/i18n";

/*
  The root route sets the reader's language from the cookie with setState
  before anything renders. A component reading it through the hook must see
  that language in the server HTML, or an English reader gets Arabic HTML,
  English in the browser's first render, and React's #418.
*/
function Probe() {
  const lang = useI18n((s) => s.lang);
  return createElement("span", null, `${lang}|${currentLang()}`);
}

describe("the server speaks the reader's language", () => {
  afterEach(() => useI18n.setState({ lang: "ar" }));

  it("renders the language the root set, through the hook and through currentLang()", () => {
    useI18n.setState({ lang: "en" });
    expect(renderToString(createElement(Probe))).toContain("en|en");
  });

  it("still renders Arabic for an Arabic reader", () => {
    useI18n.setState({ lang: "ar" });
    expect(renderToString(createElement(Probe))).toContain("ar|ar");
  });
});
