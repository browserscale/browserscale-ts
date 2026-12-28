// Internal proto ↔ TS helpers used by client.ts. Anything in here is
// implementation detail and is NOT exported from the package entrypoints.

import { create } from "@bufbuild/protobuf";
import {
  type Rect as ProtoRect,
  type CaptchaInterruption as ProtoCaptchaInterruption,
  type ClickResult as ProtoClickResult,
  type FillResult as ProtoFillResult,
  type MoveResult as ProtoMoveResult,
  type ScrollResult as ProtoScrollResult,
  type DragResult as ProtoDragResult,
  type SelectOptionResult as ProtoSelectOptionResult,
  type WaitResult as ProtoWaitResult,
  type ClickError as ProtoClickError,
  type OccluderInfo as ProtoOccluderInfo,
  type ElementRef as ProtoElementRef,
  type SelectorMatch as ProtoSelectorMatch,
  type WaitConditionStatus as ProtoWaitConditionStatus,
  type FrameInfo as ProtoFrameInfo,
  type FrameRef as ProtoFrameRef,
  type Container as ProtoContainer,
  type PageInfo as ProtoPageInfo,
  type SessionUsage as ProtoSessionUsage,
  type DownloadInfo as ProtoDownloadInfo,
  type Header as ProtoHeader,
  type InterceptedRequest as ProtoInterceptedRequest,
  type InterceptedResponse as ProtoInterceptedResponse,
  type NetworkExchange as ProtoNetworkExchange,
  type HeaderModification as ProtoHeaderModification,
  type CookieParam as ProtoCookieParam,
  type StorageOriginEntry as ProtoStorageOriginEntry,
  type AuthSession as ProtoAuthSession,
  type ClientIdentity as ProtoClientIdentity,
  type UaBrand as ProtoUaBrand,
  type GetClientIdentityResponse as ProtoGetClientIdentityResponse,
  HeaderModificationSchema,
  CookiePartitionKeySchema,
  CookieParamSchema,
  HeaderSchema,
  StorageItemSchema,
  StorageOriginEntrySchema,
  AuthSessionSchema,
  DbscSessionSchema,
} from "../gen/wrc_pb.ts";
import type {
  CaptchaInterruption,
  DownloadInfo,
  DragResult,
  ElementResult,
  FocusedElement,
  FrameInfo,
  FrameRef,
  Header,
  InterceptedRequest,
  InterceptedResponse,
  NetworkExchange,
  OccluderInfo,
  PageInfo,
  Rect,
  SelectOptionResult,
  SelectorMatch,
  SessionUsage,
  WaitConditionStatus,
  WaitResult,
} from "../types.ts";
import {
  BrowserScaleError,
  ClickError,
  DragError,
  FillError,
  MoveError,
  ScrollError,
  SelectOptionError,
  WaitError,
} from "../errors.ts";
import type { CookieParam } from "../cookies.ts";
import type { StorageOriginEntry } from "../storage.ts";
import type { AuthSession } from "../auth-session.ts";
import type { ClientIdentity, ProxyConfig, UaBrand } from "../identity.ts";
import type { HeaderModification, RequestPattern } from "../network.ts";
import { Locator } from "../locator.ts";
import type { Page } from "../page.ts";
import { openDownloadFile, saveDownloadFile } from "./download-file.ts";

// ──────────────────────────────────────────────────────────────────────
// Element-target fields shared by every action request
// ──────────────────────────────────────────────────────────────────────

/**
 * Common target fields for Click / Fill / MoveTo / ScrollTo / Drag /
 * SelectOption / ReadCanvas requests: exactly one of ref, selector and
 * jsExpression (or x and y), and the chain of containers the target is looked
 * for in. Empty fields are left out so proto3 presence-tracking treats them
 * as unset on the wire.
 */
export interface ElementTargetFields {
  ref?: string;
  selector?: string;
  jsExpression?: string;
  in: ProtoContainer[];
  x?: number;
  y?: number;
}

export function elementFields(target: Locator): ElementTargetFields {
  const out: ElementTargetFields = { in: target.chain() };
  if (target.refValue) out.ref = target.refValue;
  if (target.selector) out.selector = target.selector;
  if (target.jsExpression) out.jsExpression = target.jsExpression;
  if (target.x !== undefined) out.x = target.x;
  if (target.y !== undefined) out.y = target.y;
  return out;
}

// ──────────────────────────────────────────────────────────────────────
// References and the frame an element was found in
// ──────────────────────────────────────────────────────────────────────

export function frameRefFromProto(f: ProtoFrameRef | undefined): FrameRef {
  if (!f) return { id: "", url: "", main: false };
  return { id: f.frameId, url: f.url, main: f.main };
}

/**
 * The Locator a result hands out for the element it found, or undefined when
 * the result names none (a click at coordinates, an expression that answered
 * with a value). frameId is the frame it was seen in.
 */
export function refLocator(ref: string | undefined, frameId: string = ""): Locator | undefined {
  return ref ? Locator._ref(ref, frameId) : undefined;
}

/** Sets `ref` on a result only when the result names an element. */
function withRef<T extends object>(res: T, ref: string | undefined, frameId: string): T {
  const l = refLocator(ref, frameId);
  if (l) (res as { ref?: Locator }).ref = l;
  return res;
}

// ──────────────────────────────────────────────────────────────────────
// Rect
// ──────────────────────────────────────────────────────────────────────

export function rectFromProto(r: ProtoRect | undefined): Rect {
  if (!r) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

// ──────────────────────────────────────────────────────────────────────
// Element / Drag / Wait results + typed error surfacing
//
// Each RPC returns its own *Result message (ClickResult, FillResult, …) that
// carries an optional `error` populated when the action did not succeed. A
// semantic failure (occluded click, wait timeout, missing option) is a normal
// response, not a gRPC error — so the unwrap* helpers below map the payload to
// the public result and, when `error` is set, throw the matching typed error
// (mirroring browserscale-go's ClickError/WaitError/… with the partial result
// attached).
// ──────────────────────────────────────────────────────────────────────

interface ElementLike {
  success: boolean;
  ref: string;
  frame?: ProtoFrameRef;
  selectorMatch?: ProtoSelectorMatch;
}

function elementResult(
  r: ElementLike,
  isVisible: boolean,
  bounds: Rect,
  rootX: number,
  rootY: number,
): ElementResult {
  const frame = frameRefFromProto(r.frame);
  const res: ElementResult = withRef(
    { success: r.success, frame, isVisible, bounds, rootX, rootY },
    r.ref,
    frame.id,
  );
  const selectorMatch = selectorMatchFromProto(r.selectorMatch);
  if (selectorMatch) res.selectorMatch = selectorMatch;
  return res;
}

function selectorMatchFromProto(m?: ProtoSelectorMatch): SelectorMatch | undefined {
  if (!m) return undefined;
  return { index: m.index, count: m.count };
}

function occluderFromProto(o?: ProtoOccluderInfo): OccluderInfo | undefined {
  if (!o) return undefined;
  return withRef(
    {
      frameId: o.frameId,
      tagName: o.tagName,
      id: o.id ?? "",
      className: o.className ?? "",
      text: o.text ?? "",
      bounds: rectFromProto(o.bounds),
      pointerEvents: o.pointerEvents ?? "",
      visibility: o.visibility ?? "",
      opacity: o.opacity ?? 0,
      zIndex: o.zIndex ?? "",
      hittableWhileInvisible: o.hittableWhileInvisible ?? false,
      position: o.position ?? "",
    },
    o.ref,
    o.frameId,
  );
}

// Nested click-core detail (no standalone result) surfaced inside a FillError
// or DragError as the underlying click failure that blocked the action.
function clickDetailFromProto(e?: ProtoClickError): ClickError | undefined {
  if (!e) return undefined;
  return new ClickError({
    code: e.code,
    message: e.message,
    occluder: occluderFromProto(e.occluder),
    evadeAttempted: e.evadeAttempted ?? false,
    focusedPageId: e.focusedPageId,
  });
}

// Lightweight element descriptor, surfaced inside a FillError to name the
// element that stole focus in a focus-loss failure.
function focusedElementFromProto(e?: ProtoElementRef): FocusedElement | undefined {
  if (!e) return undefined;
  return withRef(
    {
      tagName: e.tagName,
      id: e.id,
      name: e.name,
      className: e.className,
      inputType: e.inputType,
      text: e.text,
      editable: e.editable,
    },
    e.ref,
    "",
  );
}

function captchasFromProto(
  cs: ProtoCaptchaInterruption[],
): CaptchaInterruption[] | undefined {
  if (cs.length === 0) return undefined;
  return cs.map((c) => ({
    solveId: c.solveId,
    success: c.success,
    durationMs: c.durationMs,
    outcome: c.outcome as CaptchaInterruption["outcome"],
  }));
}

/** Maps a ClickResult to ElementResult; throws {@link ClickError} when the click did not land. */
export function unwrapClick(r: ProtoClickResult): ElementResult {
  const res = elementResult(r, r.isVisible, rectFromProto(r.bounds), r.rootX, r.rootY);
  const captchas = captchasFromProto(r.captchas);
  if (captchas) res.captchas = captchas;
  if (!r.success && r.error) {
    throw new ClickError({
      code: r.error.code,
      message: r.error.message,
      occluder: occluderFromProto(r.error.occluder),
      evadeAttempted: r.error.evadeAttempted ?? false,
      focusedPageId: r.error.focusedPageId,
      result: res,
    });
  }
  return res;
}

/** Maps a FillResult to ElementResult; throws {@link FillError} when the fill failed. */
export function unwrapFill(r: ProtoFillResult): ElementResult {
  // Fill omits is_visible/bounds from its contract; they stay zero.
  const res = elementResult(r, false, rectFromProto(undefined), r.rootX, r.rootY);
  const captchas = captchasFromProto(r.captchas);
  if (captchas) res.captchas = captchas;
  if (!r.success && r.error) {
    throw new FillError({
      code: r.error.code,
      message: r.error.message,
      clickError: clickDetailFromProto(r.error.clickError),
      focusedBackendNodeId: r.error.focusedBackendNodeId,
      focusedElement: focusedElementFromProto(r.error.focusedElement),
      targetEditable: r.error.targetEditable,
      targetValueLength: r.error.targetValueLength,
      result: res,
    });
  }
  return res;
}

/** Maps a MoveResult to ElementResult; throws {@link MoveError} when the target was not found. */
export function unwrapMove(r: ProtoMoveResult): ElementResult {
  const res = elementResult(r, r.isVisible, rectFromProto(r.bounds), r.rootX, r.rootY);
  if (!r.success && r.error) {
    throw new MoveError({
      code: r.error.code,
      message: r.error.message,
      focusedPageId: r.error.focusedPageId,
      result: res,
    });
  }
  return res;
}

/** Maps a ScrollResult to ElementResult; throws {@link ScrollError} when the target could not be scrolled. */
export function unwrapScroll(r: ProtoScrollResult): ElementResult {
  // scrollTo returns no root_x/root_y; they stay zero.
  const res = elementResult(r, r.isVisible, rectFromProto(r.bounds), 0, 0);
  if (!r.success && r.error) {
    throw new ScrollError({ code: r.error.code, message: r.error.message, result: res });
  }
  return res;
}

/** Maps a DragResult; throws {@link DragError} when the source pickup failed. */
export function unwrapDrag(r: ProtoDragResult): DragResult {
  const frame = frameRefFromProto(r.frame);
  const res: DragResult = withRef(
    {
      success: r.success,
      frame,
      startX: r.startX,
      startY: r.startY,
      endX: r.endX,
      endY: r.endY,
    },
    r.ref,
    frame.id,
  );
  const captchas = captchasFromProto(r.captchas);
  if (captchas) res.captchas = captchas;
  const selectorMatch = selectorMatchFromProto(r.selectorMatch);
  if (selectorMatch) res.selectorMatch = selectorMatch;
  if (!r.success && r.error) {
    throw new DragError({
      code: r.error.code,
      message: r.error.message,
      clickError: clickDetailFromProto(r.error.clickError),
      result: res,
    });
  }
  return res;
}

/** Maps a SelectOptionResult; throws {@link SelectOptionError} when no option was selected. */
export function unwrapSelect(r: ProtoSelectOptionResult): SelectOptionResult {
  const frame = frameRefFromProto(r.frame);
  const res: SelectOptionResult = withRef(
    {
      selectedIndex: r.selectedIndex,
      selectedValue: r.selectedValue,
      selectedText: r.selectedText,
      frame,
    },
    r.ref,
    frame.id,
  );
  if (!r.success && r.error) {
    throw new SelectOptionError({ code: r.error.code, message: r.error.message, result: res });
  }
  return res;
}

function waitConditionStatusFromProto(c: ProtoWaitConditionStatus): WaitConditionStatus {
  const res: WaitConditionStatus = withRef(
    {
      index: c.index,
      state: c.state,
      frameId: c.frameId,
      isVisible: c.isVisible,
      bounds: c.bounds ? rectFromProto(c.bounds) : undefined,
      occluder: occluderFromProto(c.occluder),
      selectorMatch: selectorMatchFromProto(c.selectorMatch),
    },
    c.ref,
    c.frameId,
  );
  if (c.scopeError) res.scopeError = c.scopeError;
  return res;
}

/** Maps a WaitResult; throws {@link WaitError} when no condition matched before the deadline. */
export function unwrapWait(
  r: ProtoWaitResult,
  download: (d: ProtoDownloadInfo) => DownloadInfo,
): WaitResult {
  if (r.error) {
    throw new WaitError({
      code: r.error.code,
      message: r.error.message,
      conditions: r.error.conditions.map(waitConditionStatusFromProto),
    });
  }
  const base = { success: true as const, index: r.index };
  switch (r.kind) {
    case "element": {
      const frame = frameRefFromProto(r.element?.frame);
      return {
        ...base,
        kind: "element",
        element: withRef(
          {
            frame,
            isVisible: r.element?.isVisible ?? false,
            bounds: rectFromProto(r.element?.bounds),
            ...(r.element?.selectorMatch && {
              selectorMatch: selectorMatchFromProto(r.element.selectorMatch),
            }),
          },
          r.element?.ref,
          frame.id,
        ),
      };
    }
    case "captcha":
      return {
        ...base,
        kind: "captcha",
        captcha: { kind: r.captcha?.kind ?? "", frame: frameRefFromProto(r.captcha?.frame) },
      };
    case "request": {
      const request = interceptedRequestFromProto(r.request);
      if (request) return { ...base, kind: "request", request };
      break;
    }
    case "response": {
      const response = interceptedResponseFromProto(r.response);
      if (response) return { ...base, kind: "response", response };
      break;
    }
    case "download":
      if (r.download) return { ...base, kind: "download", download: download(r.download) };
      break;
  }
  throw new BrowserScaleError(`browserscale.wait: unexpected match kind "${r.kind}"`);
}

/**
 * `page` makes the handle of the page that started the download, `remove`
 * is what {@link DownloadInfo.remove} calls with the download's id.
 */
export function downloadInfoFromProto(
  d: ProtoDownloadInfo,
  page: (id: string) => Page,
  remove: (downloadId: string) => Promise<void>,
): DownloadInfo {
  const id = d.downloadId;
  return {
    id,
    ...(d.pageId && { page: page(d.pageId) }),
    url: d.url,
    suggestedFilename: d.suggestedFilename,
    mimeType: d.mimeType,
    state: d.state,
    receivedBytes: Number(d.receivedBytes),
    totalBytes: d.totalBytes === undefined ? -1 : Number(d.totalBytes),
    ...(d.reason && { reason: d.reason }),
    ...(d.link && { link: d.link }),
    saveTo: (path) => saveDownloadFile(d.link, d.state, path),
    stream: () => openDownloadFile("stream", d.link, d.state),
    remove: () => remove(id),
  };
}

// ──────────────────────────────────────────────────────────────────────
// FrameInfo / PageInfo
// ──────────────────────────────────────────────────────────────────────

export function frameInfoFromProto(f: ProtoFrameInfo): FrameInfo {
  return {
    frameId: f.frameId,
    url: f.url,
    name: f.name,
    isOOPIF: f.isOopif,
    hasJSContext: f.hasJsContext,
    isLoading: f.isLoading,
    isVisible: f.isVisible,
    absoluteRect: rectFromProto(f.absoluteRect),
    relativeRect: rectFromProto(f.relativeRect),
    children: f.children.map(frameInfoFromProto),
  };
}

export function pageInfoFromProto(p: ProtoPageInfo, page: (id: string) => Page): PageInfo {
  return {
    page: page(p.pageId),
    browserContextId: p.browserContextId,
    url: p.url,
    title: p.title,
    viewport: rectFromProto(p.viewport),
    frameTree: p.frameTree
      ? frameInfoFromProto(p.frameTree)
      : ({} as FrameInfo),
    isFocused: p.isFocused,
    isPopup: p.isPopup,
    opener: p.openerPageId ? page(p.openerPageId) : undefined,
    openerFrameId: p.openerFrameId || undefined,
  };
}

export function sessionUsageFromProto(u: ProtoSessionUsage): SessionUsage {
  return {
    wallTime: u.wallTime,
    cpuTime: u.cpuTime,
    minMemory: u.minMemory,
    averageMemory: u.averageMemory,
    peakMemory: u.peakMemory,
    renderersUsed: u.renderersUsed,
    framesCreated: u.framesCreated,
    bytesReceived: u.bytesReceived,
    bytesSent: u.bytesSent,
  };
}

// The stop endpoint answers in JSON, with the same field names as SessionUsage.
export function sessionUsageFromJson(v: unknown): SessionUsage | undefined {
  if (!v || typeof v !== "object") return undefined;
  const u = v as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === "number" ? x : 0);
  return {
    wallTime: num(u.wallTime),
    cpuTime: num(u.cpuTime),
    minMemory: num(u.minMemory),
    averageMemory: num(u.averageMemory),
    peakMemory: num(u.peakMemory),
    renderersUsed: num(u.renderersUsed),
    framesCreated: num(u.framesCreated),
    bytesReceived: num(u.bytesReceived),
    bytesSent: num(u.bytesSent),
  };
}

// ──────────────────────────────────────────────────────────────────────
// Headers
// ──────────────────────────────────────────────────────────────────────

export function headerFromProto(h: ProtoHeader): Header {
  return { name: h.name, value: h.value };
}

export function headersToProto(headers: Header[] | undefined): ProtoHeader[] {
  if (!headers) return [];
  return headers.map(h => {
    const msg = create(HeaderSchema);
    msg.name = h.name;
    msg.value = h.value;
    return msg;
  });
}

// ──────────────────────────────────────────────────────────────────────
// Intercepted request / response
// ──────────────────────────────────────────────────────────────────────

export function interceptedRequestFromProto(
  r: ProtoInterceptedRequest | undefined,
): InterceptedRequest | null {
  if (!r) return null;
  return {
    method: r.method,
    url: r.url,
    headers: r.headers.map(headerFromProto),
    body: r.body,
    resourceType: r.resourceType,
  };
}

// ──────────────────────────────────────────────────────────────────────
// Network capture
// ──────────────────────────────────────────────────────────────────────

/**
 * The int64/uint64 fields arrive as bigint. Byte counts stay far below
 * Number.MAX_SAFE_INTEGER, so they are narrowed to number to keep the SDK
 * surface free of bigint.
 */
export function networkExchangeFromProto(e: ProtoNetworkExchange): NetworkExchange {
  return {
    requestId: e.requestId,
    chainId: e.chainId,
    redirectIndex: e.redirectIndex,
    frameId: e.frameId,
    isOopif: e.isOopif,
    resourceType: e.resourceType,

    method: e.method,
    url: e.url,
    initiatorUrl: e.initiatorUrl,
    requestHeaders: e.requestHeaders.map(headerFromProto),
    requestHeadersAreWire: e.requestHeadersAreWire,
    requestBodyId: e.requestBodyId,
    requestBodySize: Number(e.requestBodySize),
    requestBodyTruncated: e.requestBodyTruncated,

    hasResponse: e.hasResponse,
    statusCode: e.statusCode,
    statusText: e.statusText,
    mimeType: e.mimeType,
    protocol: e.protocol,
    remoteAddress: e.remoteAddress,
    servedFrom: e.servedFrom,
    responseHeaders: e.responseHeaders.map(headerFromProto),
    responseHeadersAreWire: e.responseHeadersAreWire,
    responseBodyId: e.responseBodyId,
    responseBodySize: Number(e.responseBodySize),
    responseBodyTruncated: e.responseBodyTruncated,

    encodedDataLength: Number(e.encodedDataLength),

    error: e.error,
  };
}

export function interceptedResponseFromProto(
  r: ProtoInterceptedResponse | undefined,
): InterceptedResponse | null {
  if (!r) return null;
  return {
    url: r.url,
    statusCode: r.statusCode,
    headers: r.headers.map(headerFromProto),
    body: r.body,
  };
}

// ──────────────────────────────────────────────────────────────────────
// Cookies
// ──────────────────────────────────────────────────────────────────────

export function cookieParamFromProto(c: ProtoCookieParam): CookieParam {
  return {
    name: c.name,
    value: c.value,
    url: c.url,
    domain: c.domain,
    path: c.path,
    secure: c.secure,
    httpOnly: c.httpOnly,
    sameSite: c.sameSite,
    expires: c.expires,
    priority: c.priority,
    sourceScheme: c.sourceScheme,
    sourcePort: c.sourcePort,
    partitionKey: c.partitionKey
      ? {
          topLevelSite: c.partitionKey.topLevelSite,
          hasCrossSiteAncestor: c.partitionKey.hasCrossSiteAncestor,
        }
      : undefined,
  };
}

export function cookieParamsToProto(cookies: CookieParam[]): ProtoCookieParam[] {
  return cookies.map(c => {
    const msg = create(CookieParamSchema);
    msg.name = c.name;
    msg.value = c.value;
    if (c.url !== undefined) msg.url = c.url;
    msg.domain = c.domain;
    msg.path = c.path;
    if (c.secure !== undefined) msg.secure = c.secure;
    if (c.httpOnly !== undefined) msg.httpOnly = c.httpOnly;
    if (c.sameSite !== undefined) msg.sameSite = c.sameSite;
    if (c.expires !== undefined) msg.expires = c.expires;
    if (c.priority !== undefined) msg.priority = c.priority;
    if (c.sourceScheme !== undefined) msg.sourceScheme = c.sourceScheme;
    if (c.sourcePort !== undefined) msg.sourcePort = c.sourcePort;
    if (c.partitionKey !== undefined) {
      msg.partitionKey = create(CookiePartitionKeySchema);
      msg.partitionKey.topLevelSite = c.partitionKey.topLevelSite;
      msg.partitionKey.hasCrossSiteAncestor = c.partitionKey.hasCrossSiteAncestor;
    }
    return msg;
  });
}

// ──────────────────────────────────────────────────────────────────────
// Storage (localStorage)
// ──────────────────────────────────────────────────────────────────────

export function storageEntryFromProto(
  e: ProtoStorageOriginEntry,
): StorageOriginEntry {
  return {
    origin: e.origin,
    items: e.items.map(it => ({ key: it.key, value: it.value })),
  };
}

export function storageEntriesToProto(
  storage: StorageOriginEntry[],
): ProtoStorageOriginEntry[] {
  return storage.map(e => {
    const msg = create(StorageOriginEntrySchema);
    msg.origin = e.origin;
    msg.items = e.items.map(it => {
      const item = create(StorageItemSchema);
      item.key = it.key;
      item.value = it.value;
      return item;
    });
    return msg;
  });
}

// ──────────────────────────────────────────────────────────────────────
// Client identity
// ──────────────────────────────────────────────────────────────────────

function brandsFromProto(bs: ProtoUaBrand[]): UaBrand[] {
  return bs.map(b => ({ brand: b.brand, version: b.version }));
}

function proxyFromProto(p: ProtoClientIdentity["proxy"]): ProxyConfig {
  return {
    scheme: p?.scheme ?? "",
    host: p?.host ?? "",
    port: p?.port ?? 0,
    username: p?.username ?? "",
    password: p?.password ?? "",
    masque: p?.masque ?? "",
  };
}

export function clientIdentityFromProto(
  resp: ProtoGetClientIdentityResponse,
): ClientIdentity {
  const p = resp.identity;
  const out: ClientIdentity = {
    userAgent: p?.userAgent ?? "",
    acceptLanguage: p?.acceptLanguage ?? "",
    platform: p?.platform ?? "",
    platformVersion: p?.platformVersion ?? "",
    architecture: p?.architecture ?? "",
    bitness: p?.bitness ?? "",
    model: p?.model ?? "",
    mobile: p?.mobile ?? false,
    wow64: p?.wow64 ?? false,
    brands: brandsFromProto(p?.brands ?? []),
    fullVersionList: brandsFromProto(p?.fullVersionList ?? []),
    proxy: proxyFromProto(p?.proxy),
  };
  if (resp.cookies.length > 0) out.cookies = resp.cookies.map(cookieParamFromProto);
  if (resp.storage.length > 0) out.storage = resp.storage.map(storageEntryFromProto);
  return out;
}

// ──────────────────────────────────────────────────────────────────────
// Auth / DBSC
// ──────────────────────────────────────────────────────────────────────

export function authSessionFromProto(s: ProtoAuthSession): AuthSession {
  const out: AuthSession = {};
  if (s.gaiaId !== undefined) out.gaiaId = s.gaiaId;
  if (s.email !== undefined) out.email = s.email;
  if (s.refreshToken !== undefined) out.refreshToken = s.refreshToken;
  if (s.wrappedBindingKey !== undefined) out.wrappedBindingKey = s.wrappedBindingKey;
  if (s.signinScopedDeviceId !== undefined) out.signinScopedDeviceId = s.signinScopedDeviceId;
  if (s.syncConsent !== undefined) out.syncConsent = s.syncConsent;
  if (s.dbscSessions.length > 0) {
    out.dbscSessions = s.dbscSessions.map(d => ({ site: d.site, session: d.session }));
  }
  return out;
}

export function authSessionToProto(s: AuthSession): ProtoAuthSession {
  const msg = create(AuthSessionSchema);
  if (s.gaiaId !== undefined) msg.gaiaId = s.gaiaId;
  if (s.email !== undefined) msg.email = s.email;
  if (s.refreshToken !== undefined) msg.refreshToken = s.refreshToken;
  if (s.wrappedBindingKey !== undefined) msg.wrappedBindingKey = s.wrappedBindingKey;
  if (s.signinScopedDeviceId !== undefined) msg.signinScopedDeviceId = s.signinScopedDeviceId;
  if (s.syncConsent !== undefined) msg.syncConsent = s.syncConsent;
  msg.dbscSessions = (s.dbscSessions ?? []).map(d => {
    const item = create(DbscSessionSchema);
    item.site = d.site;
    item.session = d.session;
    return item;
  });
  return msg;
}

// ──────────────────────────────────────────────────────────────────────
// Network — patterns + header modifications
// ──────────────────────────────────────────────────────────────────────

/**
 * splitRequestPatterns turns a RequestPattern[] into the proto's parallel
 * URL + abort-flag slices. When no pattern has abort set, the aborts
 * slice is returned as an empty array so it stays off the wire.
 */
export function splitRequestPatterns(
  patterns: RequestPattern[],
): { urls: string[]; aborts: number[] } {
  const urls: string[] = new Array(patterns.length);
  let any = false;
  for (let i = 0; i < patterns.length; i++) {
    urls[i] = patterns[i].url;
    if (patterns[i].abort) any = true;
  }
  if (!any) return { urls, aborts: [] };
  const aborts: number[] = new Array(patterns.length);
  for (let i = 0; i < patterns.length; i++) {
    aborts[i] = patterns[i].abort ? 1 : 0;
  }
  return { urls, aborts };
}

export function headerModsToProto(
  mods: HeaderModification[] | undefined,
): ProtoHeaderModification[] {
  if (!mods) return [];
  return mods.map(m => {
    const msg = create(HeaderModificationSchema);
    msg.name = m.name;
    if (m.value !== undefined) msg.value = m.value;
    msg.action = m.action;
    if (m.before) msg.before = m.before;
    if (m.after) msg.after = m.after;
    return msg;
  });
}
