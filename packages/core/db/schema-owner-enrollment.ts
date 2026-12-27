import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  integer,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./schema-user.js";
import { createTable } from "./table-creator.js";

export const ownerEnrollment = createTable(
  "owner_enrollment",
  {
    id: integer("id").primaryKey(),
    issuer: text("issuer").notNull(),
    subject: text("subject").notNull(),
    userId: varchar("user_id", { length: 255 }),
    completedAt: timestamp("completed_at", {
      mode: "date",
      withTimezone: true,
    }),
  },
  (table) => [
    foreignKey({
      name: "owner_enrollment_user_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
    check("owner_enrollment_singleton", sql`${table.id} = 1`),
    check(
      "owner_enrollment_complete",
      sql`(${table.userId} IS NULL) = (${table.completedAt} IS NULL)`
    ),
  ]
);
