import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LoginSkyline, { SCENE_STORAGE_KEY, lightLevel, sceneForHour } from "./LoginSkyline";

beforeEach(() => window.sessionStorage.clear());
afterEach(() => window.sessionStorage.clear());

const panel = (container) => container.querySelector(".login-art-panel");

describe("the day or night look of the sign-in picture", () => {
  it("is day from 6:00 up to 17:59 and night the rest of the time", () => {
    expect(sceneForHour(0)).toBe("night");
    expect(sceneForHour(5)).toBe("night");
    expect(sceneForHour(6)).toBe("day");
    expect(sceneForHour(12)).toBe("day");
    expect(sceneForHour(17)).toBe("day");
    expect(sceneForHour(18)).toBe("night");
    expect(sceneForHour(23)).toBe("night");
  });

  it("starts with the look the person chose earlier in this tab", () => {
    window.sessionStorage.setItem(SCENE_STORAGE_KEY, "day");
    const { container } = render(<LoginSkyline />);
    expect(panel(container).getAttribute("data-scene")).toBe("day");
  });

  it("switches between day and night with the button, and remembers it for the tab", async () => {
    window.sessionStorage.setItem(SCENE_STORAGE_KEY, "night");
    const { container } = render(<LoginSkyline />);
    expect(panel(container).getAttribute("data-scene")).toBe("night");

    await userEvent.click(screen.getByRole("button", { name: "Switch to day view" }));
    expect(panel(container).getAttribute("data-scene")).toBe("day");
    expect(window.sessionStorage.getItem(SCENE_STORAGE_KEY)).toBe("day");

    await userEvent.click(screen.getByRole("button", { name: "Switch to night view" }));
    expect(panel(container).getAttribute("data-scene")).toBe("night");
    expect(window.sessionStorage.getItem(SCENE_STORAGE_KEY)).toBe("night");
  });

  it("draws both looks, keeps the drawing hidden from screen readers and leaves the button reachable", () => {
    const { container } = render(<LoginSkyline />);
    expect(container.querySelector(".login-scene-night")).not.toBeNull();
    expect(container.querySelector(".login-scene-day")).not.toBeNull();
    expect(container.querySelector("svg").getAttribute("aria-hidden")).toBe("true");
    // The button is outside the hidden drawing, so it has a name a screen reader can read.
    expect(screen.getByRole("button", { name: /Switch to (day|night) view/ })).toBeTruthy();
  });
});

describe("the sign-in picture reacts to the sign-in", () => {
  it("counts how many of the e-mail, the password and the human check are filled in", () => {
    expect(lightLevel({ email: "", password: "", captchaToken: "" })).toBe(0);
    expect(lightLevel({ email: "  ", password: "", captchaToken: "" })).toBe(0);
    expect(lightLevel({ email: "a@b.c", password: "", captchaToken: "" })).toBe(1);
    expect(lightLevel({ email: "a@b.c", password: "x", captchaToken: "" })).toBe(2);
    expect(lightLevel({ email: "a@b.c", password: "x", captchaToken: "t" })).toBe(3);
    expect(lightLevel({})).toBe(0);
  });

  it("passes the level on, and lights extra windows only for the steps that are done", () => {
    const { container, rerender } = render(<LoginSkyline lights={0} />);
    expect(panel(container).getAttribute("data-lights")).toBe("0");
    // Extra windows exist in every tier, ready to light up.
    for (const tier of [1, 2, 3]) {
      expect(container.querySelectorAll(`.login-window.is-extra.tier-${tier}`).length).toBeGreaterThan(0);
    }
    rerender(<LoginSkyline lights={3} />);
    expect(panel(container).getAttribute("data-lights")).toBe("3");
  });

  it("plays the wrong-password reaction again for every new wrong answer", () => {
    const { container, rerender } = render(<LoginSkyline alertText="" />);
    expect(panel(container).getAttribute("data-alert-phase")).toBe("none");

    rerender(<LoginSkyline alertText="Incorrect email or password." />);
    expect(panel(container).getAttribute("data-alerts")).toBe("1");
    expect(panel(container).getAttribute("data-alert-phase")).toBe("a");

    // The same words again (a second wrong try) must still count, so clearing happens in between.
    rerender(<LoginSkyline alertText="" />);
    rerender(<LoginSkyline alertText="Incorrect email or password." />);
    expect(panel(container).getAttribute("data-alerts")).toBe("2");
    expect(panel(container).getAttribute("data-alert-phase")).toBe("b");
  });

  it("moves the towers with the mouse and puts them back when the mouse leaves", async () => {
    const { container } = render(<LoginSkyline />);
    const el = panel(container);
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 });
    fireEvent.pointerMove(el, { clientX: 200, clientY: 0 });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(el.style.getPropertyValue("--px")).toBe("0.500");
    expect(el.style.getPropertyValue("--py")).toBe("-0.500");
    fireEvent.pointerLeave(el);
    expect(el.style.getPropertyValue("--px")).toBe("0");
    expect(el.style.getPropertyValue("--py")).toBe("0");
  });
});
