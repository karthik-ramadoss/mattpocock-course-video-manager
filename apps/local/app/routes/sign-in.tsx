import { Effect, Schema } from "effect";
import {
  authentikEnabled,
  authentikNotice,
} from "@/features/sign-in/authentik-flow.server";
import {
  collectOnDevice,
  signInPage,
  signInWithLink,
  startOnDevice,
} from "@/features/sign-in/sign-in.server";
import { SignInForm } from "@/features/sign-in/sign-in-form";
import type { LoginOperationsService } from "@/services/db-login-operations.server";
import { makeAction, makeLoader } from "@/services/route-action.server";
import type { Route } from "./+types/sign-in";

export const meta: Route.MetaFunction = () => [{ title: "CVM - Sign in" }];

export const loader = makeLoader({
  effect: ({ request }) => {
    const enabled = authentikEnabled(request);
    const page = signInPage(request);
    return Effect.succeed({
      ...page,
      notice: page.notice ?? (enabled ? authentikNotice(request) : null),
      authentikEnabled: enabled,
    });
  },
});

const SignInSubmission = Schema.Struct({
  intent: Schema.Literal("link", "request", "collect"),
  link: Schema.optional(Schema.String),
  redirectTo: Schema.optional(Schema.String),
});

export const action = makeAction({
  input: "formData",
  effect: ({ payload, request }) =>
    Effect.flatMap(
      Schema.decodeUnknown(SignInSubmission)(payload),
      (form): Effect.Effect<unknown, unknown, LoginOperationsService> => {
        const redirectTo = form.redirectTo ?? "/";
        switch (form.intent) {
          case "link":
            return signInWithLink(request, form.link ?? "", redirectTo);
          case "request":
            return startOnDevice(request);
          case "collect":
            return collectOnDevice(request, redirectTo);
        }
      }
    ),
});

export default function SignIn({ loaderData }: Route.ComponentProps) {
  return (
    <SignInForm
      page={loaderData}
      authentikEnabled={loaderData.authentikEnabled}
    />
  );
}
