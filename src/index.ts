// Public API ──────────────────────────────────────────────────────────

export { CloudBrowser } from "./client.ts";
export { Page } from "./page.ts";
export type { ProxyOptions, ProxyScheme } from "./config.ts";

// Renting: the client, its options, the identity a session has
export { Browserscale, connectSession, type BrowserscaleOptions } from "./browserscale.ts";
export {
  RentError,
  parseProxy,
  AnyGPU,
  NoGPU,
  IsolationContainer,
  DefaultRentSeconds,
  UntilStopped,
  type RentOptions,
  type Proxy,
  type Identity,
  type Session,
  type RentOp,
  type RentErrorCode,
} from "./rent.ts";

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

// Defaults the SDK applies before sending a request
export {
  DefaultWaitTimeoutMs,
  DefaultVisible,
  DefaultSteadyMs,
} from "./defaults.ts";

// Errors — base class plus the typed semantic-failure subclasses
export {
  BrowserScaleError,
  CommandError,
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
  IceServer,
  StreamAnswer,
  ReactionInfo,
} from "./types.ts";

// Option bags
export type {
  Button,
  ClickAction,
  ClickOpts,
  FillOpts,
  ReactionOpts,
  SelectOpts,
  EvaluateOpts,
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

// Auth / DBSC (portable signed-in persona)
export type { AuthSession, DbscSession } from "./auth-session.ts";
