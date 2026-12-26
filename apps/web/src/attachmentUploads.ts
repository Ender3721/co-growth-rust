import { api, post, session } from "./api";
import type { CanvasMedia } from "./types";
import { t } from "./i18n";

function uploadError(error: unknown): Error {
  const message = error instanceof Error ? error.message : "";
  const messages: Record<string, string> = {
    attachment_batch_count_exceeded: t("一次最多加入 10 个文件，本批文件未加入；请减少文件后重选。"),
    attachment_file_size_exceeded: t("单个附件不能超过 30 MB，本批文件未加入；请减少文件大小后重选。"),
    attachment_batch_size_exceeded: t("本批文件超过 150 MB，全部未加入；请分批重选。"),
    attachment_upload_busy: t("已有 3 批附件正在上传，每批最多等待 3 分钟。请稍后重试。"),
    attachment_upload_expired: t("附件上传超过 3 分钟，已自动中止。请重新选择文件上传。"),
    attachment_upload_not_found: t("本批附件上传已失效，请重新选择文件上传。"),
    authentication_required: t("请先登录，再上传附件。")
  };
  return new Error(messages[message] || t("附件上传未完成，本批文件未加入，请重新选择。") + (message ? ` ${message}` : ""));
}

type Batch = { batch_id: string; file_ids: string[]; chunk_bytes: number };
type ValidateFiles = (developer: boolean) => void | Promise<void>;
const uploadTimeoutMs = 3 * 60_000;

function discardBatch(batch: string, headers: Record<string, string>) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5_000);
  return api(`/attachments/batches/${batch}`, { method: "DELETE", headers, signal: controller.signal })
    .catch(() => {}).finally(() => window.clearTimeout(timer));
}

async function uploadBatch<T>(files: File[], kinds: CanvasMedia["kind"][], validate: ValidateFiles, share: string,
  finish: (batch: Batch, options: RequestInit) => Promise<T>): Promise<T> {
  const token = session.token;
  const headers: Record<string,string> = share ? { "x-cg-share": share } : {};
  const controller = new AbortController();
  const options = { headers, signal: controller.signal };
  const deadline = Date.now() + uploadTimeoutMs;
  const timedOut = () => controller.signal.aborted || Date.now() >= deadline;
  const current = () => {
    if (timedOut()) { controller.abort(); throw new Error("attachment_upload_expired"); }
    if (token !== session.token) throw new Error(t("登录状态已变化，本批文件未加入。"));
  };
  let batch = "";
  async function transfer() {
    const limits = await api<{ developer: boolean }>("/attachments/limits", options); current();
    await validate(limits.developer); current();
    const started = await post<Batch>("/attachments/batches", {
      files: files.map((file, index) => ({ name: file.name.slice(0, 240) || "file", size: file.size, type: file.type, kind: kinds[index] }))
    }, options);
    batch = started.batch_id; current();
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      for (let offset = 0; offset < file.size || offset === 0; offset += started.chunk_bytes) {
        current();
        await api(`/attachments/batches/${batch}/files/${started.file_ids[index]}?offset=${offset}`, {
          ...options, method: "PUT", headers: { ...headers, "content-type": "application/octet-stream" }, body: file.slice(offset, offset + started.chunk_bytes)
        });
        current();
        if (!file.size) break;
      }
    }
    current();
    const result = await finish(started, options); current();
    return result;
  }
  let timer: number;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => { controller.abort(); reject(new Error("attachment_upload_expired")); }, uploadTimeoutMs);
  });
  try {
    // File preparation can also stall without observing an AbortSignal.
    return await Promise.race([transfer(), timeout]);
  } catch (error) {
    if (batch && token === session.token) {
      const cleanup = discardBatch(batch, headers);
      if (!timedOut()) await Promise.race([cleanup, timeout]).catch(() => {});
    }
    if (timedOut()) throw uploadError(new Error("attachment_upload_expired"));
    // Local validation already identifies the offending file; keep its useful message.
    if (error instanceof Error && /本批文件未加入|全部未加入/.test(error.message)) throw error;
    throw uploadError(error);
  } finally { window.clearTimeout(timer!); }
}

export function uploadAttachmentFiles(files: File[], kinds: CanvasMedia["kind"][], validate: ValidateFiles): Promise<CanvasMedia[]> {
  const share = new URLSearchParams(location.search).get("share") || "";
  return uploadBatch(files, kinds, validate, share, async (batch, options) => {
    const result = await post<{ media: CanvasMedia[] }>(`/attachments/batches/${batch.batch_id}/complete`, {}, options);
    return batch.file_ids.map(id => {
      const item = result.media.find(item => item.id === id);
      if (!item) throw new Error("attachment_upload_incomplete");
      return { ...item, createdAt: new Date().toISOString() };
    });
  });
}

// A chat attachment becomes durable in the transaction that inserts its message.
export function stageFriendFiles(files: File[], kinds: CanvasMedia["kind"][], validate: ValidateFiles) {
  return uploadBatch(files, kinds, validate, "", async batch => batch);
}
