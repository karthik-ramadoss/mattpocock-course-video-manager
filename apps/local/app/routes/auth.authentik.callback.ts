import type { LoaderFunctionArgs } from "react-router";
import { authentikFlow } from "@/features/sign-in/authentik-routes.server";

export const loader = ({ request }: LoaderFunctionArgs) =>
  authentikFlow.callback(request);
