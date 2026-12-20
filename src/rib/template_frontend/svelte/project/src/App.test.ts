import { cleanup, render, screen } from "@testing-library/svelte";
import { afterEach, expect, test } from "vitest";
import App from "./App.svelte";

afterEach(cleanup);

test("the app renders", () => {
  render(App);
  expect(screen.getByRole("button")).toBeTruthy();
});
