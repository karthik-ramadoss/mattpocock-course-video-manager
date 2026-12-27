import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectAuthentik } from "./authentik-oidc.server";

const settings = {
  issuer: "https://identity.example.test/application/o/cvm/",
  clientId: "cvm-test",
  clientSecret: "fixture-only",
  redirectUri: "https://cvm.example.test/auth/callback",
};
const discovery = `${settings.issuer}.well-known/openid-configuration`;
const authorizationEndpoint = "https://identity.example.test/application/o/authorize/";
const tokenEndpoint = "https://identity.example.test/application/o/token/";
const jwksUri = `${settings.issuer}jwks/`;
const signingKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherKey = generateKeyPairSync("rsa", { modulusLength: 2048 });

function makeIdToken(nonce: string, overrides: Record<string, unknown>, wrongKey: boolean) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: "RS256", kid: "fixture", typ: "JWT" });
  const payload = encode({
    iss: settings.issuer,
    sub: "persistent-subject",
    aud: settings.clientId,
    iat: now,
    exp: now + 120,
    nonce,
    ...overrides,
  });
  const body = `${header}.${payload}`;
  const signature = sign("RSA-SHA256", Buffer.from(body), (wrongKey ? otherKey : signingKey).privateKey);
  return `${body}.${signature.toString("base64url")}`;
}

function fakeProvider(discoveredIssuer = settings.issuer) {
  const tokenResponse = vi.fn<() => Response>();
  const fetch = vi.fn(async (input: string, _init: RequestInit) => {
    switch (input) {
      case discovery:
        return Response.json({
          issuer: discoveredIssuer,
          authorization_endpoint: authorizationEndpoint,
          token_endpoint: tokenEndpoint,
          jwks_uri: jwksUri,
          id_token_signing_alg_values_supported: ["RS256"],
          code_challenge_methods_supported: ["S256"],
        });
      case tokenEndpoint:
        return tokenResponse();
      case jwksUri:
        return Response.json({
          keys: [{ ...signingKey.publicKey.export({ format: "jwk" }), kid: "fixture", alg: "RS256" }],
        });
      default:
        throw new Error("Unexpected fixture endpoint");
    }
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, tokenResponse };
}

async function signIn() {
  const provider = fakeProvider();
  const client = await connectAuthentik(settings);
  const { url, attempt } = await client.begin();
  const callback = new URL(settings.redirectUri);
  callback.search = new URLSearchParams({ code: "fixture-code", state: attempt.state }).toString();
  const respond = (overrides = {}, wrongKey = false) =>
    provider.tokenResponse.mockImplementation(() =>
      Response.json({
        access_token: "fixture-token",
        token_type: "Bearer",
        id_token: makeIdToken(attempt.nonce, overrides, wrongKey),
      })
    );
  return { ...provider, client, url, attempt, callback, respond };
}

afterEach(() => vi.unstubAllGlobals());

describe("Authentik OIDC", () => {
  it("redirects with state, nonce and PKCE, then returns only the verified identity", async () => {
    const { fetch, client, url, attempt, callback, respond } = await signIn();
    const challenge = createHash("sha256").update(attempt.codeVerifier).digest("base64url");
    expect(`${url.origin}${url.pathname}`).toBe(authorizationEndpoint);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: settings.clientId,
      redirect_uri: settings.redirectUri,
      response_type: "code",
      scope: "openid",
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });

    respond({ name: "Renamed fixture", email: "renamed@example.test" });
    expect(await client.finish(callback, attempt)).toEqual({
      status: "verified",
      identity: { issuer: settings.issuer, subject: "persistent-subject" },
    });
    const request = fetch.mock.calls.find(([url]) => url === tokenEndpoint)?.[1];
    expect((request?.body as URLSearchParams).get("code_verifier")).toBe(attempt.codeVerifier);
    expect((request?.body as URLSearchParams).get("redirect_uri")).toBe(settings.redirectUri);
    const [scheme, encoded] = new Headers(request?.headers).get("authorization")!.split(" ");
    expect(scheme).toBe("Basic");
    const credentials = Buffer.from(encoded!, "base64").toString().split(":");
    expect(credentials.map(decodeURIComponent)).toEqual([settings.clientId, settings.clientSecret]);
  });

  it.each([
    { nonce: "wrong-nonce" },
    { iss: "https://other.example.test/" },
    { aud: "other-client" },
    { exp: 1 },
    { sub: "" },
  ])("rejects invalid identity claims %j", async (claims) => {
    const { client, attempt, callback, respond } = await signIn();
    respond(claims);
    expect(await client.finish(callback, attempt)).toEqual({ status: "failed" });
  });

  it("rejects a token whose signature does not match the provider key", async () => {
    const { client, attempt, callback, respond } = await signIn();
    respond({}, true);
    expect(await client.finish(callback, attempt)).toEqual({ status: "failed" });
  });

  it("rejects the wrong callback, expired attempt, and wrong or duplicate state before exchange", async () => {
    const { client, attempt, callback, tokenResponse } = await signIn();
    expect(await client.finish(new URL("/wrong", callback), attempt)).toEqual({ status: "failed" });
    expect(await client.finish(callback, { ...attempt, expiresAt: 1 })).toEqual({ status: "failed" });
    callback.searchParams.set("state", "wrong-state");
    expect(await client.finish(callback, attempt)).toEqual({ status: "failed" });
    callback.searchParams.append("state", attempt.state);
    expect(await client.finish(callback, attempt)).toEqual({ status: "failed" });
    expect(tokenResponse).not.toHaveBeenCalled();
  });

  it("requires valid state on a cancellation and excludes provider error text", async () => {
    const { client, attempt, callback, tokenResponse } = await signIn();
    callback.searchParams.delete("code");
    callback.searchParams.set("error", "access_denied");
    callback.searchParams.set("error_description", "private fixture details");
    expect(await client.finish(callback, attempt)).toEqual({ status: "cancelled" });
    callback.searchParams.set("state", "wrong-state");
    expect(await client.finish(callback, attempt)).toEqual({ status: "failed" });
    expect(tokenResponse).not.toHaveBeenCalled();
  });

  it("reports provider outages without returning provider details", async () => {
    const { client, attempt, callback, tokenResponse } = await signIn();
    tokenResponse.mockImplementation(() => new Response("private fixture details", { status: 503 }));
    expect(await client.finish(callback, attempt)).toEqual({ status: "unavailable" });
  });

  it("refuses a mismatched discovery issuer and insecure configuration", async () => {
    const { fetch } = fakeProvider("https://other.example.test/");
    await expect(connectAuthentik(settings)).rejects.toThrow("Authentik sign-in is unavailable");
    fetch.mockClear();
    await expect(connectAuthentik({ ...settings, redirectUri: "http://cvm.example.test/callback" }))
      .rejects.toThrow("Authentik sign-in is unavailable");
    expect(fetch).not.toHaveBeenCalled();
  });
});
