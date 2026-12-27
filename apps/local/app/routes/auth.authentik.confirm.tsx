import { redirect, useNavigation, useSubmit } from "react-router";
import { OwnerSetupView } from "@/features/owner-onboarding/owner-setup-view";
import { authentikResponseHeaders } from "@/features/sign-in/authentik-flow.server";
import { AUTHENTIK_CONFIRM } from "@/features/sign-in/authentik-paths";
import { authentikFlow } from "@/features/sign-in/authentik-routes.server";
import type { Route } from "./+types/auth.authentik.confirm";

export const meta: Route.MetaFunction = () => [
  { title: "CVM - Confirm owner setup" },
];
export const headers: Route.HeadersFunction = () => authentikResponseHeaders;

export async function loader({ request }: Route.LoaderArgs) {
  if (!(await authentikFlow.confirmation(request))) {
    return redirect("/sign-in", { headers: authentikResponseHeaders });
  }
  return null;
}

export const action = ({ request }: Route.ActionArgs) =>
  authentikFlow.confirm(request);

export default function ConfirmOwnerSetup() {
  const submit = useSubmit();
  const navigation = useNavigation();
  return (
    <OwnerSetupView
      state="confirmation"
      pending={navigation.state !== "idle"}
      onAction={(intent) => {
        if (intent === "confirm" || intent === "cancel") {
          void submit(
            { intent },
            { method: "post", action: AUTHENTIK_CONFIRM }
          );
        }
      }}
    />
  );
}
