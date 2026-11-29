// @vitest-environment jsdom
import { expect, test } from "vitest";

import { autoListEffects } from "./auto-list.ts";

type Effect = {
  target: Element;
  frames: Keyframe[];
  timing: KeyframeEffectOptions;
};

// jsdom has no Web Animations API; record each effect the plugin builds.
function mockEffects(
  t: { onTestFinished(fn: () => void): void },
  reduced = false,
) {
  const original = {
    effect: (globalThis as { KeyframeEffect?: unknown }).KeyframeEffect,
    matchMedia: window.matchMedia,
  };

  Object.defineProperty(globalThis, "KeyframeEffect", {
    configurable: true,
    writable: true,
    value: function (
      this: Effect,
      target: Element,
      frames: Keyframe[],
      timing: KeyframeEffectOptions,
    ) {
      Object.assign(this, { target, frames, timing });
    },
  });

  window.matchMedia = ((query: string) => ({
    matches: reduced && query.includes("reduce"),
  })) as typeof window.matchMedia;

  t.onTestFinished(() => {
    Object.defineProperty(globalThis, "KeyframeEffect", {
      configurable: true,
      writable: true,
      value: original.effect,
    });

    window.matchMedia = original.matchMedia;
  });
}

const box = (top: number, height: number, left = 0, width = 200) => ({
  top,
  left,
  width,
  height,
});

const effect = (...args: Parameters<typeof autoListEffects>) =>
  autoListEffects(...args) as unknown as Effect;

test("autoListEffects slides a moved row from its old position", (t) => {
  mockEffects(t);
  const row = document.createElement("li");

  // AutoAnimate passes the old coordinates first for "remain".
  const moved = effect(row, "remain", box(0, 26), box(26, 26));

  expect(moved.frames).toEqual([
    { transform: "translate(0px, -26px)" },
    { transform: "none" },
  ]);
});

test("autoListEffects keeps a bottom-anchored list in place and eases its height", (t) => {
  mockEffects(t);
  const list = document.createElement("ul");

  // The list lost a row, so its top moved down while its bottom stayed put.
  const shrunk = effect(list, "remain", box(458, 77), box(484, 51));

  expect(shrunk.frames).toEqual([
    { transform: "translate(0px, 0px)", height: "77px" },
    { transform: "none", height: "51px" },
  ]);
});

test("autoListEffects applies changes at once under reduced motion", (t) => {
  mockEffects(t, true);
  const row = document.createElement("li");

  for (const action of ["add", "remove"] as const) {
    const instant = effect(row, action, box(0, 26));

    expect(instant.frames).toEqual([]);
    expect(instant.timing.duration).toBe(0);
    expect(row.hasAttribute("inert")).toBe(action === "remove");
  }
});

test("autoListEffects converts zoomed measurements to CSS animation units", (t) => {
  mockEffects(t);
  const list = document.createElement("ul");
  Object.defineProperty(list, "currentCSSZoom", { value: 2 });
  list.style.boxSizing = "content-box";
  list.style.padding = "6px 8px";
  list.style.border = "0px solid";
  document.body.append(list);
  t.onTestFinished(() => list.remove());

  const moved = effect(list, "remain", box(0, 52, 0, 400), box(52, 52, 0, 400));
  expect(moved.frames[0]?.transform).toBe("translate(0px, -26px)");

  const grown = effect(
    list,
    "remain",
    box(440, 120, 0, 400),
    box(400, 160, 0, 440),
  );

  expect(grown.frames).toEqual([
    { transform: "translate(0px, 0px)", width: "184px", height: "48px" },
    { transform: "none", width: "204px", height: "68px" },
  ]);
});

test("exiting controls are inert and reused nodes recover their original state", (t) => {
  mockEffects(t);

  for (const originallyInert of [false, true]) {
    const control = document.createElement("button");

    control.toggleAttribute("inert", originallyInert);
    effect(control, "remove", box(0, 26));
    expect(control.hasAttribute("inert")).toBe(true);

    // A repeated exit must not overwrite the original state.
    effect(control, "remove", box(0, 26));
    effect(control, "add", box(0, 26));
    expect(control.hasAttribute("inert")).toBe(originallyInert);
  }
});
