/*
  The animation engine for every `m.*` element, loaded after the page instead
  of inside the startup JavaScript. `domMax` rather than `domAnimation`
  because the bottom bar's pill moves with `layoutId` and a few lists use
  `layout`.
*/
export { domMax as default } from "motion/react";
