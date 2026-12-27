import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { logins } from "../db/schema-login.js";
import { ownerEnrollment } from "../db/schema-owner-enrollment.js";
import { users } from "../db/schema-user.js";
import { MATT_USER_ID } from "../features/users/backfilled-users.js";
import { createBlankDb } from "../test-utils/test-db.js";
import { makeTestPool, testDrizzle } from "../test-utils/test-postgres.js";
import {
  MIGRATIONS_FOLDER,
  MIGRATION_TIMEOUT_MS,
  migrateUpTo,
} from "../test-utils/migrate-up-to.js";
import { ActingUser } from "./acting-user.js";
import { createLoginOperations } from "./db-login-operations.server.js";
import { createOwnerEnrollmentOperations } from "./db-owner-enrollment.server.js";
import { createUserOperations } from "./db-user-operations.server.js";

const identity = {
  issuer: "https://id.example.test/application/o/cvm/",
  subject: "example-owner",
};
const browser = "Test browser";
const tag = "0085_owner_enrollment";
const run = Effect.runPromise;
const differentIssuer = {
  ...identity,
  issuer: "https://another.example.test/",
};
const differentSubject = { ...identity, subject: "different-owner" };

const designate = async (
  db: Awaited<ReturnType<typeof createBlankDb>>["db"]
) => {
  await db.execute(
    sql`select set_config('cvm.first_owner_issuer', ${identity.issuer}, false)`
  );
  await db.execute(
    sql`select set_config('cvm.first_owner_subject', ${identity.subject}, false)`
  );
};

it(
  "enrolls the designated owner once and resolves the same account from a new connection",
  async () => {
    const fixture = await createBlankDb();
    const otherPool = makeTestPool(fixture.url);
    try {
      const { db } = fixture;
      await designate(db);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      const setup = createOwnerEnrollmentOperations(db);
      const reopenedDb = testDrizzle(otherPool);
      const reopened = createOwnerEnrollmentOperations(reopenedDb);
      const sessions = createLoginOperations(reopenedDb);
      expect(await run(setup.status)).toBe("pending");
      expect(await run(setup.eligible(identity))).toBe(true);
      expect(await run(setup.signIn(identity, browser))).toBeNull();
      for (const wrong of [differentIssuer, differentSubject]) {
        expect(await run(setup.eligible(wrong))).toBe(false);
        expect(await run(setup.complete(wrong, browser))).toEqual({
          status: "denied",
        });
      }
      expect(await db.select().from(logins)).toHaveLength(0);

      const results = await Promise.all([
        run(setup.complete(identity, browser)),
        run(reopened.complete(identity, browser)),
      ]);
      expect(results.map(({ status }) => status).sort()).toEqual([
        "already-completed",
        "completed",
      ]);
      expect(await db.select().from(logins)).toHaveLength(1);
      const completion = results.find(
        (result) => result.status === "completed"
      );
      if (!completion || completion.status !== "completed")
        throw new Error("No owner session");
      const resolved = await run(sessions.resolveLogin(completion.secret));
      expect(resolved).toMatchObject({
        status: "active",
        user: { name: "owner", isAdmin: true },
      });
      if (resolved.status !== "active") throw new Error("No active owner");

      const [seed] = await db
        .select()
        .from(users)
        .where(eq(users.id, MATT_USER_ID));
      expect(seed?.deactivatedAt).toBeInstanceOf(Date);
      await db
        .update(users)
        .set({ name: "renamed-owner", displayName: "New Name" })
        .where(eq(users.id, resolved.user.id));
      expect(await run(reopened.status)).toBe("already-completed");
      expect(await run(reopened.eligible(identity))).toBe(false);
      for (const wrong of [differentIssuer, differentSubject]) {
        expect(await run(reopened.signIn(wrong, browser))).toBeNull();
        expect(await run(reopened.complete(wrong, browser))).toEqual({
          status: "already-completed",
        });
      }
      const newSecret = await run(reopened.signIn(identity, browser));
      expect(newSecret).not.toBeNull();
      if (!newSecret) throw new Error("No subsequent owner session");
      expect(await run(sessions.resolveLogin(newSecret))).toMatchObject({
        status: "active",
        user: { id: resolved.user.id, name: "renamed-owner", isAdmin: true },
      });
      await db
        .update(users)
        .set({ deactivatedAt: new Date() })
        .where(eq(users.id, resolved.user.id));
      expect(await run(reopened.signIn(identity, browser))).toBeNull();
      expect(await run(reopened.status)).toBe("already-completed");
      expect(await db.select().from(ownerEnrollment)).toHaveLength(1);
    } finally {
      await otherPool.end();
      await fixture.close();
    }
  },
  MIGRATION_TIMEOUT_MS
);

it(
  "keeps an existing installation closed even with an owner designation and preserves its sign-in",
  async () => {
    const fixture = await migrateUpTo(tag);
    try {
      const { db } = fixture;
      const userOps = createUserOperations(db);
      const sessionOps = createLoginOperations(db);
      const issued = await run(
        userOps.createLoginLink("matt").pipe(Effect.provide(ActingUser.matt))
      );
      const previous = await run(
        sessionOps.redeemLinkOnDesktop(issued.loginLink.secret, {
          where: browser,
        })
      );
      await designate(db);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const setup = createOwnerEnrollmentOperations(db);
      expect(await run(setup.status)).toBe("closed");
      expect(await run(setup.eligible(identity))).toBe(false);
      expect(await run(setup.complete(identity, browser))).toEqual({
        status: "closed",
      });
      expect(await run(setup.signIn(identity, browser))).toBeNull();
      expect(
        await run(sessionOps.resolveLogin(previous.login.secret))
      ).toMatchObject({
        status: "active",
        user: { id: MATT_USER_ID, isAdmin: true },
      });
      expect(await db.select().from(logins)).toHaveLength(1);
    } finally {
      await fixture.close();
    }
  },
  MIGRATION_TIMEOUT_MS
);

it(
  "keeps an undesignated fresh install closed even if a designation is supplied later",
  async () => {
    const fixture = await createBlankDb();
    try {
      const { db } = fixture;
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      await designate(db);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      expect(
        await run(
          createOwnerEnrollmentOperations(db).complete(identity, browser)
        )
      ).toEqual({ status: "closed" });
    } finally {
      await fixture.close();
    }
  },
  MIGRATION_TIMEOUT_MS
);

it(
  "rolls back the owner and leaves setup pending if the native session insert fails",
  async () => {
    const fixture = await createBlankDb();
    try {
      const { db } = fixture;
      await designate(db);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      await db.execute(sql`ALTER TABLE ${logins} ADD CHECK (false)`);
      const setup = createOwnerEnrollmentOperations(db);
      expect(
        await run(Effect.flip(setup.complete(identity, browser)))
      ).toMatchObject({
        _tag: "UnknownDBServiceError",
        cause: "Owner enrollment database operation failed.",
      });
      expect(await run(setup.status)).toBe("pending");
      expect(
        await db.select().from(users).where(eq(users.name, "owner"))
      ).toEqual([]);
    } finally {
      await fixture.close();
    }
  },
  MIGRATION_TIMEOUT_MS
);
