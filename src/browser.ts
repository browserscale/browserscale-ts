import { CloudBrowser } from "./client.ts";
import { WebSocketTransport } from "./ws-transport.ts";

// Public API — browser entry point ────────────────────────────────────

export { CloudBrowser } from "./client.ts";
export { Page } from "./page.ts";
export { WebSocketTransport } from "./ws-transport.ts";

// Locator + constructors
export {
  Locator,
  css,
  js,
  ref,
  at,
  frameUrl,
  frameName,
  frameById,
  mainFrame,
  anyFrame,
  frame,
} from "./locator.ts";

// Wait-only conditions (accepted by wait()/waitAny(), not by actions)
export {
  CaptchaCondition,
  RequestCondition,
  ResponseCondition,
  DownloadCondition,
  captcha,
  request,
  response,
  download,
} from "./locator.ts";
export type { WaitCondition } from "./locator.ts";

// Server-side defaults, re-exported for reference only (all deprecated)
export {
  DefaultWaitTimeoutMs,
  DefaultVisible,
  DefaultSteadyMs,
} from "./defaults.ts";

// Errors — base class plus the typed semantic-failure subclasses
export {
  BrowserScaleError,
  ClickError,
  FillError,
  DragError,
  ScrollError,
  MoveError,
  SelectOptionError,
  SolveCaptchaError,
  WaitError,
  PageClosedError,
  PageNotFocusedError,
  StaleRefError,
  NoPageError,
} from "./errors.ts";

// Plain user-facing types
export { walkFrames } from "./types.ts";
export type {
  Rect,
  FrameInfo,
  PageInfo,
  Header,
  InterceptedRequest,
  InterceptedResponse,
  DownloadInfo,
  DownloadState,
  DownloadReason,
  NetworkExchange,
  NetworkResourceType,
  NetworkServedFrom,
  NetworkBodies,
  NetworkBody,
  NetworkBodyRange,
  NetworkCaptureOptions,
  WaitResult,
  WaitKind,
  WaitElementResult,
  WaitCaptchaResult,
  WaitRequestResult,
  WaitResponseResult,
  WaitDownloadResult,
  WaitElement,
  WaitCaptcha,
  WaitConditionStatus,
  SelectorMatch,
  OccluderInfo,
  FocusedElement,
  FrameRef,
  NavigateResult,
  EvaluateResult,
  ElementResult,
  DragResult,
  CaptchaInterruption,
  CaptchaAutoSolveOpts,
  SelectOptionResult,
  ScreenshotResult,
  ReadCanvasResult,
  DOMResult,
  InspectResult,
  SessionUsage,
} from "./types.ts";

// Option bags
export type {
  Button,
  ClickAction,
  ClickOpts,
  FillOpts,
  SelectOpts,
  WaitOpts,
  WaitUntil,
  NavigateOpts,
  LoadHTMLOpts,
  GetDOMOpts,
  GetObservationOpts,
  ScreenshotOpts,
  ReadCanvasOpts,
} from "./options.ts";

// Network types
export {
  type RequestPattern,
  type HeaderModification,
  type HeaderModificationAction,
} from "./network.ts";

// Scripts (automation running inside the browser process)
export {
  ScriptRun,
  ScriptFollow,
  type ScriptEvent,
  type ScriptEventHandler,
  type ScriptFinished,
  type ScriptLogEntry,
  type ScriptResult,
  type ScriptRunInfo,
} from "./scripts.ts";

// Context events (pages opening, closing, focus, updates, captcha solves)
export {
  ContextEvents,
  type ContextEvent,
  type ContextEventHandler,
  type CaptchaDetectedEvent,
  type CaptchaResolvedEvent,
  type ReactionFiredEvent,
} from "./context-events.ts";

// Network capture (traffic log)
export { NetworkCapture, type NetworkExchangeHandler } from "./network-capture.ts";
export {
  DomMirror,
  type DomNode,
  type DomSnapshot,
  type DomMirrorOptions,
  type DomChangeHandler,
  type DomResyncHandler,
  type DomResyncReason,
} from "./dom-mirror.ts";

// Cookies
export type { CookieParam } from "./cookies.ts";

// Storage (localStorage)
export type { StorageItem, StorageOriginEntry } from "./storage.ts";

// Client identity (reproduce the session out of browser)
export type {
  ClientIdentity,
  ClientIdentityOptions,
  ProxyConfig,
  UaBrand,
} from "./identity.ts";

// The identity a session has (what its pages see of the device)
export type { Identity } from "./rent.ts";

// Auth / DBSC (portable signed-in persona)
export type { AuthSession, DbscSession } from "./auth-session.ts";

// Browser-side factory functions ───────────────────────────────────────

/**
 * Attaches a {@link CloudBrowser} to an existing session over a raw
 * WebSocket transport.
 *
 * Use this from a browser context: the WebSocket transport framing is
 * defined by {@link WebSocketTransport} and is served directly by the
 * browserscale session host. The session must already exist server-side:
 * this does not call the rent API. {@link CloudBrowser.stopBrowser} on the
 * returned handle leaves the rental alive: a session token drives its
 * session but does not end it.
 *
 * The session is opened with a session token, never with the account's API
 * key, which has no place in a web page: the token opens this one session
 * and nothing else of the account. Your backend gets it where it rents -
 * `getSessionToken()` of the handle, or `sessionToken(sessionId)` of the
 * client - and gives it to the page.
 *
 * @param wsUrl - WebSocket URL (ws:// or wss://) of the session host
 * @param sessionId - id of the existing session
 * @param sessionToken - a token of that session
 *
 * @returns CloudBrowser attached to the existing session
 *
 * @example
 * const browser = createWebSocketBrowser(
 *   "wss://session-abc.browserscale.example.com/ws",
 *   sessionId,
 *   sessionToken,
 * );
 * const page = await browser.focusedPage();
 * await page.navigate("https://example.com");
 */
export function createWebSocketBrowser(
  wsUrl: string,
  sessionId: string,
  sessionToken: string,
): CloudBrowser {
  const transport = new WebSocketTransport(wsUrl);
  return new CloudBrowser(transport, sessionId, sessionToken);
}
