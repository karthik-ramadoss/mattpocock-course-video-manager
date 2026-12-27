import { httpRequest } from "@/packages/http";
import type { PlacementDatabase } from "@/packages/planning-diagram/placement-store";

export function planningPlacementDatabase(courseId: string): PlacementDatabase {
  const url = `/api/courses/${encodeURIComponent(courseId)}/planning-placements`;
  return {
    async write(write) {
      const response = await httpRequest(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(write),
      });
      const body: unknown = await response.json().catch(() => null);
      if (
        response.ok &&
        typeof body === "object" &&
        body !== null &&
        "ok" in body &&
        body.ok === true
      ) {
        return;
      }
      throw new Error(`Saving a box's position failed (${response.status})`);
    },
  };
}
