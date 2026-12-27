import {
  completeOwnerEnrollment,
  ownerEnrollmentEligible,
  signInEnrolledOwner,
} from "@/features/owner-onboarding/owner-enrollment.server";
import { runtimeLive } from "@/services/layer.server";
import { createAuthentikFlow } from "./authentik-flow.server";

export const authentikFlow = createAuthentikFlow({
  signIn: (request, identity) =>
    runtimeLive.runPromise(signInEnrolledOwner(request, identity)),
  eligible: (identity) =>
    runtimeLive.runPromise(ownerEnrollmentEligible(identity)),
  complete: async (request, identity) => {
    const result = await runtimeLive.runPromise(
      completeOwnerEnrollment(request, identity)
    );
    return result.status === "completed" ? result.response : null;
  },
});
