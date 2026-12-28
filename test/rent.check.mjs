// Checks the rent client against a fake rent API: what each option sends,
// what a refusal looks like, listing and connecting, and proxy URLs. And
// against a small gateway over gRPC: that a session is driven with its
// session token.
// Run: npm test
import http from "node:http";
import http2 from "node:http2";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import {
  Browserscale, RentError, BrowserScaleError, CommandError, parseProxy, AnyGPU, NoGPU, IsolationContainer, UntilStopped, connectSession,
} from "../dist/index.js";
import { Browser } from "../dist/gen/wrc_pb.js";

const calls = {};
const answer = {};
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    (calls[req.url] ??= []).push(JSON.parse(raw));
    const a = answer[req.url];
    if (a === undefined) { res.writeHead(404); res.end("<html>not found</html>"); return; }
    if (typeof a === "string") { res.writeHead(502); res.end(a); return; }
    res.writeHead(a.success ? 200 : 400, { "Content-Type": "application/json" });
    res.end(JSON.stringify(a));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const endpoint = `http://127.0.0.1:${server.address().port}`;
const last = (path) => calls[path].at(-1);

const identity = {
  token: "fp1.c12.m16.g10de-2782.s7f3a9c21e4b8d065", cores: 12, memoryGB: 16, screenWidth: 1920, screenHeight: 1080,
  gpu: "NVIDIA GeForce RTX 4070 Ti SUPER", gpuChanged: true, countryCode: "DE", locale: "de-DE", timezone: "Europe/Berlin",
  languages: ["de-DE", "de"], keyboardLayout: "00000407", userAgent: "Mozilla/5.0", mouseRate: 125, keyboardRate: 250,
};
const rented = {
  success: true, grpcUrl: "grpc://127.0.0.1:1", sessionId: "s1", sessionToken: "bst_rent", countryCode: "DE", timezone: "Europe/Berlin",
  acceptLanguage: "de-DE,de;q=0.9", fingerprint: identity.token, identity,
};
const base = { apiKey: "bsk_test", rentDuration: 600, proxyHost: "", proxyPort: 0, proxyUsername: "", proxyPassword: "" };
// A trailing slash on the endpoint is the caller's habit, not a path.
const client = new Browserscale("bsk_test", { endpoint: endpoint + "/" });

// No options: a browser for ten minutes, and the handle knows its device.
answer["/rent"] = rented;
answer["/stop"] = { success: true, usage: { wallTime: 2.5 } };
let browser = await client.rent();
assert.deepEqual(last("/rent"), base);
assert.deepEqual(browser.getIdentity(), {
  token: identity.token, cores: 12, memoryGB: 16, screenWidth: 1920, screenHeight: 1080,
  gpu: "NVIDIA GeForce RTX 4070 Ti SUPER", gpuChanged: true, country: "DE", locale: "de-DE", timezone: "Europe/Berlin",
  languages: ["de-DE", "de"], keyboardLayout: "00000407", userAgent: "Mozilla/5.0", mouseRate: 125, keyboardRate: 250,
});
// The session is driven with the token of its rent, and stopped with the key.
assert.equal(browser.getSessionToken(), "bst_rent");
assert.equal(browser.getGrpcUrl(), "grpc://127.0.0.1:1");
assert.equal((await browser.stopBrowser()).wallTime, 2.5);
assert.deepEqual(last("/stop"), { sessionId: "s1", apiKey: "bsk_test" });

// Every option, as the API takes it.
for (const [name, options, want] of [
  ["everything", {
    durationSeconds: 90.2,
    proxy: { scheme: "socks5h", host: "proxy.example.com", port: 1080, username: "user", password: "p@ss:word", masque: "masque.example.com:443" },
    country: "DE", timezone: "Europe/Berlin", identity: " fp1.c8.m16.s7f3a9c21e4b8d065 ", gpu: "NVIDIA GeForce RTX 4070 Ti",
  }, {
    rentDuration: 91, proxyScheme: "socks5", proxyHost: "proxy.example.com", proxyPort: 1080, proxyUsername: "user",
    proxyPassword: "p@ss:word", masqueProxy: "masque.example.com:443", countryCode: "DE", timezone: "Europe/Berlin",
    fingerprint: "fp1.c8.m16.s7f3a9c21e4b8d065", gpu: "NVIDIA GeForce RTX 4070 Ti",
  }],
  ["any card", { gpu: AnyGPU }, {}],
  ["no isolation", { isolation: " " }, {}],
  ["no card", { gpu: "None" }, { gpu: NoGPU }],
  ["until stopped", { durationSeconds: UntilStopped }, { rentDuration: -1 }],
  ["proxy as a URL", { proxy: "socks5://user:p%40ss@proxy.example.com:1080" },
    { proxyScheme: "socks5", proxyHost: "proxy.example.com", proxyPort: 1080, proxyUsername: "user", proxyPassword: "p@ss" }],
  ["http proxy", { proxy: { host: "h", port: 8080 } }, { proxyHost: "h", proxyPort: 8080 }],
]) {
  await client.rent(options);
  assert.deepEqual(last("/rent"), { ...base, ...want }, name);
}

// What cannot be a proxy is refused before the API is asked.
const before = calls["/rent"].length;
for (const proxy of [{ host: "proxy.example.com", port: 0 }, { host: "", port: 8080 }, { scheme: "https", host: "h", port: 443 }, "proxy.example.com", "http://user:se cret@h:1"]) {
  await assert.rejects(client.rent({ proxy }), (e) => {
    assert.ok(e instanceof RentError && e instanceof BrowserScaleError, String(e));
    assert.equal(e.code, "INVALID_PROXY");
    assert.equal(e.op, "rent");
    assert.ok(e.detail !== "" && !e.message.includes("se cret"), e.message);
    return true;
  });
}
assert.equal(calls["/rent"].length, before);

// A refusal carries the API's code, and the message is the one from before RentError.
answer["/rent"] = { success: false, error: "UNKNOWN_GPU", message: 'no graphics card is named "RTX 9090"' };
await assert.rejects(client.rent({ gpu: "RTX 9090" }), (e) =>
  e instanceof RentError && e.code === "UNKNOWN_GPU" && e.message === 'rent failed: UNKNOWN_GPU: no graphics card is named "RTX 9090"');
answer["/rent"] = { success: false, error: "NO_CAPACITY_AVAILABLE" };
await assert.rejects(client.rent(), (e) => e instanceof RentError && e.message === "rent failed: NO_CAPACITY_AVAILABLE");
answer["/rent"] = "<html>bad gateway</html>";
await assert.rejects(client.rent(), (e) => !(e instanceof RentError) && e instanceof BrowserScaleError && e.message.includes("HTTP 502"));
await assert.rejects(client.rent({ signal: AbortSignal.abort() }), (e) => e.name === "AbortError");

// A session with an isolation is one only when the API says it is: an API
// from before isolations rents a browser like every other, which the rent
// stops rather than hand out.
answer["/rent"] = { ...rented, sessionId: "s20", isolation: "container" };
const stopsBefore = calls["/stop"].length;
browser = await client.rent({ isolation: " Container " });
assert.equal(last("/rent").isolation, IsolationContainer);
assert.equal(browser.getIsolation(), "container");
assert.equal(calls["/stop"].length, stopsBefore);
const rentsBefore = calls["/rent"].length;
await assert.rejects(client.rent({ isolation: "vm" }), (e) => e instanceof RentError && e.code === "INVALID_ISOLATION");
assert.equal(calls["/rent"].length, rentsBefore);
answer["/rent"] = { success: false, error: "ISOLATION_NOT_OFFERED" };
await assert.rejects(client.rent({ isolation: IsolationContainer }), (e) => e instanceof RentError && e.code === "ISOLATION_NOT_OFFERED");
answer["/rent"] = { ...rented, sessionId: "s21" };
await assert.rejects(client.rent({ isolation: IsolationContainer }), (e) =>
  e instanceof RentError && e.code === "ISOLATION_UNAVAILABLE" && e.detail.includes("older than this SDK"));
assert.deepEqual(last("/stop"), { sessionId: "s21", apiKey: "bsk_test" });
assert.equal((await client.rent()).getIsolation(), "");

// A rent that comes without a token to drive it with is released again.
answer["/rent"] = { success: true, grpcUrl: "grpc://127.0.0.1:1", sessionId: "s10" };
await assert.rejects(client.rent(), (e) => !(e instanceof RentError) && e instanceof BrowserScaleError && e.message.includes("no session token"));
assert.deepEqual(last("/stop"), { sessionId: "s10", apiKey: "bsk_test" });

// A server from before the identity names only the token and the region.
answer["/rent"] = { success: true, grpcUrl: "grpc://127.0.0.1:1", sessionId: "s1", sessionToken: "bst_rent", countryCode: "DE", timezone: "Europe/Berlin", fingerprint: "3-0-1" };
browser = await client.rent();
assert.deepEqual(
  { token: browser.getIdentity().token, country: browser.getIdentity().country, timezone: browser.getIdentity().timezone, cores: browser.getIdentity().cores },
  { token: "3-0-1", country: "DE", timezone: "Europe/Berlin", cores: 0 });

// Listing and connecting.
await assert.rejects(client.sessions(), (e) => e.message.includes("does not have /sessions"));
answer["/sessions"] = { success: true, sessions: [
  { sessionId: "s1", grpcUrl: "grpc://127.0.0.1:1", startTime: 1700000000, rentDuration: 600, remainingSeconds: 120,
    countryCode: "DE", timezone: "Europe/Berlin", proxyHost: "proxy.example.com", publicIp: "203.0.113.7", identity },
  { sessionId: "s2", grpcUrl: "grpc://127.0.0.1:1", startTime: 1700000100, rentDuration: 0 },
] };
const sessions = await client.sessions();
assert.equal(sessions.length, 2);
const s = sessions[0];
assert.equal(s.id, "s1");
assert.equal(s.startedAt.getTime(), 1700000000000);
assert.equal(s.durationSeconds, 600);
assert.equal(s.publicIp, "203.0.113.7");
assert.equal(s.identity.cores, 12);
const left = s.expiresAt.getTime() - Date.now();
assert.ok(left > 110_000 && left < 121_000, `expires in ${left} ms`);
assert.equal(sessions[1].expiresAt, undefined);
assert.equal(sessions[1].identity.token, "");

// Attaching takes a token of the session, which the key asks for.
await assert.rejects(client.connect("s1"), (e) => e.message.includes("does not have /sessionToken"));
answer["/sessionToken"] = { success: true, grpcUrl: "grpc://127.0.0.1:1", sessionToken: "bst_more" };
const attached = await client.connect("s1");
assert.equal(attached.getSessionId(), "s1");
assert.equal(attached.getIdentity().gpu, "NVIDIA GeForce RTX 4070 Ti SUPER");
assert.equal(attached.getSessionToken(), "bst_more");
assert.deepEqual(last("/sessionToken"), { sessionId: "s1", apiKey: "bsk_test" });
await assert.rejects(client.connect("nope"), (e) => e instanceof RentError && e.code === "SESSION_NOT_FOUND" && e.op === "connect");

// A token to pass on.
assert.equal(await client.sessionToken("s2"), "bst_more");
assert.deepEqual(last("/sessionToken"), { sessionId: "s2", apiKey: "bsk_test" });
answer["/sessionToken"] = { success: false, error: "SESSION_NOT_FOUND" };
await assert.rejects(client.sessionToken("gone"), (e) =>
  e instanceof RentError && e.op === "sessionToken" && e.message === "session token failed: SESSION_NOT_FOUND");

answer["/stop"] = { success: false, error: "SESSION_NOT_FOUND" };
await assert.rejects(client.stop("gone"), (e) => e instanceof RentError && e.message === "stop failed: SESSION_NOT_FOUND");
answer["/stopAll"] = { success: true, stopped: 2 };
assert.equal(await client.stopAll(), 2);

// Proxy URLs.
for (const [url, want] of [
  ["http://user:pass@proxy.example.com:8080", { scheme: "http", host: "proxy.example.com", port: 8080, username: "user", password: "pass" }],
  ["proxy.example.com:8080", { scheme: "http", host: "proxy.example.com", port: 8080 }],
  ["user:pass@proxy.example.com:8080", { scheme: "http", host: "proxy.example.com", port: 8080, username: "user", password: "pass" }],
  [" SOCKS5://proxy.example.com:1080 ", { scheme: "socks5", host: "proxy.example.com", port: 1080 }],
  ["socks5h://user@10.0.0.1:1080", { scheme: "socks5", host: "10.0.0.1", port: 1080, username: "user" }],
  ["http://user-country-de:p%40ss%3Aw@h:1/", { scheme: "http", host: "h", port: 1, username: "user-country-de", password: "p@ss:w" }],
  ["http://user:pass@[2001:db8::1]:8080", { scheme: "http", host: "2001:db8::1", port: 8080, username: "user", password: "pass" }],
]) {
  assert.deepEqual(parseProxy(url), want, url);
}
for (const url of ["", "proxy.example.com", "http://proxy.example.com", "https://proxy.example.com:443", "http://:8080",
  "http://proxy.example.com:0", "http://proxy.example.com:99999", "http://user:se cret@h:1", "http://user:%zz@h:1"]) {
  assert.throws(() => parseProxy(url), (e) => !e.message.includes("se cret"), url);
}

// A session is driven with its token alone, over the wire: a gateway that
// admits one token, as the server does, and keeps what each call came with.
const seen = [];
const gateway = http2.createServer(connectNodeAdapter({
  routes: (router) => router.service(Browser, {
    getPages(req) {
      seen.push(`${req.sessionId} ${req.sessionToken}`);
      if (req.sessionToken !== "bst_handed_on") throw new ConnectError("INVALID_SESSION_TOKEN", Code.PermissionDenied);
      return { success: true, pages: [{ pageId: "p1" }] };
    },
  }),
}));
await new Promise((r) => gateway.listen(0, "127.0.0.1", r));
const grpcUrl = `grpc://127.0.0.1:${gateway.address().port}`;

const handed = connectSession(grpcUrl, "s1", "bst_handed_on");
const pages = await handed.pages();
assert.equal(pages.length, 1);
assert.equal(seen.at(-1), "s1 bst_handed_on");
assert.equal(handed.getSessionToken(), "bst_handed_on");
assert.equal(handed.getGrpcUrl(), grpcUrl);
// The token drives the session but does not end it: nothing is stopped.
const stops = calls["/stop"].length;
assert.equal(await handed.stopBrowser(), undefined);
assert.equal(calls["/stop"].length, stops);
// Another token, or the account's key in its place, is turned away.
for (const token of ["bst_other", "bsk_account_key"]) {
  await assert.rejects(connectSession(grpcUrl, "s1", token).pages(), (e) => String(e.message).includes("INVALID_SESSION_TOKEN"), token);
  assert.equal(seen.at(-1), `s1 ${token}`);
}
for (const args of [["", "s1", "t"], [grpcUrl, "", "t"], [grpcUrl, "s1", ""]]) {
  assert.throws(() => connectSession(...args), BrowserScaleError);
}
gateway.close();

// A download's file: read from its link, saved whole or not at all.
const fileBody = Buffer.alloc(200000, "0123456789");
const fileServer = http.createServer((req, res) => {
  if (req.url === "/file") { res.writeHead(200, { "Content-Length": fileBody.length }); res.end(fileBody); return; }
  if (req.url === "/short") { res.writeHead(200, { "Content-Length": fileBody.length }); res.write(fileBody.subarray(0, 100)); res.destroy(); return; }
  const gone = req.url === "/gone";
  res.writeHead(gone ? 404 : 502, { "Content-Type": "application/json" });
  res.end(JSON.stringify(gone
    ? { success: false, error: "DOWNLOAD_NOT_FOUND" }
    : { success: false, error: "DOWNLOAD_UNAVAILABLE", message: "The machine does not serve it." }));
});
await new Promise((r) => fileServer.listen(0, "127.0.0.1", r));
const fileUrl = `http://127.0.0.1:${fileServer.address().port}`;
const proto = (link, state = "completed") => ({
  downloadId: "dl", url: "https://shop.test/invoice.pdf", suggestedFilename: "invoice.pdf", mimeType: "application/pdf",
  state, receivedBytes: 200000n, ...(link && { link: fileUrl + link }),
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bs-download-"));
try {
  const d = handed._download(proto("/file"));
  assert.equal(d.link, fileUrl + "/file");
  const read = Buffer.from(await new Response(await d.stream()).arrayBuffer());
  assert.ok(read.equals(fileBody));
  const saved = path.join(tmp, "made", "on", "the", "way", "invoice.pdf");
  await d.saveTo(saved);
  assert.ok(fs.readFileSync(saved).equals(fileBody));
  fs.writeFileSync(saved, "old");
  await d.saveTo(saved);
  assert.ok(fs.readFileSync(saved).equals(fileBody));

  const broken = path.join(tmp, "broken.pdf");
  await assert.rejects(handed._download(proto("/short")).saveTo(broken));
  assert.equal(fs.existsSync(broken), false);

  const failed = (command, code) => (e) => e instanceof CommandError && e.command === command && e.code === code;
  await assert.rejects(handed._download(proto("/gone")).saveTo(broken), failed("saveTo", "not_found"));
  assert.equal(fs.existsSync(broken), false);
  await assert.rejects(handed._download(proto("/gone")).stream(), failed("stream", "not_found"));
  await assert.rejects(handed._download(proto("/unavailable")).saveTo(broken),
    (e) => !(e instanceof CommandError) && e instanceof BrowserScaleError && e.message.includes("DOWNLOAD_UNAVAILABLE: The machine does not serve it."));
  const running = handed._download(proto("", "in_progress"));
  assert.equal(running.link, undefined);
  await assert.rejects(running.saveTo(broken), (e) => failed("saveTo", "no_file")(e) && e.message.includes("in_progress"));
  await assert.rejects(running.stream(), failed("stream", "no_file"));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
  fileServer.close();
}

server.close();
console.log("all checks passed");
process.exit(0);
