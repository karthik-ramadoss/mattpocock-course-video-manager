import * as oidc from "openid-client";

interface AuthentikSettings {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
}

export interface AuthentikIdentity {
  readonly issuer: string;
  readonly subject: string;
}

interface AuthorizationAttempt {
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
  readonly expiresAt: number;
}

type SignInResult =
  | { readonly status: "verified"; readonly identity: AuthentikIdentity }
  | { readonly status: "cancelled" | "failed" | "unavailable" };

const attemptLifetimeMs = 10 * 60 * 1000;
const requestTimeoutSeconds = 10;

function httpsUrl(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("Invalid Authentik URL");
  }
  return url;
}

function signInFailure(error: unknown): SignInResult {
  if (error instanceof oidc.AuthorizationResponseError && error.error === "access_denied") {
    return { status: "cancelled" };
  }
  if (
    error instanceof TypeError ||
    (error instanceof oidc.ClientError && error.code === "OAUTH_TIMEOUT") ||
    (error instanceof oidc.ClientError &&
      error.cause instanceof Response &&
      error.cause.status >= 500)
  ) {
    return { status: "unavailable" };
  }
  return { status: "failed" };
}

export async function connectAuthentik(settings: AuthentikSettings) {
  let config: oidc.Configuration;
  let redirect: URL;
  try {
    const issuer = httpsUrl(settings.issuer);
    redirect = httpsUrl(settings.redirectUri);
    if (!settings.clientId.trim() || !settings.clientSecret) {
      throw new Error("Missing Authentik client credentials");
    }
    config = await oidc.discovery(
      issuer,
      settings.clientId,
      undefined,
      oidc.ClientSecretBasic(settings.clientSecret),
      { timeout: requestTimeoutSeconds, execute: [oidc.enableNonRepudiationChecks] }
    );
    if (config.serverMetadata().issuer !== settings.issuer) {
      throw new Error("Unexpected Authentik issuer");
    }
  } catch {
    // Discovery errors can contain provider metadata. Keep them out of callers' logs.
    throw new Error("Authentik sign-in is unavailable");
  }

  return {
    async begin() {
      const attempt: AuthorizationAttempt = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        codeVerifier: oidc.randomPKCECodeVerifier(),
        expiresAt: Date.now() + attemptLifetimeMs,
      };
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: redirect.href,
        scope: "openid",
        state: attempt.state,
        nonce: attempt.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(attempt.codeVerifier),
        code_challenge_method: "S256",
      });
      return { url, attempt };
    },

    // The route must take this attempt from browser-bound, single-use server state.
    async finish(callback: URL, attempt: AuthorizationAttempt): Promise<SignInResult> {
      if (
        callback.origin !== redirect.origin ||
        callback.pathname !== redirect.pathname ||
        callback.username ||
        callback.password ||
        callback.hash ||
        attempt.expiresAt <= Date.now()
      ) {
        return { status: "failed" };
      }

      try {
        const tokens = await oidc.authorizationCodeGrant(config, callback, {
          pkceCodeVerifier: attempt.codeVerifier,
          expectedState: attempt.state,
          expectedNonce: attempt.nonce,
          idTokenExpected: true,
        });
        const claims = tokens.claims();
        if (claims?.iss === settings.issuer && claims.sub) {
          return { status: "verified", identity: { issuer: claims.iss, subject: claims.sub } };
        }
        return { status: "failed" };
      } catch (error) {
        return signInFailure(error);
      }
    },
  };
}
