import { api, ApiError } from "@/api/client";
import type { MediaOut } from "@/api/types";
import { useLibrary } from "./store";
import { workspaceById } from "./workspaces";

export type UploadResult =
  | { ok: true; url: string }
  | { ok: false; code: "quota" | "too_large" | "signed_out" | "error"; message: string };

export async function uploadMedia(file: Blob, name = "upload"): Promise<UploadResult> {
  const ws = workspaceById(useLibrary.getState().activeWorkspace);
  if (!ws) return { ok: false, code: "signed_out", message: "Please sign in to upload." };
  const form = new FormData();
  form.append("file", file, name);
  try {
    const out = await api<MediaOut>("POST", `/workspaces/${ws.id}/media`, { form });
    return { ok: true, url: out.url };
  } catch (e) {
    if (e instanceof ApiError) {
      const code = (e.detail as { code?: string } | null)?.code;
      return {
        ok: false,
        code: code === "quota" || code === "too_large" ? code : "error",
        message: e.message,
      };
    }
    return { ok: false, code: "error", message: "Upload failed." };
  }
}
