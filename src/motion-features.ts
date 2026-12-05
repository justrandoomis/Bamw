/*
  The animation engine for every `m.*` element, loaded after the page instead
  of inside the startup JavaScript. `domAnimation`: animations, exits, hover,
  tap, focus and in-view. The layout half of the engine (`layoutId`, `layout`,
  drag) is two thirds of the code and nothing on a first screen uses it, so it
  comes later, when something asks for it: see lib/motionLayout.
*/
export { domAnimation as default } from "motion/react";
