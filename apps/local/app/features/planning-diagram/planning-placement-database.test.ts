import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlacementStore } from "@/packages/planning-diagram/placement-store";
import { planningPlacementDatabase } from "./planning-placement-database";

const box = { kind: "goal" as const, lineageId: "lineage-1", id: "goal-1" };
const spot = { x: 1, y: 2, w: 260, h: 112 };
const write = { type: "place" as const, kind: box.kind, id: box.id, spot };

afterEach(() => vi.unstubAllGlobals());

describe("Planning placement response contract", () => {
  it("accepts an affirmative JSON response", async () => {
    const send = vi
      .fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", send);
    await expect(
      planningPlacementDatabase("course-1").write(write)
    ).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledWith("/api/courses/course-1/planning-placements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(write),
    });
  });

  it.each([404, 409, 500])("rejects status %i even with affirmative JSON", async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ ok: true }, { status }))
    );
    await expect(
      planningPlacementDatabase("course-1").write(write)
    ).rejects.toThrow(String(status));
  });

  it.each(["<html>sign-in</html>", '{"ok":false}', '{}'])(
    "rejects a 200 without affirmative JSON: %s",
    async (body) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
      await expect(
        planningPlacementDatabase("course-1").write(write)
      ).rejects.toThrow("200");
    }
  );

  it("reports a failed save and allows the same position to be saved again", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(new Response("not found", { status: 404 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", send);
    const onFailed = vi.fn();
    const placements = createPlacementStore({
      saved: [],
      database: planningPlacementDatabase("course-1"),
      onFailed,
      schedule: () => () => {},
    });
    placements.place(box, spot);
    placements.flush();
    await placements.settled();
    expect(onFailed).toHaveBeenCalledTimes(1);
    placements.place(box, spot);
    placements.flush();
    await placements.settled();
    expect(send).toHaveBeenCalledTimes(2);
    expect(onFailed).toHaveBeenCalledTimes(1);
    placements.place(box, spot);
    placements.flush();
    await placements.settled();
    expect(send).toHaveBeenCalledTimes(2);
  });
});
