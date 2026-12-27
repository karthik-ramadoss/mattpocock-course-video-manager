import { useId } from "react";
import { Button } from "@/components/ui/button";

export type OwnerSetupViewState =
  | "initial"
  | "continuation"
  | "confirmation"
  | "completed"
  | "cancelled"
  | "unavailable"
  | "already-completed"
  | "error";

export type OwnerSetupViewAction =
  | "continue"
  | "confirm"
  | "cancel"
  | "retry"
  | "return";

export interface OwnerSetupViewProps {
  readonly state: OwnerSetupViewState;
  readonly pending?: boolean;
  readonly onAction: (action: OwnerSetupViewAction) => void;
}

interface SetupButton {
  readonly action: OwnerSetupViewAction;
  readonly label: string;
  readonly variant: "default" | "outline";
}

interface SetupContent {
  readonly heading: string;
  readonly description: string;
  readonly actions: readonly SetupButton[];
}

const continueButton: SetupButton = {
  action: "continue",
  label: "Continue",
  variant: "default",
};

const cancelButton: SetupButton = {
  action: "cancel",
  label: "Cancel",
  variant: "outline",
};

const returnButton: SetupButton = {
  action: "return",
  label: "Return",
  variant: "outline",
};

const contentByState: Record<OwnerSetupViewState, SetupContent> = {
  initial: {
    heading: "Set up CVM",
    description:
      "First-time setup guides you through establishing an owner for this installation.",
    actions: [continueButton, cancelButton],
  },
  continuation: {
    heading: "Continue setup",
    description:
      "Continue when you are ready to proceed with the configured identity service, or cancel setup.",
    actions: [continueButton, cancelButton],
  },
  confirmation: {
    heading: "Confirm setup",
    description:
      "Review this owner-setup step before continuing. Confirmation on this screen alone does not establish access.",
    actions: [
      { action: "confirm", label: "Confirm setup", variant: "default" },
      cancelButton,
    ],
  },
  completed: {
    heading: "Setup complete",
    description:
      "This installation reports that setup is complete. Return to the application when you are ready.",
    actions: [returnButton],
  },
  cancelled: {
    heading: "Setup cancelled",
    description: "Setup has been cancelled. Return when you are ready.",
    actions: [returnButton],
  },
  unavailable: {
    heading: "Setup unavailable",
    description: "First-time setup is currently unavailable. Return for now.",
    actions: [returnButton],
  },
  "already-completed": {
    heading: "Setup already completed",
    description:
      "This installation reports that setup is already complete. You do not need to start first-time setup again.",
    actions: [returnButton],
  },
  error: {
    heading: "Setup could not continue",
    description:
      "This setup step could not finish. You can try again or return.",
    actions: [
      { action: "retry", label: "Try again", variant: "default" },
      returnButton,
    ],
  },
};

export function OwnerSetupView({
  state,
  pending = false,
  onAction,
}: OwnerSetupViewProps) {
  const headingId = useId();
  const descriptionId = useId();
  const content = Object.hasOwn(contentByState, state)
    ? contentByState[state]
    : contentByState.unavailable;

  return (
    <main className="min-h-screen flex items-start justify-center bg-background text-foreground px-4 py-12 sm:py-16">
      <section
        aria-labelledby={headingId}
        aria-describedby={descriptionId}
        className="w-full max-w-lg rounded-lg border p-6 sm:p-8"
      >
        <p className="text-sm text-muted-foreground mb-2">First-time setup</p>
        <h1 id={headingId} className="text-3xl font-bold mb-3">
          {content.heading}
        </h1>
        <p
          id={descriptionId}
          role={state === "error" ? "alert" : "status"}
          className="text-muted-foreground"
        >
          {content.description}
        </p>
        {pending && (
          <p className="text-sm text-muted-foreground mt-4" role="status">
            Working…
          </p>
        )}
        <div
          className="flex flex-wrap items-center gap-3 mt-6"
          role="group"
          aria-label="Setup actions"
          aria-busy={pending}
        >
          {content.actions.map((button) => (
            <Button
              key={button.action}
              type="button"
              variant={button.variant}
              disabled={pending}
              onClick={() => {
                if (!pending) onAction(button.action);
              }}
            >
              {button.label}
            </Button>
          ))}
        </div>
      </section>
    </main>
  );
}
