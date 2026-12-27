# CVM first-owner enrollment

**Status:** P5 documentary plan; independent standard and adversarial GO, 26 December 2026. Implementation and qualification remain pending.
**Baseline:** `1b147aa5d1901f878f5e5d92f014842ddb90301b`

## Objective

Usable CVM first-owner enrollment for new installations with existing Authentik; existing installs and sign-in unchanged.

## 1. Baseline and dependencies

Reuse pinned CVM and prior accepted evidence; confirm native UI, existing authorization model and documented identity interface. Current identity contract and OIDC package metadata are documentary/lock-only; no actual interface or qualified integration exists in evidence.

## 2. Frontend

First-time setup, sign-in handoff, owner confirmation, success, cancellation, unavailable, already-enrolled and errors, accessibility and existing UI conventions; synthetic responses remain isolated development/test fixtures, unreachable from existing/default/production sign-in or releasable auth paths. Build/typecheck exact changed source and regression-check affected behavior.

## 3. CVM enrollment-interface stream

Establish a legitimate application-owned interface supporting its authorized installation owner, preserving server-side authorization and installed-account behavior; qualify supported behavior and evidence of owner attribution, durable setup state, unchanged subsequent sign-in, and no unauthorized owner assignment. No mock or client-side role decision counts; if absent, explicitly retain dependency and no end-to-end GO.

## 4. Authentik integration stream

Reuse existing provider and maintained identity library; establish that supported CVM integration recognizes intended verified identity consistently, handles failed/unavailable sign-in safely and preserves existing accounts. Only documented, authorized qualification in an isolated environment; no production IdP/settings/credentials changes.

Phases 2–4 can progress independently where contracts are settled; integration requires all three exact accepted components.

## 5. Integrated qualification

Demonstrate legitimate first owner completing onboarding, subsequent normal sign-in, persistent setup after reload/restart, and an authenticated planning save/readback in an isolated environment; preserve existing-user behavior and clear errors. Distinguish UI-only, component and actual integration evidence; mark every unverified gate HOLD. No unrestricted live or production operation from this plan.

### Explicit acceptance requirements for phases 3–5

Verify one-time enrollment remains closed after completion and restart, including existing installations; durable identity correspondence is unchanged by restart or mutable profile/name changes; identity namespace changes require explicit supported recovery, never silent relinking or renewed setup; user errors and audit evidence exclude sensitive identity/session details. Integrated authenticated qualification is separately authorized and performed only in an isolated environment; planning readback covers placement, Add Video and setup-instruction persistence with reload and independent authorized browser view.

## 6. QA/release

Producer QA, governor admission, independent standard/adversarial GO on exact changed revision; concise report and reviewed source. Deployment/publication only separately authorized. Reuse valid unchanged tests and do not rerun dependencies unless impacted.

## Plan review disposition

Producer self-QA and governor admission completed. Both independent reviewers returned GO for exact P5 (P4 plus the explicit acceptance requirements above). This is acceptance of the documentary plan only, not proof of implementation, actual enrollment, Authentik integration, authenticated operation or deployment.

## Execution checkpoint — presentation source

The isolated presentational component and its 19 authored browser cases were reviewed independently against exact component SHA-256 `BB5954FE0E6E06BCB9F9192A721FB75F7688FA69F66707C0431ADB5C790E9D5D` and test SHA-256 `2A1EE5FC04D380FE098D739F6A01ADC8DD89614341CF06DB44C143375F704271`: standard GO and adversarial GO for source only. Targeted native TypeScript 7.0.2 strict noEmit and esbuild 0.28.1 browser bundle passed for that component and the unchanged UI primitives, using 15 exact lock-listed packages verified by archive integrity. Build receipt SHA-256 `B00953F003F75BF2000E90EDA5EB61D935A28E525C144167952DBCAA319D70B4`.

On 26 December 2026, all 19 original `OwnerSetupView` browser tests passed in Vitest 3.2.7 against an earlier private revision. The run used a normal Windows shell on the laptop with Chromium's sandbox explicitly enabled (`chromiumSandbox: true`). Playwright 1.63.0 launched Chromium headless shell 153.0.8010.12 (revision 1243). The Vitest report records 19 passed, zero failed, and zero skipped.

An earlier isolated DOM check ended at browser launch with `TargetClosedError` and executed zero tests. Its failure receipt SHA-256 is `FFE26A5EBFE31EB6B7B02A67ED162D8372492CAC8859974794C739750D2C4D83`.

This qualification covers the isolated presentational component and its browser tests. The full CVM build, production path, identity, authorization, enrollment, Authentik integration, and deployment remain outside this verification.

## Protected Chromium planning workflow

The exact fixture (SHA-256 `3b43102ed33671f4dc6114a34bdf15663c68a5ce89e2e0a599d907c04bbe526b`) passed 1/1 in protected Chromium for the selected fixture only. The full browser suite was outside this run. The earlier revision used for that run had the same application bytes as the published enrollment aggregate. The aggregate redacted a documentation reference. The run exited 0 without an out-of-memory failure. It moved an existing placement, added a video, and saved Unicode setup instructions. It verified the saved placement and instructions after remounting and asserted the exact requests with no unexpected requests. All data and business requests were mocked. Live authenticated persistence and production behavior remain unverified.

To reproduce, install the lock-pinned dependencies on Linux in a disposable workspace and provide the matching Playwright 1.63.0 Chromium headless shell (revision 1243). If it is missing, run `pnpm exec playwright install --only-shell chromium` from `apps/local`. In the existing `apps/local/vitest.browser.config.ts`, use `{ browser: "chromium", launch: { chromiumSandbox: true } }` for the Chromium instance to keep the sandbox enabled. From `apps/local` run:

```sh
pnpm exec vitest run --config vitest.browser.config.ts app/features/planning-diagram/planning-business-workflow-r2-corrected.browser.test.tsx --testTimeout=45000
```
