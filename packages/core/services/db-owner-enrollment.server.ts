import { and, eq, isNull } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { ownerEnrollment } from "../db/schema-owner-enrollment.js";
import { users } from "../db/schema-user.js";
import { toDate } from "../features/time/clock.js";
import { generateLoginSecret } from "../lib/login-secret.server.js";
import { insertLogin } from "./db-login-operations.server.js";
import { insertPerson } from "./db-user-operations.server.js";
import { UnknownDBServiceError } from "./db-service-errors.js";
import type { Database } from "./drizzle-service.server.js";

export interface VerifiedOwnerIdentity {
  readonly issuer: string;
  readonly subject: string;
}

type EnrollmentResult =
  | {
      readonly status:
        | "closed"
        | "already-completed"
        | "denied"
        | "unavailable";
    }
  | { readonly status: "completed"; readonly secret: string };

const readSetup = (db: Database) =>
  db.select().from(ownerEnrollment).where(eq(ownerEnrollment.id, 1));

const matches = (
  expected: VerifiedOwnerIdentity,
  actual: VerifiedOwnerIdentity
) => expected.issuer === actual.issuer && expected.subject === actual.subject;

// Database errors can carry query parameters containing identity or login data.
const run = <T>(query: () => Promise<T>) =>
  Effect.tryPromise({
    try: query,
    catch: () =>
      new UnknownDBServiceError({
        cause: "Owner enrollment database operation failed.",
      }),
  });

export const createOwnerEnrollmentOperations = (db: Database) => {
  const status = run(async () => {
    const [setup] = await readSetup(db);
    if (!setup) return "closed" as const;
    return setup.userId === null
      ? ("pending" as const)
      : ("already-completed" as const);
  });

  const eligible = (identity: VerifiedOwnerIdentity) =>
    run(async () => {
      const [setup] = await readSetup(db);
      return (
        setup !== undefined && setup.userId === null && matches(setup, identity)
      );
    });

  const complete = (identity: VerifiedOwnerIdentity, where: string) =>
    Effect.gen(function* () {
      const at = toDate(yield* Clock.currentTimeMillis);
      return yield* run(() =>
        db.transaction(async (tx): Promise<EnrollmentResult> => {
          const [setup] = await readSetup(tx).for("update");
          if (!setup) return { status: "closed" };
          if (setup.userId !== null) return { status: "already-completed" };
          if (!matches(setup, identity)) return { status: "denied" };

          const person = await insertPerson(
            tx,
            { name: "owner", displayName: "Owner" },
            at,
            true
          );
          if (!person) return { status: "unavailable" };
          const login = generateLoginSecret();
          await insertLogin(tx, person.id, "desktop", where, at, login);
          await tx
            .update(ownerEnrollment)
            .set({ userId: person.id, completedAt: at })
            .where(eq(ownerEnrollment.id, setup.id));
          return { status: "completed", secret: login.secret };
        })
      );
    });

  const signIn = (identity: VerifiedOwnerIdentity, where: string) =>
    Effect.gen(function* () {
      const at = toDate(yield* Clock.currentTimeMillis);
      return yield* run(() =>
        db.transaction(async (tx) => {
          const [setup] = await readSetup(tx);
          if (!setup || setup.userId === null || !matches(setup, identity))
            return null;

          const [person] = await tx
            .select({ id: users.id })
            .from(users)
            .where(
              and(
                eq(users.id, setup.userId),
                eq(users.kind, "person"),
                isNull(users.deactivatedAt)
              )
            )
            .for("share");
          if (!person) return null;
          const login = generateLoginSecret();
          await insertLogin(tx, person.id, "desktop", where, at, login);
          return login.secret;
        })
      );
    });

  return { status, eligible, complete, signIn };
};
