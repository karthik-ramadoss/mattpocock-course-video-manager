import { afterEach, expect, it, vi } from "vitest";
import { cdp, page, userEvent } from "@vitest/browser/context";
import { cleanup, render } from "vitest-browser-react/pure";
import { useCallback, type ComponentProps, type ReactNode } from "react";
import type { Editor } from "tldraw";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { SectionSetupInstructionsView } from "@/features/course-view/section-setup-instructions-view";
import {
  isPlanningDocument,
  type SavedPlanningDocument,
} from "@/packages/planning-diagram/document-store";
import type { SavedPlacement } from "@/packages/planning-diagram/placement-store";
import type { PlanningSeed } from "@/packages/planning-diagram/store";
import { PlanningDiagramPage } from "./planning-diagram-page";

const activeEditor = vi.hoisted(() => ({ current: null as Editor | null }));

vi.mock(import("@/features/diagrams/diagram-editor"), async (importOriginal) => {
  const actual = await importOriginal();

  function WorkflowDiagramEditor(props: ComponentProps<typeof actual.DiagramEditor>) {
    const onMount = useCallback((editor: Editor) => {
      const dispose = props.onMount(editor);
      activeEditor.current = editor;
      return () => {
        activeEditor.current = null;
        dispose?.();
      };
    }, [props.onMount]);

    return <actual.DiagramEditor {...props} onMount={onMount} />;
  }

  return { ...actual, DiagramEditor: WorkflowDiagramEditor };
});

const COURSE = "workflow-fixture-course";
const SECTION = "workflow-fixture-section";
const LESSON = "workflow-fixture-lesson";
const LINEAGE = "workflow-fixture-lesson-lineage";
const LESSON_TITLE = "Synthetic lesson";
const MOVED = "workflow-fixture-moved-goal";
const OTHER = "workflow-fixture-other-goal";
const MOVED_TITLE = "Move this goal";
const OTHER_TITLE = "Keep this goal";
const MOVED_LINEAGE = "workflow-fixture-moved-lineage";
const OTHER_LINEAGE = "workflow-fixture-other-lineage";
const NEW_VIDEO = "workflow-fixture-new-video";
const NEW_TITLE = "Synthetic demonstration";
const INSTRUCTIONS = "- [ ] Ouvrir l’échantillon — café\n- [ ] 録画の準備 🎬";
const EXISTING = {
  id: "workflow-fixture-existing-video",
  title: "Existing example",
  setupInstructions: "Leave this example unchanged.",
  rev: 3,
};

// The goal moves inside an already large enough lesson. Auto-fit is a separate write.
const lessonPlacement = { kind: "lesson", lineageId: LINEAGE, x: 0, y: 0, w: 720, h: 520 } satisfies SavedPlacement;
const originalSpot = { x: 40, y: 60, w: 260, h: 112 };
const unchangedSpot = { x: 40, y: 200, w: 260, h: 112 };
const unchangedPlacement = { kind: "goal", lineageId: OTHER_LINEAGE, ...unchangedSpot } satisfies SavedPlacement;
const expectedMove = {
  type: "place", kind: "goal", id: MOVED,
  spot: { x: 240, y: 180, w: 260, h: 112 },
};
const placementPath = "/api/courses/" + COURSE + "/planning-placements";
const addVideoPath = "/api/lessons/" + LESSON + "/add-video";
const instructionsPath = "/api/videos/" + NEW_VIDEO + "/setup-instructions";

const seed: PlanningSeed = {
  sections: [{ id: SECTION, title: "Synthetic section" }],
  lessons: [{ id: LESSON, lineageId: LINEAGE, sectionId: SECTION, title: LESSON_TITLE }],
  goals: [
    { id: MOVED, lineageId: MOVED_LINEAGE, lessonId: LESSON, sectionId: SECTION, title: MOVED_TITLE, priority: 2 },
    { id: OTHER, lineageId: OTHER_LINEAGE, lessonId: LESSON, sectionId: SECTION, title: OTHER_TITLE, priority: 2 },
  ],
  dependencies: [],
};

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Expected an object in the mock request");
  }
  return Object.fromEntries(Object.entries(value));
}

function number(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("Expected a finite placement coordinate");
  }
  return value;
}

function mount(element: ReactNode) {
  const root = { tldrawLicenseKey: undefined };
  const router = createMemoryRouter(
    [{ id: "root", path: "/", loader: () => root, HydrateFallback: () => null, element }],
    { hydrationData: { loaderData: { root } } }
  );
  render(<RouterProvider router={router} />);
}

async function shape(title: string) {
  const label = page.getByText(title, { exact: true });
  await expect.element(label).toBeVisible();
  const box = label.element().closest(".tl-shape");
  if (!(box instanceof HTMLElement)) throw new Error("No rendered box for " + title);
  return box;
}

async function lessonBox() {
  return page.elementLocator(await shape(LESSON_TITLE));
}

async function geometry(title: string) {
  const style = getComputedStyle(await shape(title));
  // tldraw keeps the shape's page transform separate from camera zoom.
  const transform = new DOMMatrixReadOnly(style.transform);
  return { x: transform.e, y: transform.f, w: parseFloat(style.width), h: parseFloat(style.height) };
}

async function moveExistingGoal() {
  const editor = activeEditor.current;
  if (!editor) throw new Error("Missing mounted Planning Diagram editor");
  editor.setCameraOptions({ isLocked: true });
  editor.setCamera({ x: 0, y: 0, z: 1 }, { force: true });
  await expect.poll(() => editor.getZoomLevel()).toBe(1);
  await expect.poll(async () => (await shape(MOVED_TITLE)).getBoundingClientRect().width)
    .toBeCloseTo(originalSpot.w);
  const start = (await shape(MOVED_TITLE)).getBoundingClientRect();
  const dx = expectedMove.spot.x - originalSpot.x;
  const dy = expectedMove.spot.y - originalSpot.y;
  // Vitest can scale the test iframe to fit the browser viewport. Chromium's
  // input protocol expects coordinates after every containing frame's transform.
  const topLevelPoint = (x: number, y: number) => {
    for (let view: Window = window; view !== view.parent; view = view.parent) {
      const frame = view.frameElement as HTMLIFrameElement | null;
      if (!frame || !frame.offsetWidth || !frame.offsetHeight) {
        throw new Error("Cannot resolve the Vitest iframe bounds");
      }
      const bounds = frame.getBoundingClientRect();
      x = bounds.left + (frame.clientLeft + x) * (bounds.width / frame.offsetWidth);
      y = bounds.top + (frame.clientTop + y) * (bounds.height / frame.offsetHeight);
    }
    return { x, y };
  };
  const origin = { x: start.left + 24, y: start.top + 24 };
  const point = (fraction: number) =>
    topLevelPoint(origin.x + dx * fraction, origin.y + dy * fraction);
  const mouse = cdp();
  await mouse.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point(0) });
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mousePressed", ...point(0), button: "left", buttons: 1, clickCount: 1,
  });
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mouseMoved", ...point(0.5), buttons: 1,
  });
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mouseMoved", ...point(1), buttons: 1,
  });
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mouseReleased", ...point(1), button: "left", buttons: 0, clickCount: 1,
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("saves an existing goal move and a new video's setup instructions, then reloads both", async () => {
  await page.viewport(1440, 900);
  const storage: {
    placements: SavedPlacement[];
    diagram: SavedPlanningDocument;
    videos: (typeof EXISTING)[];
  } = {
    placements: [
      lessonPlacement,
      { kind: "goal", lineageId: MOVED_LINEAGE, ...originalSpot },
      unchangedPlacement,
    ],
    diagram: { document: null, rev: 0 },
    videos: [{ ...EXISTING }],
  };
  const requests: { path: string; method: string; body: unknown; contentType?: string | null }[] = [];
  const unexpected: string[] = [];

  // Supply the pinned tldraw English override locally. Its shipped JSON is empty.
  // Keep the business I/O boundary strict and reject every unknown request.
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === "https://cdn.tldraw.com/5.5.2/translations/en.json" && (init?.method ?? "GET") === "GET") {
      return Response.json({});
    }
    if (url === `/api/courses/${COURSE}/branch-bar` && (init?.method ?? "GET") === "GET") {
      return Response.json(null);
    }
    if (init?.method === "POST") {
      const body = init.body;
      if (url === `/api/courses/${COURSE}/planning-placements` && typeof body === "string") {
        const payload = record(JSON.parse(body));
        requests.push({
          path: url, method: init.method, body: payload,
          contentType: new Headers(init.headers).get("Content-Type"),
        });
        expect(payload).toEqual(expectedMove);
        const { x, y, w, h } = record(payload.spot);
        storage.placements = storage.placements.map((row) =>
          row.lineageId === MOVED_LINEAGE
            ? { ...row, x: number(x), y: number(y), w: number(w), h: number(h) }
            : row
        );
        return Response.json({ ok: true });
      }
      if (url === `/api/courses/${COURSE}/planning-diagram` && typeof body === "string") {
        const payload = record(JSON.parse(body));
        if (!isPlanningDocument(payload.document) || payload.rev !== storage.diagram.rev) {
          throw new Error("Unexpected planning document or revision");
        }
        storage.diagram = { document: payload.document, rev: storage.diagram.rev + 1 };
        return Response.json({ ok: true, rev: storage.diagram.rev });
      }
      if (url === `/api/lessons/${LESSON}/add-video` && body instanceof FormData) {
        const title = body.get("title");
        expect(title).toBe(NEW_TITLE);
        expect(storage.videos.some((video) => video.id === NEW_VIDEO)).toBe(false);
        storage.videos.push({ id: NEW_VIDEO, title: String(title), setupInstructions: "", rev: 0 });
        requests.push({ path: url, method: init.method, body: [...body.entries()] });
        return Response.json({ videoId: NEW_VIDEO });
      }
      if (url === `/api/videos/${NEW_VIDEO}/setup-instructions` && body instanceof FormData) {
        const video = storage.videos.find(({ id }) => id === NEW_VIDEO);
        if (!video) throw new Error("Setup instructions saved before the new video existed");
        expect(body.get("intent")).toBe("updateSetupInstructions");
        expect(body.get("expectedRev")).toBe(String(video.rev));
        const instructions = body.get("setupInstructions");
        if (typeof instructions !== "string") throw new Error("Missing setup instructions");
        video.setupInstructions = instructions;
        video.rev += 1;
        requests.push({ path: url, method: init.method, body: [...body.entries()] });
        return Response.json({ rev: video.rev });
      }
    }
    unexpected.push(url);
    throw new Error(`Unexpected fixture request: ${url}`);
  });

  function openPlanning() {
    const { diagram, placements, videos } = structuredClone(storage);
    mount(
      <div style={{ position: "fixed", inset: 0 }}>
        <Toaster />
        <PlanningDiagramPage
          courseId={COURSE}
          courseName="Synthetic course"
          seed={seed}
          videos={{ [LESSON]: videos.map(({ id, title }) => ({ id, title })) }}
          draft={{ id: "workflow-fixture-draft", maxSectionOrder: 1, sectionRevs: {}, lessonRevs: {} }}
          diagram={diagram}
          placements={placements}
          revalidate={() => {}}
        />
      </div>
    );
  }

  function openInstructions() {
    mount(
      <SectionSetupInstructionsView
        section={{ lessons: [{
          id: LESSON, title: LESSON_TITLE, path: LESSON,
          videos: structuredClone(storage.videos),
        }] }}
        readOnly={false}
      />
    );
  }

  openPlanning();
  await expect.poll(() => geometry(MOVED_TITLE)).toEqual(originalSpot);
  await expect.poll(() => geometry(OTHER_TITLE)).toEqual(unchangedSpot);
  await moveExistingGoal();
  await expect.poll(() => requests).toEqual([{
    path: placementPath, method: "POST", contentType: "application/json", body: expectedMove,
  }]);
  await expect.poll(() => geometry(MOVED_TITLE)).toEqual(expectedMove.spot);
  await expect.poll(() => geometry(OTHER_TITLE)).toEqual(unchangedSpot);
  expect(storage.placements).toEqual([
    lessonPlacement,
    { kind: "goal", lineageId: MOVED_LINEAGE, ...expectedMove.spot },
    unchangedPlacement,
  ]);
  const placement = structuredClone(storage.placements);

  await (await lessonBox()).getByRole("button", { name: "Add Video" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Video name" }).fill(NEW_TITLE);
  await dialog.getByRole("button", { name: "Add Video" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  for (const title of [EXISTING.title, NEW_TITLE]) {
    await expect.element((await lessonBox()).getByRole("listitem").filter({ hasText: title })).toHaveTextContent(title);
  }
  cleanup();
  await expect.poll(() => JSON.stringify(storage.diagram.document)).toContain(LESSON);

  openInstructions();
  await expect.element(page.getByRole("button", { name: NEW_TITLE })).toBeInTheDocument();
  const fields = page.getByRole("textbox");
  await expect.element(fields.nth(0)).toHaveValue(EXISTING.setupInstructions);
  await expect.element(fields.nth(1)).toHaveValue("");
  await fields.nth(1).fill(INSTRUCTIONS);
  await expect.element(fields.nth(1)).toHaveFocus();
  await userEvent.tab();
  await expect.element(fields.nth(1)).not.toHaveFocus();
  await expect.poll(() => storage.videos).toEqual([
    EXISTING,
    { id: NEW_VIDEO, title: NEW_TITLE, setupInstructions: INSTRUCTIONS, rev: 1 },
  ]);
  const saved = structuredClone({ placements: placement, videos: storage.videos });
  cleanup();

  openPlanning();
  await expect.poll(() => geometry(MOVED_TITLE)).toEqual({ x: 240, y: 180, w: 260, h: 112 });
  await expect.poll(() => geometry(OTHER_TITLE)).toEqual({ x: 40, y: 200, w: 260, h: 112 });
  for (const title of [EXISTING.title, NEW_TITLE]) {
    await expect.element((await lessonBox()).getByRole("listitem").filter({ hasText: title })).toHaveTextContent(title);
  }
  cleanup();

  openInstructions();
  await expect.element(page.getByRole("button", { name: EXISTING.title })).toBeVisible();
  await expect.element(page.getByRole("button", { name: NEW_TITLE })).toBeVisible();
  await expect.element(page.getByRole("textbox").nth(0)).toHaveValue(EXISTING.setupInstructions);
  await expect.element(page.getByRole("textbox").nth(1)).toHaveValue(INSTRUCTIONS);
  expect({ placements: storage.placements, videos: storage.videos }).toEqual(saved);
  expect(requests).toEqual([
    { path: placementPath, method: "POST", contentType: "application/json", body: expectedMove },
    { path: addVideoPath, method: "POST", body: [["title", NEW_TITLE]] },
    {
      path: instructionsPath, method: "POST",
      body: [["intent", "updateSetupInstructions"], ["setupInstructions", INSTRUCTIONS], ["expectedRev", "0"]],
    },
  ]);
  expect(unexpected).toEqual([]);
});
