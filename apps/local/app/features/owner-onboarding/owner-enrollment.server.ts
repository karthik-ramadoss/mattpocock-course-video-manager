import {
  createOwnerEnrollmentOperations,
  type VerifiedOwnerIdentity,
} from "@cvm/core/services/db-owner-enrollment.server";
import { Effect } from "effect";
import { signedIn, whereFrom } from "@/features/sign-in/desktop-login.server";
import { DrizzleService } from "@/services/drizzle-service.server";

const enrollment = Effect.map(DrizzleService, createOwnerEnrollmentOperations);

export const ownerEnrollmentStatus = Effect.flatMap(
  enrollment,
  (ops) => ops.status
);

export const ownerEnrollmentEligible = (identity: VerifiedOwnerIdentity) =>
  Effect.flatMap(enrollment, (ops) => ops.eligible(identity));

// Only call after confirming setup in the same browser that verified the
// provider identity. Do not decode identity from browser-supplied fields.
export const completeOwnerEnrollment = (
  request: Request,
  identity: VerifiedOwnerIdentity
) =>
  enrollment.pipe(
    Effect.flatMap((ops) => ops.complete(identity, whereFrom(request))),
    Effect.map((result) =>
      result.status === "completed"
        ? {
            status: result.status,
            response: signedIn(request, result.secret, "/"),
          }
        : result
    )
  );

// A normal provider sign-in can resolve a completed binding, but cannot enroll.
export const signInEnrolledOwner = (
  request: Request,
  identity: VerifiedOwnerIdentity
) =>
  enrollment.pipe(
    Effect.flatMap((ops) => ops.signIn(identity, whereFrom(request))),
    Effect.map((secret) =>
      secret === null ? null : signedIn(request, secret, "/")
    )
  );
