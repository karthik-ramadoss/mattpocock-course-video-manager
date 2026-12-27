import { userEvent } from "@vitest/browser/context";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import {
  OwnerSetupView,
  type OwnerSetupViewAction,
  type OwnerSetupViewProps,
  type OwnerSetupViewState,
} from "./owner-setup-view";

interface ViewCase {
  state: OwnerSetupViewState;
  heading: string;
  actions: readonly (readonly [string, OwnerSetupViewAction])[];
}

const cases: readonly ViewCase[] = [
  {
    state: "initial",
    heading: "Set up CVM",
    actions: [["Continue", "continue"], ["Cancel", "cancel"]],
  },
  {
    state: "continuation",
    heading: "Continue setup",
    actions: [["Continue", "continue"], ["Cancel", "cancel"]],
  },
  {
    state: "confirmation",
    heading: "Confirm setup",
    actions: [["Confirm setup", "confirm"], ["Cancel", "cancel"]],
  },
  { state: "completed", heading: "Setup complete", actions: [["Return", "return"]] },
  { state: "cancelled", heading: "Setup cancelled", actions: [["Return", "return"]] },
  { state: "unavailable", heading: "Setup unavailable", actions: [["Return", "return"]] },
  {
    state: "already-completed",
    heading: "Setup already completed",
    actions: [["Return", "return"]],
  },
  {
    state: "error",
    heading: "Setup could not continue",
    actions: [["Try again", "retry"], ["Return", "return"]],
  },
];

const demoLabel = "Synthetic setup demo; no identity or access change.";

function renderFixture(props: OwnerSetupViewProps) {
  return render(
    <div>
      <p>{demoLabel}</p>
      <OwnerSetupView {...props} />
    </div>
  );
}

describe("OwnerSetupView controlled presentation", () => {
  it.each(cases)(
    "$state exposes only its neutral actions",
    async ({ state, heading, actions }) => {
      const onAction = vi.fn<(action: OwnerSetupViewAction) => void>();
      const screen = renderFixture({ state, onAction });

      await expect.element(screen.getByText(demoLabel)).toBeVisible();
      const title = screen.getByRole("heading", { name: heading, exact: true });
      await expect.element(title).toBeVisible();
      await expect
        .element(screen.getByRole("region", { name: heading, exact: true }))
        .toBeVisible();
      await expect
        .element(screen.getByRole(state === "error" ? "alert" : "status"))
        .toBeVisible();

      const group = screen.getByRole("group", { name: "Setup actions" });
      await expect.element(group).toHaveAttribute("aria-busy", "false");
      expect(group.element().querySelectorAll("button")).toHaveLength(actions.length);
      expect(onAction).not.toHaveBeenCalled();

      for (const [label, action] of actions) {
        const button = screen.getByRole("button", { name: label, exact: true });
        await expect.element(button).toBeEnabled();
        await button.click();
        expect(onAction).toHaveBeenLastCalledWith(action);
        await expect.element(title).toBeVisible();
      }
      expect(onAction.mock.calls).toEqual(actions.map(([, action]) => [action]));
    }
  );

  it.each(cases)(
    "$state prevents user actions while pending",
    async ({ state, actions }) => {
      const onAction = vi.fn<(action: OwnerSetupViewAction) => void>();
      const screen = renderFixture({ state, pending: true, onAction });

      await expect
        .element(screen.getByRole("group", { name: "Setup actions" }))
        .toHaveAttribute("aria-busy", "true");
      await expect
        .element(screen.getByText("Working…", { exact: true }))
        .toBeVisible();
      for (const [label] of actions) {
        const button = screen.getByRole("button", { name: label, exact: true });
        await expect.element(button).toBeDisabled();
        const node = button.element();
        if (!(node instanceof HTMLButtonElement)) {
          throw new Error("Setup action is not a native button");
        }
        node.click();
      }
      expect(onAction).not.toHaveBeenCalled();
    }
  );

  it("can activate an ordinary action with the keyboard", async () => {
    const onAction = vi.fn<(action: OwnerSetupViewAction) => void>();
    const screen = renderFixture({ state: "initial", onAction });

    const button = screen.getByRole("button", { name: "Continue", exact: true });
    await userEvent.tab();
    await expect.element(button).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onAction.mock.calls).toEqual([["continue"]]);
  });

  it.each(["unknown-demo-state", "toString"])(
    "shows unavailable presentation for unexpected state %s",
    async (unexpectedState) => {
      const onAction = vi.fn<(action: OwnerSetupViewAction) => void>();
      const screen = renderFixture({
        state: unexpectedState as OwnerSetupViewState,
        onAction,
      });

      await expect
        .element(screen.getByRole("heading", { name: "Setup unavailable" }))
        .toBeVisible();
      const group = screen.getByRole("group", { name: "Setup actions" });
      expect(group.element().querySelectorAll("button")).toHaveLength(1);
      expect(onAction).not.toHaveBeenCalled();
      await screen.getByRole("button", { name: "Return", exact: true }).click();
      expect(onAction.mock.calls).toEqual([["return"]]);
    }
  );
});
