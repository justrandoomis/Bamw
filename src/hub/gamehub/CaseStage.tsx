import { Suspense, useCallback, useEffect, useState } from "react";
import SafeBoundary from "@/components/SafeBoundary";
import { cn } from "@/hub/utils/cn";
import { cdnImage } from "@/lib/img";
import { lazyWithRetry } from "@/lib/lazyRetry";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import type { GameCase3DProps } from "./GameCase3D";

/**
 * What occupies the product hero's product slot: the interactive 3D case, or a
 * photograph of the box.
 *
 * ## The rule
 *
 * **The 3D case is shown only when the product has a real 3D Texture Source** —
 * a complete printed wrap (back + spine + front). Anything else shows the Front
 * Box Cover as a plain static image instead.
 *
 * This replaces a fallback that composed a sleeve out of the front cover and
 * painted it onto the model, generating a spine and a back that do not exist.
 * A fabricated wrap is a worse answer than a photograph of the real box, so the
 * composing path is no longer reachable from the storefront.
 *
 * ## Why a grey case used to appear
 *
 * The stage revealed the WebGL layer on a **600ms timer**, unconditionally, and
 * `SwitchBox3D` called `onReady` as soon as the glTF scene existed — before any
 * artwork had been composited onto it. So at 600ms the static image faded out
 * and an untextured model faded in, and if the texture never arrived it simply
 * stayed that way: a grey box, forever, in production.
 *
 * Readiness now means *textured*. The static cover holds the slot until the
 * model reports that artwork is actually on it, and if that never happens the
 * cover simply stays — which is the correct picture, not a degraded one.
 */

const CaseStageWebGL = lazyWithRetry(() => import("./CaseStageWebGL"));

function hasWebGL(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl = window.WebGL2RenderingContext && canvas.getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

/** A URL we are willing to hand to a texture loader or an `<img>`. */
function isUsableUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const url = value.trim();
  if (url.length < 3) return false;
  if (/^(?:undefined$|null$|\[object)/i.test(url)) return false;
  return /^(?:https?:\/\/|\/|data:image\/)/i.test(url);
}

export function CaseStage({ className, ...rest }: GameCase3DProps & { className?: string }) {
  /*
    There is no client-side trim measurement here any more.

    It downloaded the cover at full size on every product page and canvas-read
    it to produce a crop rectangle that reached `SwitchBox3D` — which does not
    read `coverTrim` at all. So it was a whole extra full-resolution image on
    the wire, per product view, feeding nothing.

    The margin around a box cover is now removed in the image pipeline instead
    (`cdnImage(..., { trim: true })`), which is both correct in the first
    painted frame and cheaper: the trimmed pixels are never downloaded.
  */
  const caseProps: GameCase3DProps = { ...rest };

  /*
    The only thing that earns a 3D case. `coverTextureUrl` is the product's
    3D Texture Source; `sleeve.url` is a wrap resolved from the retail game
    code. Both are complete back+spine+front artwork. The front box cover is
    deliberately not in this list.
  */
  const wrapUrl = isUsableUrl(caseProps.coverTextureUrl)
    ? caseProps.coverTextureUrl
    : isUsableUrl(caseProps.sleeve?.url)
      ? caseProps.sleeve?.url
      : undefined;

  const [textured, setTextured] = useState(false);
  const [webglReady, setWebglReady] = useState(false);
  const [hasError, setHasError] = useState(false);

  const isReduced = useReducedMotion();
  const [coverFailed, setCoverFailed] = useState(false);
  const [panelFailed, setPanelFailed] = useState(false);

  useEffect(() => {
    if (wrapUrl && !isReduced) setWebglReady(hasWebGL());
  }, [wrapUrl, isReduced]);

  // Reset when the product changes, so a new game never inherits the previous
  // one's "already textured" state.
  useEffect(() => {
    setTextured(false);
    setHasError(false);
    setPanelFailed(false);
    setCoverFailed(false);
  }, [wrapUrl, caseProps.coverUrl]);

  const handleTextured = useCallback(() => setTextured(true), []);

  const handleFailed = useCallback(() => setHasError(true), []);

  /**
   * The static stand-in: the Front Box Cover, shown at its natural aspect.
   *
   * `contain` rather than `cover`, and no plate behind it — a photograph of a
   * box cropped to fill a fixed frame loses its edges, and a black backing turns
   * a missing model into something that looks broken instead of something that
   * looks like a product photo.
   *
   * `trim` matters here more than anywhere: `contain` faithfully reproduces
   * whatever field surrounds the box in the file, which is how a Front Box
   * Cover ended up as a small packshot adrift in white in the middle of the
   * hero. The pipeline removes that margin from the bytes, so `contain` frames
   * the box itself.
   */
  const StaticCover = () => {
    const source = isUsableUrl(caseProps.coverUrl) ? caseProps.coverUrl : undefined;
    if (!source || coverFailed) {
      // A verified printed insert has a 588 × 951 front at its right edge.
      // CSS displays that panel without loading a canvas or a second file.
      if (wrapUrl?.startsWith("/game-details/sleeves/") && !panelFailed) {
        return (
          <div
            className="relative h-[80%] max-w-[92%] overflow-hidden rounded-md drop-shadow-2xl"
            style={{ aspectRatio: "588 / 951" }}
          >
            <img
              src={cdnImage(wrapUrl, { width: 1236, quality: 90 })}
              width={1236}
              height={951}
              alt={caseProps.title || "Game Cover"}
              onError={() => setPanelFailed(true)}
              className="absolute inset-y-0 right-0 h-full max-w-none"
              style={{ width: (1236 / 588) * 100 + "%" }}
            />
          </div>
        );
      }
      return (
        <div className="flex aspect-[5/8] h-[72%] max-w-full flex-col items-center justify-center rounded-xl border border-white/10 bg-black/70 p-4 text-center shadow-xl">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-nin/20 text-sm font-black text-nin">
            {caseProps.isSwitch2 ? "NS2" : "NS"}
          </div>
          <span className="line-clamp-2 text-xs font-bold text-white/90">{caseProps.title}</span>
        </div>
      );
    }
    return (
      <img
        src={cdnImage(source, { width: 800, trim: true })}
        alt={caseProps.title || "Game Cover"}
        loading="eager"
        decoding="async"
        width={480}
        height={768}
        onError={() => setCoverFailed(true)}
        className="h-[80%] w-auto max-w-[92%] object-contain drop-shadow-2xl"
      />
    );
  };

  // No wrap artwork, no WebGL, reduced motion, or the model failed: the box
  // photograph is the whole answer. Nothing 3D is downloaded in this branch.
  const show3D = Boolean(wrapUrl) && webglReady && !hasError && !isReduced;

  const stageClass = cn("relative flex size-full items-center justify-center", className);
  if (!show3D) {
    return (
      <div className={stageClass}>
        <StaticCover />
      </div>
    );
  }

  return (
    <div className={stageClass}>
      {/* Keep the cover in place until a textured frame can replace it. */}
      {!textured && <StaticCover />}
      <div
        inert={!textured}
        className={cn(
          "absolute inset-0 transition-opacity duration-300",
          textured ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <SafeBoundary
          onError={(err) => {
            console.error("[3D] case stage failed, falling back to the box cover:", err);
            setHasError(true);
          }}
        >
          <Suspense fallback={null}>
            <CaseStageWebGL
              {...caseProps}
              wrapUrl={wrapUrl as string}
              onTextured={handleTextured}
              onFailed={handleFailed}
            />
          </Suspense>
        </SafeBoundary>
      </div>
    </div>
  );
}
