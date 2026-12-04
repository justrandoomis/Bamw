import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { StartClient } from "@tanstack/react-start/client";

import { ensureLanguageAssets } from "./i18n";
import { readPrefs } from "./lib/prefs";

/*
  The browser entry: TanStack Start's default, plus the visitor's language
  pack before hydration.

  The root route's loader fetches the pack, but on a first visit the browser
  hydrates with the loader data the server sent and never runs that loader, so
  an English, Kurdish or Turkish reader hydrated with an empty table: every
  `tr()` fell back to its Arabic key. The server had drawn the page in the
  reader's language, so React met different text (#418) and redrew the page,
  in Arabic. Arabic needs no pack and resolves at once; for everyone else this
  is the one request the loader was meant to make, made before the first render
  instead of never.
*/
void ensureLanguageAssets(readPrefs().lang).finally(() => {
  startTransition(() => {
    hydrateRoot(
      document,
      <StrictMode>
        <StartClient />
      </StrictMode>,
    );
  });
});
