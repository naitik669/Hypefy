/**
 * A storage upload that reports its bytes and can be stopped mid-file.
 *
 * supabase-js's storage.upload() is a fetch: it gives no progress while the
 * body is in flight and takes no AbortSignal. So the upload bar had to be a
 * timer, and Cancel on a Shot (one file) did nothing until the whole clip had
 * gone up, after which it was deleted. XMLHttpRequest is the one browser API
 * with progress events for a request body, and abort() stops the bytes.
 *
 * The request is the one storage-js sends for a Blob, field for field: a
 * POST to /storage/v1/object/{bucket}/{path}, the body as multipart form
 * data with cacheControl first and the file under an empty name, x-upsert,
 * the project key, and the signed-in person's token. Same request, so the
 * same bucket rules, size limits and type checks apply as before.
 *
 * Its dependencies come in as arguments, so the tests drive it with a fake
 * request rather than reading its source.
 */

import { UploadCancelled } from "@hypefy/core/upload-error";

/** The parts of XMLHttpRequest this uses, so a test can stand in for it. */
export type XhrLike = {
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  send(body: FormData): void;
  abort(): void;
  status: number;
  responseText: string;
  upload: { onprogress: ((e: { loaded: number; total: number; lengthComputable: boolean }) => void) | null };
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
};

export type PutDeps = {
  /** The project URL, e.g. https://xyz.supabase.co. */
  baseUrl: string;
  /** The public project key. Sent as `apikey`, and as the token when signed out. */
  apiKey: string;
  /** The signed-in person's access token, or null. */
  getToken: () => Promise<string | null>;
  makeXhr: () => XhrLike;
};

export type PutError = { message: string; error?: string; statusCode?: string | number };

/** What a failed storage response says, in the shape uploadFailureMessage reads. */
function errorFrom(status: number, text: string): PutError {
  try {
    const body = JSON.parse(text) as { message?: unknown; error?: unknown; statusCode?: unknown };
    return {
      message: typeof body.message === "string" ? body.message : `Upload failed (${status})`,
      error: typeof body.error === "string" ? body.error : undefined,
      statusCode: typeof body.statusCode === "string" || typeof body.statusCode === "number" ? body.statusCode : status,
    };
  } catch {
    return { message: `Upload failed (${status})`, statusCode: status };
  }
}

/**
 * Upload one object. Resolves with `{ error }` like storage.upload() does;
 * throws UploadCancelled when the signal aborts, before or during the send,
 * so it unwinds through the same catch as a cancel between files.
 */
export async function putObject(
  deps: PutDeps,
  args: {
    bucket: string;
    path: string;
    body: Blob;
    upsert?: boolean;
    /** Bytes sent so far and the total, as the request reports them. */
    onProgress?: (sent: number, total: number) => void;
    signal?: AbortSignal;
  },
): Promise<{ error: PutError | null }> {
  const token = (await deps.getToken()) ?? deps.apiKey;
  // After the token, which is the one await before the send: a cancel
  // pressed before the call or during that read both land here.
  if (args.signal?.aborted) throw new UploadCancelled();

  const form = new FormData();
  form.append("cacheControl", "3600");
  form.append("", args.body);

  const xhr = deps.makeXhr();
  return new Promise((resolve, reject) => {
    const onAbort = () => xhr.abort();
    const done = () => args.signal?.removeEventListener("abort", onAbort);

    xhr.open("POST", `${deps.baseUrl}/storage/v1/object/${args.bucket}/${args.path}`);
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", deps.apiKey);
    xhr.setRequestHeader("x-upsert", String(!!args.upsert));
    xhr.upload.onprogress = (e) => {
      const total = e.lengthComputable && e.total > 0 ? e.total : args.body.size;
      args.onProgress?.(Math.min(e.loaded, total), total);
    };
    xhr.onload = () => {
      done();
      if (xhr.status >= 200 && xhr.status < 300) resolve({ error: null });
      else resolve({ error: errorFrom(xhr.status, xhr.responseText) });
    };
    // The words storage.upload() produces when fetch cannot reach the
    // server, so uploadFailureMessage says "check your connection" as before.
    xhr.onerror = () => {
      done();
      resolve({ error: { message: "Failed to fetch" } });
    };
    xhr.onabort = () => {
      done();
      reject(new UploadCancelled());
    };
    args.signal?.addEventListener("abort", onAbort);
    xhr.send(form);
  });
}

/**
 * A bucket with the two methods the upload code calls, uploading through
 * putObject. Shaped like storage.from(bucket) so callers that take one —
 * uploadPostPhoto among them — need no change.
 *
 * `onBytes` is told the bytes sent through this bucket so far, across every
 * upload made with it, so a photo sent after its small grid copy keeps
 * counting up rather than starting again from nothing.
 */
export function progressBucket(
  deps: PutDeps,
  bucket: string,
  publicUrl: (path: string) => string,
  opts: { onBytes?: (sent: number) => void; signal?: AbortSignal },
) {
  let finished = 0;
  return {
    upload: async (path: string, body: Blob, options?: { contentType?: string; upsert?: boolean }) => {
      const r = await putObject(deps, {
        bucket,
        path,
        body,
        upsert: options?.upsert,
        onProgress: (sent) => opts.onBytes?.(finished + sent),
        signal: opts.signal,
      });
      if (!r.error) {
        finished += body.size;
        opts.onBytes?.(finished);
      }
      return r;
    },
    getPublicUrl: (path: string) => ({ data: { publicUrl: publicUrl(path) } }),
  };
}
