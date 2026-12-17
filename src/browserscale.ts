import { createGrpcTransport } from "@connectrpc/connect-node";
import { CloudBrowser } from "./client.ts";
import { BrowserScaleError } from "./errors.ts";
import {
  RentApi,
  RentError,
  rentBody,
  sessionFromJson,
  type RentOptions,
  type Session,
} from "./rent.ts";
import type { SessionUsage } from "./types.ts";

const defaultEndpoint = "https://api.browserscale.cloud";

/** How a {@link Browserscale} client reaches the rent API. */
export interface BrowserscaleOptions {
  /**
   * Another deployment of the rent API than `https://api.browserscale.cloud`,
   * as its base URL.
   */
  endpoint?: string;
  /**
   * The `fetch` the rent API is called with, for a transport of your own: a
   * corporate proxy, a timeout, a test server. The browsers themselves are
   * driven over gRPC and are not affected.
   */
  fetch?: typeof fetch;
}

/**
 * Browserscale rents browsers for one API key and finds the ones the key
 * holds.
 *
 * It is the way into the SDK: {@link Browserscale.rent} gives a
 * {@link CloudBrowser}, {@link Browserscale.sessions} lists what runs,
 * {@link Browserscale.connect} attaches to one of them. A client holds no
 * connection of its own.
 *
 * The API key stays with the client: it rents, lists and stops, and is what
 * a session's cost goes to. The browser itself is driven with a session
 * token, which each session gets at its rent and which opens that session
 * alone. So a session can be handed to code that must not hold the key -
 * see {@link CloudBrowser.getSessionToken} and {@link connectSession}.
 *
 * @example
 * const client = new Browserscale(process.env.BROWSERSCALE_API_KEY!);
 *
 * const browser = await client.rent();
 * try {
 *   const page = await browser.createPage();
 *   await page.navigate("https://example.com");
 * } finally {
 *   await browser.stopBrowser();
 * }
 */
export class Browserscale {
  private readonly apiKey: string;
  private readonly api: RentApi;

  /**
   * @param apiKey - the key from your panel; every rent is made and billed in its name
   * @param options - optional endpoint and fetch
   */
  constructor(apiKey: string, options: BrowserscaleOptions = {}) {
    this.apiKey = apiKey;
    this.api = new RentApi(options.endpoint ?? defaultEndpoint, options.fetch);
  }

  /**
   * Rents a browser and returns it connected.
   *
   * The session is billed from here until {@link CloudBrowser.stopBrowser} or
   * the end of its duration, whichever comes first.
   *
   * @param options - what the rent asks for; without any it is a browser on a new device for ten minutes
   *
   * @returns CloudBrowser to drive the session with; {@link CloudBrowser.getIdentity} says which device it is
   *
   * Rejects with a {@link RentError} carrying the API's code when the rent is
   * refused - `INVALID_PROXY`, `NO_CAPACITY_AVAILABLE`,
   * `INSUFFICIENT_CREDITS`, ... - and with the error `fetch` gave when the
   * API cannot be reached.
   *
   * @example
   * const browser = await client.rent({
   *   durationSeconds: 30 * 60,
   *   proxy: { host: "proxy.example.com", port: 8080, username: "user", password: "pass" },
   * });
   * const token = browser.getIdentity().token; // keep it to be this device again
   */
  async rent(options: RentOptions = {}): Promise<CloudBrowser> {
    return await open(this.api, this.apiKey, rentBody(this.apiKey, options), options.signal);
  }

  /**
   * Lists the sessions the client's key holds, oldest first.
   *
   * Use it to find sessions the process lost - after a restart, or from
   * another machine. Without it a rental is only reachable through the handle
   * that created it, so a crash between rent and stop leaves a paid session
   * running with nothing able to name it.
   *
   * Only live sessions are listed; a stopped one is gone, not reported as
   * ended.
   *
   * @returns the running sessions, oldest first; empty when the key holds none
   *
   * Rejects with a {@link RentError} when the API refuses the call. A key
   * without running sessions is an empty list, not a failure.
   *
   * @example
   * for (const s of await client.sessions()) {
   *   console.log(s.id, s.country, s.expiresAt);
   * }
   */
  async sessions(): Promise<Session[]> {
    const now = Date.now();
    return (await this.api.sessions(this.apiKey)).map((s) => sessionFromJson(s, now));
  }

  /**
   * Attaches to a running session of the client's key.
   *
   * {@link CloudBrowser.stopBrowser} on the returned handle ends the session,
   * as on the handle that rented it.
   *
   * @param sessionId - {@link Session.id} of {@link Browserscale.sessions}, or `getSessionId()` of the handle that rented it
   *
   * @returns CloudBrowser attached to the session
   *
   * Rejects with a {@link RentError} with `SESSION_NOT_FOUND` when the key
   * holds no running session by that id.
   *
   * @example
   * const [first] = await client.sessions();
   * const browser = await client.connect(first.id);
   */
  async connect(sessionId: string): Promise<CloudBrowser> {
    const now = Date.now();
    const found = (await this.api.sessions(this.apiKey))
      .map((s) => sessionFromJson(s, now))
      .find((s) => s.id === sessionId);
    if (!found) throw new RentError("connect", "SESSION_NOT_FOUND");
    const token = await this.api.sessionToken("connect", this.apiKey, found.id);
    const transport = createGrpcTransport({ baseUrl: grpcBaseUrl(found.grpcUrl) });
    return new CloudBrowser(
      transport,
      found.id,
      token,
      () => this.api.stop(this.apiKey, found.id),
      found.identity,
      found.grpcUrl,
      found.isolation,
    );
  }

  /**
   * Returns a further token for a running session of the client's key, to
   * pass on to whoever is to drive that session.
   *
   * The token drives the one session and nothing else: it cannot rent, list
   * or stop, and it ends with the session. The receiver attaches with
   * {@link connectSession}, which also takes the session's id and gRPC URL
   * ({@link CloudBrowser.getGrpcUrl} of a handle on it). The handle a rent
   * returns already carries a token, {@link CloudBrowser.getSessionToken};
   * this is for a session there is no handle on, or to give each receiver a
   * token of its own.
   *
   * @param sessionId - {@link Session.id} or `getSessionId()` of the session
   *
   * @returns the token; it is not shown again
   *
   * Rejects with a {@link RentError} with `SESSION_NOT_FOUND` when the key
   * holds no running session by that id.
   *
   * @example
   * const token = await client.sessionToken(browser.getSessionId());
   */
  async sessionToken(sessionId: string): Promise<string> {
    return await this.api.sessionToken("sessionToken", this.apiKey, sessionId);
  }

  /**
   * Ends a session by its id, without a handle on it.
   *
   * @param sessionId - id of the session to end
   *
   * @returns SessionUsage what the session consumed over its whole life;
   *   undefined when the server could not report it
   *
   * Rejects with a {@link RentError} when the API refuses the call, with
   * `SESSION_NOT_FOUND` for a session that is already gone.
   *
   * @example
   * const usage = await client.stop(sessionId);
   */
  async stop(sessionId: string): Promise<SessionUsage | undefined> {
    return await this.api.stop(this.apiKey, sessionId);
  }

  /**
   * Ends every session the client's key holds.
   *
   * The blunt instrument, for cleaning up after a run that leaked sessions -
   * a crashed worker pool, an interrupted test. It ends sessions this process
   * never created, including ones another machine is using, so it is not a
   * way to tidy up "my" sessions in a shared account.
   *
   * @returns how many sessions were stopped
   *
   * Rejects with a {@link RentError} when the API refuses the call.
   *
   * @example
   * const stopped = await client.stopAll();
   */
  async stopAll(): Promise<number> {
    return await this.api.stopAll(this.apiKey);
  }
}

// Rents and connects.
async function open(
  api: RentApi,
  apiKey: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<CloudBrowser> {
  const rented = await api.rent(body, signal);
  if (!rented.sessionToken) {
    // Nothing could drive the session, and it is paid for either way.
    await api.stop(apiKey, rented.sessionId).catch(() => undefined);
    throw new BrowserScaleError(
      `rent failed: the API at ${api.endpoint} returned no session token; it is older than this SDK`,
    );
  }
  const asked = typeof body.isolation === "string" ? body.isolation : "";
  if (rented.isolation !== asked) {
    // An API from before isolations ignores the option and rents a browser
    // like every other, which is not what was asked for.
    await api.stop(apiKey, rented.sessionId).catch(() => undefined);
    throw new RentError(
      "rent",
      "ISOLATION_UNAVAILABLE",
      `the API at ${api.endpoint} rented a browser without the isolation "${asked}", it is older than this SDK; the session was stopped`,
    );
  }
  const transport = createGrpcTransport({ baseUrl: grpcBaseUrl(rented.grpcUrl) });
  return new CloudBrowser(
    transport,
    rented.sessionId,
    rented.sessionToken,
    () => api.stop(apiKey, rented.sessionId),
    rented.identity,
    rented.grpcUrl,
    rented.isolation,
  );
}

/**
 * Attaches to a running session with a session token alone, without the API
 * key of the account that rented it.
 *
 * This is the side a session is handed to. Whoever rented it passes on three
 * values - {@link CloudBrowser.getGrpcUrl}, {@link CloudBrowser.getSessionId}
 * and a token, {@link CloudBrowser.getSessionToken} or a further one from
 * {@link Browserscale.sessionToken} - and the receiver drives the session
 * with them. The token opens that one session and nothing else of the
 * account: it cannot rent, list, or stop.
 *
 * Nothing is sent yet; a token the session does not hold shows in the first
 * call, as an error with `INVALID_SESSION_TOKEN`. The handle knows only what
 * it was given, so {@link CloudBrowser.getIdentity} is empty on it, and its
 * {@link CloudBrowser.stopBrowser} leaves the session running.
 *
 * @param grpcUrl - the session's gRPC endpoint, `getGrpcUrl()` of the handle that rented it
 * @param sessionId - `getSessionId()` of the session
 * @param sessionToken - a token of that session
 *
 * @returns CloudBrowser attached to the session
 *
 * Throws a {@link BrowserScaleError} when a value is missing.
 *
 * @example
 * // The renting side, which holds the API key:
 * const handOver = {
 *   grpcUrl: browser.getGrpcUrl(),
 *   sessionId: browser.getSessionId(),
 *   sessionToken: browser.getSessionToken(),
 * };
 *
 * // The driving side, which gets only these three:
 * const browser = connectSession(handOver.grpcUrl, handOver.sessionId, handOver.sessionToken);
 * const page = await browser.focusedPage();
 */
export function connectSession(grpcUrl: string, sessionId: string, sessionToken: string): CloudBrowser {
  if (!grpcUrl || !sessionId || !sessionToken) {
    throw new BrowserScaleError("connectSession takes the session's gRPC URL, its id and a session token");
  }
  const transport = createGrpcTransport({ baseUrl: grpcBaseUrl(grpcUrl) });
  return new CloudBrowser(transport, sessionId, sessionToken, undefined, undefined, grpcUrl);
}

// Maps the rent response's gRPC URL to a transport base URL. The scheme
// signals transport security: grpcs:// dials TLS, grpc:// (or no scheme,
// for older servers) dials plaintext.
function grpcBaseUrl(grpcUrl: string): string {
  if (grpcUrl.startsWith("grpcs://")) return `https://${grpcUrl.slice("grpcs://".length)}`;
  if (grpcUrl.startsWith("grpc://")) return `http://${grpcUrl.slice("grpc://".length)}`;
  return `http://${grpcUrl}`;
}
