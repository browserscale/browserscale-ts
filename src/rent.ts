import { BrowserScaleError } from "./errors.ts";
import type { ProxyScheme } from "./config.ts";
import type { SessionUsage } from "./types.ts";
import { sessionUsageFromJson } from "./internal/convert.ts";

/**
 * A proxy a session sends its traffic through: the one given to
 * {@link Browserscale.rent}, and the one
 * {@link CloudBrowser.getClientIdentity} reports back.
 */
export interface Proxy {
  /**
   * `"http"` (also when omitted) or `"socks5"`. A SOCKS5 proxy always
   * resolves host names itself, so `"socks5h"` means the same.
   */
  scheme?: ProxyScheme | "socks5h" | (string & {});
  host: string;
  port: number;
  /** Omit username and password for a proxy that asks for none. */
  username?: string;
  password?: string;
  /**
   * The `"host:port"` of a MASQUE proxy (CONNECT-UDP, RFC 9298) that carries
   * the session's HTTP/3, with the same username and password. It has to
   * leave from the same exit IP as the proxy, so the browser shows one
   * address; the rent is refused when they differ. Without one, HTTP/3 goes
   * over the proxy as TCP instead.
   */
  masque?: string;
}

/**
 * {@link RentOptions.gpu} left out: a graphics card of whichever model.
 */
export const AnyGPU = "";
/**
 * {@link RentOptions.gpu} for a session without a graphics card of its own.
 */
export const NoGPU = "none";
/**
 * {@link RentOptions.isolation} for a session whose browser process is its
 * own and runs inside a Windows process container.
 */
export const IsolationContainer = "container";
/** The limit, in seconds, of a rent whose {@link RentOptions} name none. */
export const DefaultRentSeconds = 600;
/**
 * {@link RentOptions.durationSeconds} for a session without a limit. Accounts
 * may be held to a longest duration, which refuses it.
 */
export const UntilStopped = -1;

/**
 * What a rent asks for. Everything is optional: `{}` is a browser on a new
 * device for ten minutes.
 */
export interface RentOptions {
  /**
   * The limit, in seconds, after which the session ends on its own. It is
   * billed by use, so a session stopped earlier costs what it ran. Omitted
   * is {@link DefaultRentSeconds}, {@link UntilStopped} is no limit.
   */
  durationSeconds?: number;
  /**
   * Your own proxy for the session's traffic, as an object or as the URL a
   * provider hands out (see {@link parseProxy}). Without one the session
   * gets a managed proxy in `country`, where the deployment has them.
   */
  proxy?: Proxy | string;
  /**
   * The session's country as an ISO 3166 code, e.g. `"DE"`: its languages,
   * locale and keyboard layout, and the country of a managed proxy. With a
   * proxy of your own leave it out: it follows the exit IP then.
   */
  country?: string;
  /**
   * An IANA timezone, e.g. `"Europe/Berlin"`. Omitted follows the country or
   * the exit IP.
   */
  timezone?: string;
  /**
   * The token of an earlier session, `browser.getIdentity().token`, to be
   * that device again: the same cores and memory, the same mouse and
   * keyboard and the hand on them, and a graphics card of the same model
   * where one has room. Omitted is a new device.
   */
  identity?: string;
  /**
   * The graphics card the session would like to render on. Every session
   * gets one unless it asks for none.
   *
   * Omitted, which is {@link AnyGPU}, is whichever card has room, or the
   * model `identity` had. A name is that model, as {@link Identity.gpu}
   * gave it, e.g. `"NVIDIA GeForce RTX 4070 Ti"`: a model whose cards are
   * all taken gives another one, and {@link Identity.gpuChanged} says so; a
   * name no card goes by is refused with `UNKNOWN_GPU`. {@link NoGPU} is a
   * session without a card, on a machine that has none.
   */
  gpu?: string;
  /**
   * Keeps the session's browser apart from the other sessions on its
   * machine.
   *
   * Omitted is a browser like every other: each of its pages runs in a
   * sandboxed process of its own, and the browser process behind them is
   * one several sessions share. {@link IsolationContainer} gives the
   * session a browser process of its own, inside a Windows process
   * container, with the page sandbox unchanged: nothing of another session
   * is in that process, and what gets out of a page's sandbox is still
   * inside the container.
   *
   * Such a session starts a few tenths of a second slower and has prices of
   * its own. An account whose prices have none for it is refused with
   * `ISOLATION_NOT_OFFERED`, and a rent no machine can give it to right now
   * with `ISOLATION_UNAVAILABLE`. Pages see no difference.
   */
  isolation?: string;
  /** Ends the rent call early; the session is released if it was created. */
  signal?: AbortSignal;
}

/**
 * What the pages of a session see of its device and of where it is, with the
 * token that brings the device back.
 *
 * The device is what stays: `token` and what it stands for. The region
 * (`country`, `locale`, `timezone`, `languages`, `keyboardLayout`) comes from
 * the rent's country and proxy and is told here as it applies, but a later
 * rent with the same token is free to be somewhere else.
 */
export interface Identity {
  /**
   * What {@link RentOptions.identity} takes to get this device again. It is
   * the whole of it: there is nothing to keep beside the string.
   */
  token: string;
  /** `navigator.hardwareConcurrency`. */
  cores: number;
  /** `navigator.deviceMemory`. */
  memoryGB: number;
  /** `screen.width` and `screen.height`. */
  screenWidth: number;
  screenHeight: number;
  /**
   * The model of the graphics card the session renders on, as its driver
   * names it; empty for a session without a card of its own.
   */
  gpu: string;
  /**
   * The rent asked for another card than `gpu`, by its token or by name, and
   * did not get it: no card of that model had room.
   */
  gpuChanged: boolean;
  /** The country whose languages, locale and keyboard apply. */
  country: string;
  locale: string;
  timezone: string;
  /** `navigator.languages`, in order. */
  languages: string[];
  /** The Windows layout the session types on, as its KLID, e.g. `"00000407"`. */
  keyboardLayout: string;
  userAgent: string;
  /**
   * How often the session's mouse and keyboard report per second, which a
   * page sees in the timing of their events.
   */
  mouseRate: number;
  keyboardRate: number;
}

/** A running session as {@link Browserscale.sessions} lists it. */
export interface Session {
  /** What {@link Browserscale.connect} and {@link Browserscale.stop} take. */
  id: string;
  startedAt: Date;
  /** The limit the session was rented with in seconds, 0 for none. */
  durationSeconds: number;
  /** When the session ends on its own; undefined for one without a limit. */
  expiresAt?: Date;
  country: string;
  timezone: string;
  /** The host of the session's proxy. */
  proxyHost: string;
  /** The address the session's traffic leaves from. */
  publicIp: string;
  /**
   * The device the session is; its `token` is empty on a deployment that
   * does not list it yet.
   */
  identity: Identity;
  /** {@link RentOptions.isolation} of the session's rent, `""` without one. */
  isolation: string;
  /** The endpoint the session is driven from. */
  grpcUrl: string;
}

/** The call of the rent API a {@link RentError} is about. */
export type RentOp = "rent" | "stop" | "stopAll" | "sessions" | "connect" | "sessionToken";

/**
 * The codes of a {@link RentError}. Codes are added over time, so handle the
 * ones you know and treat the rest as a failure.
 */
export type RentErrorCode =
  // The key: missing, unknown, of a suspended account, or of one without a
  // feature the rent needs.
  | "API_KEY_REQUIRED"
  | "INVALID_API_KEY"
  | "ACCOUNT_SUSPENDED"
  | "FEATURE_NOT_ENABLED"
  // The account: its balance does not carry another browser, or it runs as
  // many as it may at once.
  | "INSUFFICIENT_CREDITS"
  | "SESSION_LIMIT_REACHED"
  // The options: a duration the account may not rent for, an identity token
  // that is none, a graphics card by a name none goes by, an isolation
  // there is not, and one the account's prices have none for.
  | "INVALID_RENT_DURATION"
  | "INVALID_FINGERPRINT"
  | "UNKNOWN_GPU"
  | "INVALID_ISOLATION"
  | "ISOLATION_NOT_OFFERED"
  // The proxy: one that cannot be a proxy as given, none on a deployment
  // without managed proxies, one that did not connect, one that stopped
  // answering while the browser was built, an exit IP another account is
  // on, and a proxy that could not be checked right now.
  | "INVALID_PROXY"
  | "PROXY_SERVER_NOT_CONFIGURED"
  | "PROXY_CONNECTION_FAILED"
  | "PROXY_NOT_READY"
  | "PROXY_IP_IN_USE"
  | "PROXY_CHECK_UNAVAILABLE"
  // The service, all of them worth another try later.
  | "NO_CAPACITY_AVAILABLE"
  | "ISOLATION_UNAVAILABLE"
  | "BROWSER_CREATION_FAILED"
  | "RENTS_PAUSED"
  | "MAINTENANCE"
  | "SERVER_SHUTTING_DOWN"
  | "SERVICE_UNAVAILABLE"
  // A session: the key holds none by that id, or it is another account's.
  | "SESSION_NOT_FOUND"
  | "UNAUTHORIZED"
  | (string & {});

const failed: Record<RentOp, string> = {
  rent: "rent failed",
  stop: "stop failed",
  stopAll: "stop all failed",
  sessions: "list failed",
  connect: "connect failed",
  sessionToken: "session token failed",
};

/**
 * The rent API refusing a call: a rent, a stop, a listing. Narrow to it and
 * branch on `code`:
 *
 *   try {
 *     browser = await client.rent({ proxy });
 *   } catch (e) {
 *     if (e instanceof RentError && e.code === "NO_CAPACITY_AVAILABLE") {
 *       // try again later
 *     } else throw e;
 *   }
 *
 * An API that cannot be reached at all rejects with the error `fetch` gave
 * instead.
 */
export class RentError extends BrowserScaleError {
  /** The call that was refused. */
  readonly op: RentOp;
  /** The API's code. */
  readonly code: RentErrorCode;
  /** Why, where the code alone does not say. Often empty. */
  readonly detail: string;

  constructor(op: RentOp, code: string, detail: string = "") {
    super(`${failed[op]}: ${code}${detail ? `: ${detail}` : ""}`);
    this.name = "RentError";
    this.op = op;
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Reads a proxy from the URL a provider hands out.
 *
 * The scheme is optional and http without one. A username or password with
 * characters a URL reserves (`@`, `:`, `/`) has to be percent-encoded in the
 * URL; write a {@link Proxy} object to pass them as they are.
 *
 * @param proxyUrl - `"http://user:pass@host:8080"`, `"socks5://host:1080"` or `"user:pass@host:8080"`
 *
 * @returns the proxy for {@link RentOptions.proxy}
 *
 * Throws an Error for a URL without a host or a port, or with a scheme that
 * is neither http nor socks5. The message never quotes the URL, which may
 * hold a password.
 *
 * @example
 * const proxy = parseProxy("socks5://user:pass@proxy.example.com:1080");
 * const browser = await client.rent({ proxy });
 */
export function parseProxy(proxyUrl: string): Proxy {
  let s = proxyUrl.trim();
  if (s === "") throw new Error("parse proxy: empty");
  if (!s.includes("://")) s = `http://${s}`;
  const m = /^([a-z0-9+.-]+):\/\/(?:([^@/\s]*)@)?(\[[^\]]+\]|[^:/@\s]+)(?::(\d+))?\/?$/i.exec(s);
  if (!m) throw new Error("parse proxy: not a proxy URL");
  const [, rawScheme, userinfo, rawHost, rawPort] = m;
  let scheme: ProxyScheme;
  switch (rawScheme.toLowerCase()) {
    case "http":
      scheme = "http";
      break;
    case "socks5":
    case "socks5h":
      scheme = "socks5";
      break;
    default:
      throw new Error(`parse proxy: scheme "${rawScheme}" is neither http nor socks5`);
  }
  const host = rawHost.startsWith("[") ? rawHost.slice(1, -1) : rawHost;
  const port = rawPort ? Number(rawPort) : 0;
  if (port < 1 || port > 65535) throw new Error(`parse proxy: ${host} has no port`);
  const proxy: Proxy = { scheme, host, port };
  if (userinfo !== undefined) {
    const colon = userinfo.indexOf(":");
    try {
      proxy.username = decodeURIComponent(colon < 0 ? userinfo : userinfo.slice(0, colon));
      if (colon >= 0) proxy.password = decodeURIComponent(userinfo.slice(colon + 1));
    } catch {
      throw new Error("parse proxy: the username or password is not percent-encoded as a URL takes it");
    }
  }
  return proxy;
}

/** @internal The options as the rent API takes them. Throws a RentError for what cannot be a proxy. */
export function rentBody(apiKey: string, options: RentOptions): Record<string, unknown> {
  const seconds = options.durationSeconds;
  const body: Record<string, unknown> = {
    apiKey,
    rentDuration:
      seconds === undefined || seconds === 0 ? DefaultRentSeconds : seconds < 0 ? -1 : Math.ceil(seconds),
    proxyHost: "",
    proxyPort: 0,
    proxyUsername: "",
    proxyPassword: "",
  };

  let proxy: Proxy | undefined;
  if (typeof options.proxy === "string") {
    try {
      proxy = parseProxy(options.proxy);
    } catch (e) {
      throw new RentError("rent", "INVALID_PROXY", (e as Error).message.replace(/^parse proxy: /, ""));
    }
  } else {
    proxy = options.proxy;
  }
  if (proxy) {
    const invalid = (why: string) => new RentError("rent", "INVALID_PROXY", why);
    if (!proxy.host) throw invalid("the proxy has no host");
    if (!Number.isInteger(proxy.port) || proxy.port < 1 || proxy.port > 65535) {
      throw invalid(`the proxy ${proxy.host} has no port`);
    }
    const scheme = (proxy.scheme ?? "http").toLowerCase();
    if (scheme === "socks5" || scheme === "socks5h") body.proxyScheme = "socks5";
    else if (scheme !== "http") throw invalid(`the proxy scheme "${proxy.scheme}" is neither http nor socks5`);
    body.proxyHost = proxy.host;
    body.proxyPort = proxy.port;
    body.proxyUsername = proxy.username ?? "";
    body.proxyPassword = proxy.password ?? "";
    if (proxy.masque) body.masqueProxy = proxy.masque;
  }

  const country = options.country?.trim();
  if (country) body.countryCode = country;
  const timezone = options.timezone?.trim();
  if (timezone) body.timezone = timezone;
  const identity = options.identity?.trim();
  if (identity) body.fingerprint = identity;

  const gpu = options.gpu?.trim();
  if (gpu) {
    if (gpu.toLowerCase() === NoGPU) {
      body.gpu = NoGPU;
    } else {
      body.gpu = gpu;
    }
  }

  const isolation = options.isolation?.trim().toLowerCase();
  if (isolation) {
    if (isolation !== IsolationContainer) {
      throw new RentError("rent", "INVALID_ISOLATION", `there is no isolation "${options.isolation}"`);
    }
    body.isolation = isolation;
  }
  return body;
}

/** @internal What a rent answered. */
export interface Rented {
  sessionId: string;
  /** What the session is driven with. */
  sessionToken: string;
  grpcUrl: string;
  countryCode: string;
  timezone: string;
  acceptLanguage: string;
  identity: Identity;
  /** The isolation the session has; `""` from a server that knows none. */
  isolation: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" ? v : 0);

/**
 * @internal An identity as the API sends it. A server from before it described the
 * identity names only the token and the region, which `fallback` carries.
 */
export function identityFromJson(v: unknown, fallback: Partial<Identity> = {}): Identity {
  const j = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    token: str(j.token) || (fallback.token ?? ""),
    cores: num(j.cores),
    memoryGB: num(j.memoryGB),
    screenWidth: num(j.screenWidth),
    screenHeight: num(j.screenHeight),
    gpu: str(j.gpu),
    gpuChanged: j.gpuChanged === true,
    country: str(j.countryCode) || (fallback.country ?? ""),
    locale: str(j.locale),
    timezone: str(j.timezone) || (fallback.timezone ?? ""),
    languages: Array.isArray(j.languages) ? j.languages.filter((l): l is string => typeof l === "string") : [],
    keyboardLayout: str(j.keyboardLayout),
    userAgent: str(j.userAgent),
    mouseRate: num(j.mouseRate),
    keyboardRate: num(j.keyboardRate),
  };
}

/** @internal Where the rent API is and what reaches it. {@link Browserscale} is the client to use. */
export class RentApi {
  readonly endpoint: string;
  private readonly fetchFn: typeof fetch;

  constructor(endpoint: string, fetchFn?: typeof fetch) {
    this.endpoint = endpoint.replace(/\/+$/, "");
    this.fetchFn = fetchFn ?? ((input, init) => fetch(input, init));
  }

  private async post(
    op: RentOp,
    path: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const resp = await this.fetchFn(`${this.endpoint}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    let data: Record<string, unknown>;
    try {
      data = (await resp.json()) as Record<string, unknown>;
    } catch {
      // Named explicitly, because an endpoint can be missing on a deployment
      // from before it: letting that fall through would report a JSON parse
      // failure against an error page, which says nothing about the actual
      // problem.
      if (resp.status === 404) {
        throw new BrowserScaleError(`${failed[op]}: the API at ${this.endpoint} does not have ${path}`);
      }
      throw new BrowserScaleError(
        `${failed[op]}: the API at ${this.endpoint} answered HTTP ${resp.status} with something that is not its JSON`,
      );
    }
    if (!resp.ok || !data || data.success !== true) {
      throw new RentError(op, str(data?.error) || `HTTP_${resp.status}`, str(data?.message));
    }
    return data;
  }

  async rent(body: Record<string, unknown>, signal?: AbortSignal): Promise<Rented> {
    const data = await this.post("rent", "/rent", body, signal);
    const countryCode = str(data.countryCode);
    const timezone = str(data.timezone);
    return {
      sessionId: str(data.sessionId),
      sessionToken: str(data.sessionToken),
      grpcUrl: str(data.grpcUrl),
      countryCode,
      timezone,
      acceptLanguage: str(data.acceptLanguage),
      identity: identityFromJson(data.identity, { token: str(data.fingerprint), country: countryCode, timezone }),
      isolation: str(data.isolation),
    };
  }

  async stop(apiKey: string, sessionId: string): Promise<SessionUsage | undefined> {
    const data = await this.post("stop", "/stop", { sessionId, apiKey });
    return sessionUsageFromJson(data.usage);
  }

  // A further token of a running session of the key's account. `op` is the
  // call it is asked for, which is what a refusal names.
  async sessionToken(op: RentOp, apiKey: string, sessionId: string): Promise<string> {
    const data = await this.post(op, "/sessionToken", { sessionId, apiKey });
    const token = str(data.sessionToken);
    if (!token) {
      throw new BrowserScaleError(`${failed[op]}: the API at ${this.endpoint} returned no session token`);
    }
    return token;
  }

  async stopAll(apiKey: string): Promise<number> {
    const data = await this.post("stopAll", "/stopAll", { apiKey });
    return num(data.stopped);
  }

  // The running sessions of a key as the API lists them, oldest first.
  async sessions(apiKey: string): Promise<Record<string, unknown>[]> {
    const data = await this.post("sessions", "/sessions", { apiKey });
    return Array.isArray(data.sessions) ? (data.sessions as Record<string, unknown>[]) : [];
  }
}

/** @internal A listed session as {@link Browserscale.sessions} gives it. */
export function sessionFromJson(s: Record<string, unknown>, now: number): Session {
  const country = str(s.countryCode);
  const timezone = str(s.timezone);
  const session: Session = {
    id: str(s.sessionId),
    startedAt: new Date(num(s.startTime) * 1000),
    durationSeconds: num(s.rentDuration),
    country,
    timezone,
    proxyHost: str(s.proxyHost),
    publicIp: str(s.publicIp),
    identity: identityFromJson(s.identity, { country, timezone }),
    isolation: str(s.isolation),
    grpcUrl: str(s.grpcUrl),
  };
  if (typeof s.remainingSeconds === "number") {
    session.expiresAt = new Date(now + s.remainingSeconds * 1000);
  }
  return session;
}
