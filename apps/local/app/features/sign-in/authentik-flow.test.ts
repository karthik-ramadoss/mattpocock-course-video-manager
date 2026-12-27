import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authentikSettings,
  createAuthentikFlow,
} from "./authentik-flow.server";
import { connectAuthentik } from "./authentik-oidc.server";
import {
  AUTHENTIK_CALLBACK,
  AUTHENTIK_CONFIRM,
  AUTHENTIK_START,
} from "./authentik-paths";

vi.mock("./authentik-oidc.server", () => ({ connectAuthentik: vi.fn() }));

const origin = "https://cvm.example.test";
const settings = {
  issuer: "https://identity.example.test/application/o/cvm/",
  clientId: "cvm-fixture",
  clientSecret: "fixture-only",
  redirectUri: origin + AUTHENTIK_CALLBACK,
};
const identity = { issuer: settings.issuer, subject: "stable-subject" };
const loginCookie = "cvm_login=fixture; Secure; HttpOnly";

function setup() {
  const signIn = vi
    .fn<() => Promise<Response | null>>()
    .mockResolvedValue(null);
  const eligible = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  const complete = vi
    .fn<() => Promise<Response | null>>()
    .mockImplementation(
      async () =>
        new Response(null, {
          status: 302,
          headers: { "Set-Cookie": loginCookie, Location: "/" },
        })
    );
  const begin = vi.fn(async () => {
    const state = crypto.randomUUID();
    return {
      url: new URL(`https://identity.example.test/authorize?state=${state}`),
      attempt: {
        state,
        nonce: "fixture",
        codeVerifier: "fixture",
        expiresAt: Date.now() + 600_000,
      },
    };
  });
  const finish =
    vi.fn<Awaited<ReturnType<typeof connectAuthentik>>["finish"]>();
  finish.mockResolvedValue({ status: "verified", identity });
  vi.mocked(connectAuthentik).mockResolvedValue({ begin, finish });
  const flow = createAuthentikFlow(
    { signIn, eligible, complete },
    () => settings
  );
  return { flow, finish, signIn, eligible, complete };
}

function cookieOf(response: Response) {
  return response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
}

function callbackFor(response: Response, cookie = cookieOf(response)) {
  const providerUrl = new URL(response.headers.get("Location")!);
  const callback = new URL(settings.redirectUri);
  callback.searchParams.set("state", providerUrl.searchParams.get("state")!);
  callback.searchParams.set("code", "fixture-code");
  return new Request(callback, { headers: { Cookie: cookie } });
}

function confirmation(cookie: string, intent = "confirm", sender = origin) {
  return new Request(origin + AUTHENTIK_CONFIRM, {
    method: "POST",
    headers: { Cookie: cookie, Origin: sender },
    body: new URLSearchParams({
      intent,
      issuer: "untrusted",
      subject: "untrusted",
    }),
  });
}

const startRequest = () => new Request(origin + AUTHENTIK_START);
const location = (response: Response) => response.headers.get("Location");

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("Authentik browser handoff", () => {
  it("leaves the native sign-in available when OIDC is disabled or accessed on another origin", async () => {
    const { flow, signIn, eligible, complete } = setup();
    const off = createAuthentikFlow({ signIn, eligible, complete }, () => null);
    expect(authentikSettings({})).toBeNull();
    expect(location(await off.start(startRequest()))).toBe("/sign-in");
    expect(
      location(await off.callback(new Request(settings.redirectUri)))
    ).toBe("/sign-in");
    expect(
      location(
        await flow.start(
          new Request("http://cvm.example.test" + AUTHENTIK_START)
        )
      )
    ).toBe("/sign-in");
    expect(connectAuthentik).not.toHaveBeenCalled();
  });

  it("requires the initiating browser and matching state, and exchanges only once", async () => {
    const { flow, finish } = setup();
    const first = await flow.start(startRequest());
    const second = await flow.start(startRequest());
    expect(first.headers.get("Cache-Control")).toBe("no-store");
    expect(first.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(cookieOf(first)).toMatch(/^__Host-cvm_authentik=/);
    expect(first.headers.getSetCookie()[0]).toMatch(/HttpOnly/);
    expect(first.headers.getSetCookie()[0]).toMatch(/Secure/);
    expect(first.headers.getSetCookie()[0]).toMatch(/SameSite=Lax/);
    expect(first.headers.getSetCookie()[0]).not.toContain(
      new URL(first.headers.get("Location")!).searchParams.get("state")
    );
    expect(location(await flow.callback(callbackFor(first, "")))).toBe(
      "/sign-in?authentik=failed"
    );
    expect(
      location(await flow.callback(callbackFor(first, cookieOf(second))))
    ).toBe("/sign-in?authentik=failed");
    expect(finish).not.toHaveBeenCalled();

    const [a, b] = await Promise.all([
      flow.callback(callbackFor(first)),
      flow.callback(callbackFor(first)),
    ]);
    expect([location(a), location(b)].sort()).toEqual([
      AUTHENTIK_CONFIRM,
      "/sign-in?authentik=failed",
    ]);
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it("rejects expired and lost in-flight state without exchanging the code", async () => {
    const { flow, finish, signIn, eligible, complete } = setup();
    const started = await flow.start(startRequest());
    const restarted = createAuthentikFlow(
      { signIn, eligible, complete },
      () => settings
    );
    expect(location(await restarted.callback(callbackFor(started)))).toBe(
      "/sign-in?authentik=failed"
    );
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 600_000);
    expect(location(await flow.callback(callbackFor(started)))).toBe(
      "/sign-in?authentik=failed"
    );
    expect(finish).not.toHaveBeenCalled();
  });

  it("issues a native returning-owner session without offering enrollment", async () => {
    const { flow, signIn, eligible, complete } = setup();
    signIn.mockResolvedValue(
      new Response(null, { headers: { "Set-Cookie": loginCookie } })
    );
    const callback = await flow.callback(
      callbackFor(await flow.start(startRequest()))
    );
    expect(location(callback)).toBe("/");
    expect(callback.headers.getSetCookie()).toEqual([
      loginCookie,
      expect.stringMatching(/^__Host-cvm_authentik=;.*Max-Age=0/),
    ]);
    expect(eligible).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it("offers confirmation only to an eligible identity and ignores browser-submitted identity fields", async () => {
    const { flow, eligible, complete } = setup();
    eligible.mockResolvedValueOnce(false);
    const denied = await flow.callback(
      callbackFor(await flow.start(startRequest()))
    );
    expect(location(denied)).toBe("/sign-in?authentik=failed");

    const result = await flow.callback(
      callbackFor(await flow.start(startRequest()))
    );
    const cookie = cookieOf(result);
    expect(location(result)).toBe(AUTHENTIK_CONFIRM);
    expect(
      await flow.confirmation(
        new Request(origin + AUTHENTIK_CONFIRM, { headers: { Cookie: cookie } })
      )
    ).toBe(true);
    expect(complete).not.toHaveBeenCalled();
    expect(
      location(
        await flow.confirm(
          confirmation(cookie, "confirm", "https://other.example.test")
        )
      )
    ).toBe("/sign-in?authentik=failed");
    expect(location(await flow.confirm(confirmation("")))).toBe(
      "/sign-in?authentik=failed"
    );
    const [a, b] = await Promise.all([
      flow.confirm(confirmation(cookie)),
      flow.confirm(confirmation(cookie)),
    ]);
    expect([location(a), location(b)].sort()).toEqual([
      "/",
      "/sign-in?authentik=failed",
    ]);
    expect(
      [a, b]
        .find((response) => location(response) === "/")
        ?.headers.getSetCookie()
    ).toContain(loginCookie);
    expect(eligible).toHaveBeenCalledWith(identity);
    expect(complete).toHaveBeenCalledExactlyOnceWith(
      expect.any(Request),
      identity
    );
  });

  it("consumes a cancelled owner confirmation without creating a session", async () => {
    const { flow, complete } = setup();
    const result = await flow.callback(
      callbackFor(await flow.start(startRequest()))
    );
    const cookie = cookieOf(result);
    expect(location(await flow.confirm(confirmation(cookie, "cancel")))).toBe(
      "/sign-in?authentik=cancelled"
    );
    expect(location(await flow.confirm(confirmation(cookie)))).toBe(
      "/sign-in?authentik=failed"
    );
    expect(complete).not.toHaveBeenCalled();
  });
});
