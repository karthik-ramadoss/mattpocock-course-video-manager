import { createCookie } from "react-router";
import {
  connectAuthentik,
  type AuthentikIdentity,
} from "./authentik-oidc.server";
import { AUTHENTIK_CALLBACK, AUTHENTIK_CONFIRM } from "./authentik-paths";

type Settings = Parameters<typeof connectAuthentik>[0];
type Client = Awaited<ReturnType<typeof connectAuthentik>>;
type Attempt = Awaited<ReturnType<Client["begin"]>>["attempt"];

type Pending =
  | { kind: "callback"; expiresAt: number; attempt: Attempt; client: Client }
  | { kind: "confirmation"; expiresAt: number; identity: AuthentikIdentity };

interface OwnerAccounts {
  signIn(
    request: Request,
    identity: AuthentikIdentity
  ): Promise<Response | null>;
  eligible(identity: AuthentikIdentity): Promise<boolean>;
  complete(
    request: Request,
    identity: AuthentikIdentity
  ): Promise<Response | null>;
}

const browserCookie = createCookie("__Host-cvm_authentik", {
  path: "/",
  httpOnly: true,
  sameSite: "lax",
  secure: true,
});

export const authentikResponseHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function authentikSettings(env = process.env): Settings | null {
  const issuer = env.AUTHENTIK_ISSUER;
  const clientId = env.AUTHENTIK_CLIENT_ID;
  const clientSecret = env.AUTHENTIK_CLIENT_SECRET;
  const redirectUri = env.AUTHENTIK_REDIRECT_URI;
  if (!issuer || !clientId || !clientSecret || !redirectUri) return null;
  try {
    const callback = new URL(redirectUri);
    if (
      callback.protocol === "https:" &&
      callback.pathname === AUTHENTIK_CALLBACK &&
      callback.href === callback.origin + AUTHENTIK_CALLBACK
    ) {
      return { issuer, clientId, clientSecret, redirectUri };
    }
  } catch {
    // An incomplete or invalid configuration leaves the integration disabled.
  }
  return null;
}

function settingsFor(request: Request, settings: Settings | null) {
  return settings &&
    new URL(request.url).origin === new URL(settings.redirectUri).origin
    ? settings
    : null;
}

export function authentikEnabled(request: Request): boolean {
  return settingsFor(request, authentikSettings()) !== null;
}

type SignInNotice = "cancelled" | "failed" | "unavailable";

export function authentikNotice(request: Request): string | null {
  switch (new URL(request.url).searchParams.get("authentik")) {
    case "cancelled":
      return "Authentik sign-in was cancelled.";
    case "failed":
      return "Authentik sign-in could not finish. Try again or use your existing sign-in method.";
    case "unavailable":
      return "Authentik sign-in is unavailable. Try again later or use your existing sign-in method.";
    default:
      return null;
  }
}

function redirectTo(
  location: string,
  cookie?: string,
  session?: Response
): Response {
  const headers = new Headers(session?.headers);
  for (const [name, value] of Object.entries(authentikResponseHeaders)) {
    headers.set(name, value);
  }
  headers.set("Location", location);
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

const clearedBrowserCookie = () => browserCookie.serialize("", { maxAge: 0 });
const signInPage = (notice?: SignInNotice, cookie?: string) =>
  redirectTo(notice ? `/sign-in?authentik=${notice}` : "/sign-in", cookie);

export function createAuthentikFlow(
  accounts: OwnerAccounts,
  readSettings: () => Settings | null = authentikSettings
) {
  // A restart drops in-flight attempts. The owner binding and login remain in CVM.
  const pending = new Map<string, Pending>();
  const maxPending = 256;

  async function readPending(request: Request) {
    const key: unknown = await browserCookie.parse(
      request.headers.get("Cookie")
    );
    if (typeof key !== "string") return null;
    const entry = pending.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      pending.delete(key);
      return null;
    }
    return { key, entry };
  }

  async function remember(entry: Pending) {
    const now = Date.now();
    for (const [key, value] of pending) {
      if (value.expiresAt <= now) pending.delete(key);
    }
    if (entry.expiresAt <= now || pending.size >= maxPending) return null;
    const key = crypto.randomUUID();
    pending.set(key, entry);
    return browserCookie.serialize(key, {
      maxAge: Math.ceil((entry.expiresAt - now) / 1000),
    });
  }

  return {
    async start(request: Request): Promise<Response> {
      const settings = settingsFor(request, readSettings());
      if (!settings) return signInPage();
      try {
        const client = await connectAuthentik(settings);
        const { url, attempt } = await client.begin();
        const previous = await readPending(request);
        if (previous) pending.delete(previous.key);
        const cookie = await remember({
          kind: "callback",
          client,
          attempt,
          expiresAt: attempt.expiresAt,
        });
        return cookie
          ? redirectTo(url.href, cookie)
          : signInPage("unavailable");
      } catch {
        return signInPage("unavailable");
      }
    },

    async callback(request: Request): Promise<Response> {
      if (!settingsFor(request, readSettings())) return signInPage();
      const url = new URL(request.url);
      const states = url.searchParams.getAll("state");
      const match = await readPending(request);
      if (
        url.pathname !== AUTHENTIK_CALLBACK ||
        match?.entry.kind !== "callback" ||
        states.length !== 1 ||
        states[0] !== match.entry.attempt.state ||
        !pending.delete(match.key)
      ) {
        return signInPage("failed");
      }
      const cleared = await clearedBrowserCookie();
      try {
        const { client, attempt, expiresAt } = match.entry;
        const result = await client.finish(url, attempt);
        if (result.status !== "verified")
          return signInPage(result.status, cleared);

        const session = await accounts.signIn(request, result.identity);
        if (session) return redirectTo("/", cleared, session);
        if (!(await accounts.eligible(result.identity)))
          return signInPage("failed", cleared);

        const cookie = await remember({
          kind: "confirmation",
          identity: result.identity,
          expiresAt,
        });
        return cookie
          ? redirectTo(AUTHENTIK_CONFIRM, cookie)
          : signInPage("failed", cleared);
      } catch {
        return signInPage("unavailable", cleared);
      }
    },

    async confirmation(request: Request): Promise<boolean> {
      if (!settingsFor(request, readSettings())) return false;
      const match = await readPending(request);
      return match?.entry.kind === "confirmation";
    },

    async confirm(request: Request): Promise<Response> {
      if (!settingsFor(request, readSettings())) return signInPage();
      if (
        request.method !== "POST" ||
        request.headers.get("Origin") !== new URL(request.url).origin
      ) {
        return signInPage("failed");
      }
      const intent = (await request.formData().catch(() => null))?.get(
        "intent"
      );
      if (intent !== "confirm" && intent !== "cancel")
        return signInPage("failed");
      const match = await readPending(request);
      if (match?.entry.kind !== "confirmation" || !pending.delete(match.key)) {
        return signInPage("failed");
      }
      const cleared = await clearedBrowserCookie();
      if (intent === "cancel") return signInPage("cancelled", cleared);
      try {
        const session = await accounts.complete(request, match.entry.identity);
        return session
          ? redirectTo("/", cleared, session)
          : signInPage("failed", cleared);
      } catch {
        return signInPage("unavailable", cleared);
      }
    },
  };
}
