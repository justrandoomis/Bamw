import { useRef } from "react";
import { FlipHorizontal2, Minus, Plus, Rotate3D, RotateCcw } from "lucide-react";
import { useI18n } from "@/hub/i18n";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { SwitchBox3D, type SwitchBox3DHandle } from "@/SwitchBox3D";
import { cdnImage } from "@/lib/img";
import type { GameCase3DProps } from "./GameCase3D";

/**
 * The WebGL half of the case stage, with touch/mouse rotation and zoom.
 *
 * It is only ever mounted when a real **3D Texture Source** exists — the
 * complete printed wrap of back + spine + front. `CaseStage` makes that
 * decision and passes the artwork in as `wrapUrl`, so there is no fallback
 * chain here and no way for a front-only cover to reach the model. A product
 * without a wrap never loads this component at all, which also means it never
 * downloads three.js.
 *
 * `onTextured` fires when the artwork is actually on the mesh. That is what
 * reveals the canvas; before it, the stage is still showing the box photograph.
 * The distinction matters because `useGLTF` resolving only means the *geometry*
 * arrived — treating that as "ready" is what used to put an untextured grey
 * case on screen.
 */
export default function CaseStageWebGL({
  wrapUrl,
  onTextured,
  onFailed,
  ...caseProps
}: GameCase3DProps & {
  /** The full case wrap. Required — this component has no other artwork source. */
  wrapUrl: string;
  onTextured: () => void;
  onFailed: () => void;
}) {
  const controllerRef = useRef<SwitchBox3DHandle | null>(null);
  const { t } = useI18n();
  const controls = [
    { Icon: FlipHorizontal2, label: t("media.flipCase"), action: "flip" },
    { Icon: Plus, label: t("media.zoomIn"), action: "zoomIn" },
    { Icon: Minus, label: t("media.zoomOut"), action: "zoomOut" },
    { Icon: RotateCcw, label: t("common.reset"), action: "resetView" },
  ] as const;

  /*
    The wrap goes through the same-origin image proxy rather than straight to
    its host.

    A canvas texture has to read the image's pixels, so a cross-origin fetch
    needs `crossOrigin="anonymous"` *and* an `Access-Control-Allow-Origin` on
    the response — and if the host does not send one the image simply fails to
    load. That is invisible from the outside: the model appears, the artwork
    does not. Proxying makes the request same-origin, so CORS cannot be the
    reason a case ends up bare, and the proxy resizes to something a texture
    actually needs on the way through.

    1236 is the sleeve canvas width; asking for more would be discarded.
  */
  const textureUrl = cdnImage(wrapUrl, { width: 1236, quality: 90 }) || wrapUrl;

  return (
    <div id="switch-3d-stage-wrapper" className="relative h-full w-full select-none">
      {/* Leave the sides scrollable on touch screens. The authored box is 11.15 units tall. */}
      <div className="mx-auto h-full w-[72%] max-w-[390px]">
        <Canvas
          frameloop="demand"
          camera={{ position: [0, 0, 24], fov: 35 }}
          dpr={[1.5, 2]}
          gl={{ antialias: true, alpha: true }}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.domElement.addEventListener("webglcontextlost", onFailed, { once: true });
          }}
          // A lost context on a phone must not leave a dead canvas on screen.
          onError={() => onFailed()}
          style={{ touchAction: "none", cursor: "grab" }}
        >
          <ambientLight intensity={2.55} />
          <directionalLight position={[4, 6, 8]} intensity={1.25} />
          <directionalLight position={[-4, 3, -7]} intensity={1.15} />

          <SwitchBox3D
            ref={controllerRef}
            coverImage={textureUrl}
            textureMode="wrap"
            platform={caseProps.platform || (caseProps.isSwitch2 ? "ns2" : "ns")}
            gameName={caseProps.title}
            coverTrim={caseProps.coverTrim}
            onTextured={onTextured}
            onTextureError={onFailed}
          />
        </Canvas>
      </div>
      <div className="absolute end-1.5 top-1/2 flex -translate-y-1/2 flex-col rounded-full border border-white/30 bg-card/90 p-0.5 text-foreground shadow-md backdrop-blur-lg sm:end-4">
        {controls.map(({ Icon, label, action }) => (
          <button
            key={action}
            type="button"
            aria-label={label}
            title={label}
            onClick={() => controllerRef.current?.[action]()}
            className="flex size-10 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 sm:size-11"
          >
            <Icon className="size-[18px]" aria-hidden />
          </button>
        ))}
      </div>
      <span className="pointer-events-none absolute inset-x-0 bottom-2 mx-auto flex w-fit items-center gap-1.5 rounded-full bg-black/65 px-3 py-1 text-xs font-bold text-white backdrop-blur-md sm:bottom-3">
        <Rotate3D className="size-4" aria-hidden /> {t("media.rotateCase")}
      </span>
    </div>
  );
}
