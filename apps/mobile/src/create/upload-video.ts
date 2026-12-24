import * as FileSystem from "expo-file-system/legacy";
import type { Session } from "@supabase/supabase-js";
import { tolerate } from "@hypefy/core/query";
import { supabase, supabaseAnonKey } from "@/supabase";
import type { UploadVideo } from "@/create/shot";

/** Streamed from disk to the signed URL, with supabase-js's headers (as create-shot). */
export const uploadVideo: UploadVideo = async (signedUrl, uri, contentType) => {
  try {
    // Without a session the signed URL still works; the header is a courtesy.
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    const res = await FileSystem.uploadAsync(signedUrl, uri, {
      httpMethod: "PUT",
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        "content-type": contentType,
        "x-upsert": "false",
        "cache-control": "max-age=3600",
        apikey: supabaseAnonKey,
        ...(session ? { authorization: `Bearer ${session.access_token}` } : {}),
      },
    });
    return res.status >= 200 && res.status < 300 ? { ok: true } : { ok: false, error: `Upload failed (${res.status}).` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Upload failed." };
  }
};
