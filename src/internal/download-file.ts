import { BrowserScaleError, CommandError } from "../errors.ts";

/**
 * Starts reading a download's file from its link. `command` is the call the
 * file is read for, as an error names it.
 */
export async function openDownloadFile(
  command: string,
  link: string | undefined,
  state: string,
): Promise<ReadableStream<Uint8Array>> {
  if (!link) {
    throw new CommandError({
      command,
      code: "no_file",
      message:
        state === "completed"
          ? "the download has no link to its file"
          : `the download is ${state}: only a completed one has a file`,
    });
  }
  const resp = await fetch(link);
  if (resp.ok && resp.body) return resp.body;
  let failure: { error?: string; message?: string } = {};
  try {
    failure = (await resp.json()) as typeof failure;
  } catch {
    // Not the API's JSON: the status is all there is to say.
  }
  if (failure.error === "DOWNLOAD_NOT_FOUND") {
    throw new CommandError({
      command,
      code: "not_found",
      message: "the file is gone: the browser ended or the download was removed",
    });
  }
  const detail = [failure.error, failure.message].filter(Boolean).join(": ");
  throw new BrowserScaleError(
    `${command}: HTTP ${resp.status}: ${detail || "the link did not answer with the file"}`,
  );
}

/**
 * Writes a download's file to `path`. Node only: the modules it needs are
 * loaded when it is called, by names a bundler for the browser does not
 * follow.
 */
export async function saveDownloadFile(link: string | undefined, state: string, path: string): Promise<void> {
  if (typeof process === "undefined" || !process.versions?.node) {
    throw new BrowserScaleError(
      "saveTo: there are no files to write to here; read stream(), or open the download's link",
    );
  }
  const load = (name: string) => import(name);
  const fs: typeof import("node:fs") = await load("node:fs");
  const nodePath: typeof import("node:path") = await load("node:path");
  const { Readable }: typeof import("node:stream") = await load("node:stream");
  const { pipeline }: typeof import("node:stream/promises") = await load("node:stream/promises");

  const body = await openDownloadFile("saveTo", link, state);
  try {
    await fs.promises.mkdir(nodePath.dirname(path), { recursive: true });
    await pipeline(
      Readable.fromWeb(body as unknown as Parameters<typeof Readable.fromWeb>[0]),
      fs.createWriteStream(path),
    );
  } catch (err) {
    await body.cancel().catch(() => {});
    await fs.promises.rm(path, { force: true }).catch(() => {});
    throw err;
  }
}
