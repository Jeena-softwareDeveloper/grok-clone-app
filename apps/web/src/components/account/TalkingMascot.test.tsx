// @vitest-environment jsdom

import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TalkingMascot } from "./TalkingMascot";

let host: HTMLDivElement;
let root: Root;

function pointerEvent(
  type: string,
  {
    clientX = 0,
    clientY = 0,
    pointerId = 1,
    button = 0,
  }: { clientX?: number; clientY?: number; pointerId?: number; button?: number } = {},
): Event {
  const Base = typeof window.PointerEvent === "function" ? window.PointerEvent : MouseEvent;
  const event = new Base(type, { bubbles: true, cancelable: true, clientX, clientY, button });
  Object.defineProperty(event, "pointerId", { value: pointerId, configurable: true });
  Object.defineProperty(event, "pointerType", { value: "mouse", configurable: true });
  return event;
}

function companion(): HTMLElement {
  return host.querySelector(".jeenora-companion") as HTMLElement;
}

function mover(): HTMLElement {
  return host.querySelector(".jeenora-companion-mover") as HTMLElement;
}

function mascotButton(): HTMLButtonElement {
  return host.querySelector("button") as HTMLButtonElement;
}

function bubbleText(): string | null {
  return host.querySelector(".jeenora-talking-bubble")?.textContent ?? null;
}

async function renderMascot(
  props: Partial<React.ComponentProps<typeof TalkingMascot>> = {},
): Promise<void> {
  await act(async () => {
    root.render(
      <TalkingMascot introKey="in" message="Enter username and password!" size={140} {...props} />,
    );
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(window, "innerWidth", { value: 1200, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("TalkingMascot", () => {
  it("runs the 1-second Cooool wink then returns to normal idle and rotates testing AI chatter", async () => {
    await renderMascot();
    expect(companion().dataset.emotion).toBe("leaping");
    expect(bubbleText()).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(820);
    });
    expect(companion().dataset.emotion).toBe("growing");
    expect(bubbleText()).toBe("Cooool...");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(companion().dataset.emotion).toBe("idle");
    expect(bubbleText()).toBe("Enter username and password!");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(bubbleText()).toContain("I am Jeenora Desk AI");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(bubbleText()).toContain("What are you doing?");
  });

  it("distinguishes quick taps from drags and escalates 3 rapid taps into dizzy", async () => {
    await renderMascot({ introKey: undefined });
    const button = mascotButton();

    await act(async () => {
      button.dispatchEvent(pointerEvent("pointerdown", { clientX: 500, clientY: 300 }));
      button.dispatchEvent(pointerEvent("pointermove", { clientX: 503, clientY: 302 }));
      button.dispatchEvent(pointerEvent("pointerup", { clientX: 503, clientY: 302 }));
      button.click();
    });
    expect(companion().dataset.emotion).toBe("celebrating");
    expect(mover().style.left).toBe("");

    await act(async () => {
      button.click();
      button.click();
    });
    expect(companion().dataset.emotion).toBe("dizzy");
    expect(bubbleText()).toContain("Thala suthudhu");
  });

  it("drags anywhere, settles where dropped without triggering click, and clamps to viewport bounds", async () => {
    await renderMascot({ introKey: undefined });
    const button = mascotButton();
    button.getBoundingClientRect = () =>
      ({ left: 830, top: 230, width: 140, height: 140, right: 970, bottom: 370 }) as DOMRect;

    await act(async () => {
      button.dispatchEvent(pointerEvent("pointerdown", { clientX: 900, clientY: 300 }));
      button.dispatchEvent(pointerEvent("pointermove", { clientX: 250, clientY: 420 }));
    });
    expect(companion().dataset.dragging).toBe("true");
    expect(mover().style.left).toBe("250px");
    expect(mover().style.top).toBe("420px");

    await act(async () => {
      button.dispatchEvent(pointerEvent("pointerup", { clientX: 250, clientY: 420 }));
      button.click();
    });
    expect(companion().dataset.dragging).toBeUndefined();
    expect(companion().dataset.dropped).toBe("true");
    expect(companion().dataset.emotion).toBe("greeting");
    expect(bubbleText()).toBe("Comfy spot! Sitting right here!");
    expect(mover().style.left).toBe("250px");
    expect(mover().style.top).toBe("420px");

    // Drag beyond the top-left edge -> clamped inside safe viewport padding, and re-clamped on resize.
    await act(async () => {
      button.dispatchEvent(pointerEvent("pointerdown", { clientX: 250, clientY: 420 }));
      button.dispatchEvent(pointerEvent("pointermove", { clientX: -100, clientY: -50 }));
      button.dispatchEvent(pointerEvent("pointerup", { clientX: -100, clientY: -50 }));
    });
    expect(Number.parseFloat(mover().style.left)).toBeGreaterThanOrEqual(84);
    expect(Number.parseFloat(mover().style.top)).toBeGreaterThanOrEqual(152);

    await act(async () => {
      button.dispatchEvent(pointerEvent("pointerdown", { clientX: 86, clientY: 154 }));
      button.dispatchEvent(pointerEvent("pointermove", { clientX: 1180, clientY: 790 }));
      button.dispatchEvent(pointerEvent("pointerup", { clientX: 1180, clientY: 790 }));
    });
    expect(Number.parseFloat(mover().style.left)).toBeLessThanOrEqual(1200 - 86);
    expect(Number.parseFloat(mover().style.top)).toBeLessThanOrEqual(800 - 98);

    await act(async () => {
      Object.defineProperty(window, "innerWidth", { value: 600, configurable: true });
      Object.defineProperty(window, "innerHeight", { value: 500, configurable: true });
      window.dispatchEvent(new Event("resize"));
    });
    expect(Number.parseFloat(mover().style.left)).toBeLessThanOrEqual(600 - 86);
    expect(Number.parseFloat(mover().style.top)).toBeLessThanOrEqual(500 - 98);
  });
});
