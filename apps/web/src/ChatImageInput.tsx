import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from "react";
import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { createPortal } from "react-dom";
import { t, useUiLanguage } from "./i18n";
import { clipboardImages } from "./inlineImages";
import { sessionKey } from "./nativeTransport";
import { CHAT_IMAGE_ACCEPT, CHAT_IMAGE_MAX_COUNT, CHAT_IMAGE_TOTAL_MAX_BYTES, chatImageBytes, prepareChatImages, validChatImage, type ChatImage } from "./chatImages";
import "./chatImages.css";

type Options = { disabled?: boolean; onBusyChange?: (busy: boolean) => void; onPending?: (promise: Promise<void>) => void };

export function useChatImages(options: Options = {}) {
  const [images, setImagesState] = useState<ChatImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const epoch = useRef(0), alive = useRef(true), reading = useRef(false);
  const latest = useRef({ images, options });
  latest.current = { images, options };
  const setImages = useCallback((next: readonly ChatImage[]) => {
    epoch.current++;
    if (reading.current) latest.current.options.onBusyChange?.(false);
    reading.current = false;
    setBusy(false); setError("");
    const valid = next.length <= CHAT_IMAGE_MAX_COUNT && next.every(validChatImage)
      && next.reduce((sum, image) => sum + chatImageBytes(image), 0) <= CHAT_IMAGE_TOTAL_MAX_BYTES;
    const checked = valid ? next.map(image => ({ ...image })) : [];
    if (!valid) setError(t("图片无法恢复，请重新添加图片"));
    latest.current.images = checked;
    setImagesState(checked);
  }, []);
  const clear = useCallback(() => setImages([]), [setImages]);
  useEffect(() => {
    alive.current = true;
    const reset = (event: StorageEvent) => { if (event.key === sessionKey || event.key === null) clear(); };
    window.addEventListener("storage", reset);
    return () => {
      alive.current = false; epoch.current++;
      if (reading.current) latest.current.options.onBusyChange?.(false);
      reading.current = false;
      window.removeEventListener("storage", reset);
    };
  }, [clear]);
  const addFiles = useCallback((files: readonly File[]) => {
    if (!files.length || reading.current || latest.current.options.disabled || !alive.current) return;
    const version = ++epoch.current, previous = latest.current.images;
    reading.current = true; setBusy(true); setError(""); latest.current.options.onBusyChange?.(true);
    const promise = (async () => {
      try {
        const added = await prepareChatImages(files, previous);
        if (!alive.current || epoch.current !== version) return;
        const next = [...previous, ...added];
        latest.current.images = next; setImagesState(next);
      } catch (caught) {
        if (alive.current && epoch.current === version) setError(caught instanceof Error ? caught.message : t("图片读取失败"));
      } finally {
        if (alive.current && epoch.current === version) { reading.current = false; setBusy(false); latest.current.options.onBusyChange?.(false); }
      }
    })();
    latest.current.options.onPending?.(promise);
    return promise;
  }, []);
  const onPaste = useCallback((event: ClipboardEvent<HTMLElement>) => {
    const files = clipboardImages(event.clipboardData);
    if (!files.length) return;
    event.preventDefault(); event.stopPropagation();
    void addFiles(files);
  }, [addFiles]);
  const remove = useCallback((index: number) => setImages(latest.current.images.filter((_, i) => i !== index)), [setImages]);
  const isBusy = useCallback(() => reading.current, []);
  return { images, busy, error, addFiles, onPaste, setImages, clear, remove, isBusy };
}

export type ChatImageComposer = ReturnType<typeof useChatImages>;

export function ChatImagePreview({ images, onRemove, disabled = false }: { images: readonly ChatImage[]; onRemove?: (index: number) => void; disabled?: boolean }) {
  useUiLanguage();
  const [preview, setPreview] = useState<ChatImage | null>(null);
  useEffect(() => { setPreview(null); }, [images]);
  return images.length ? <><div className="chat-image-previews">{images.map((image, index) => <figure className="chat-image-preview" key={`${index}:${image.name}`}>
    <a href={image.data_url} target="_blank" rel="noopener noreferrer" aria-label={t("查看图片：{0}", image.name)} onClick={event => { event.preventDefault(); setPreview(image); }}><img src={image.data_url} alt={image.name} /></a>
    <figcaption title={image.name}>{image.name}</figcaption>
    {onRemove && <button type="button" disabled={disabled} aria-label={t("移除图片：{0}", image.name)} onClick={() => onRemove(index)}><X size={13}/></button>}
  </figure>)}</div>{preview && <ChatImageLightbox image={preview} onClose={() => setPreview(null)}/>}</> : null;
}

function ChatImageLightbox({ image, onClose }: { image: ChatImage; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  return createPortal(<dialog ref={dialog} className="chat-image-lightbox" aria-label={t("查看图片：{0}", image.name)} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <button type="button" autoFocus onClick={onClose}>{t("关闭")}</button><img src={image.data_url} alt={image.name}/>
  </dialog>, document.body);
}

export function ChatImageInput({ composer, disabled = false, compact = false, showPicker = true }: { composer: ChatImageComposer; disabled?: boolean; compact?: boolean; showPicker?: boolean }) {
  useUiLanguage();
  const fileInput = useRef<HTMLInputElement>(null);
  if (!showPicker && !composer.images.length && !composer.busy && !composer.error) return null;
  return <div className="chat-image-picker nodrag nopan nowheel" onPointerDown={event => event.stopPropagation()}>
    <ChatImagePreview images={composer.images} onRemove={composer.remove} disabled={disabled}/>
    <div className="chat-image-toolbar">
      {showPicker && <button type="button" aria-label={t("添加图片")} title={t("添加图片")} disabled={disabled || composer.busy || composer.images.length >= CHAT_IMAGE_MAX_COUNT} onClick={() => fileInput.current?.click()}><ImagePlus size={15}/>{!compact && t("添加图片")}</button>}
      {(!compact || composer.busy) && <span className="chat-image-status" role="status">{composer.busy ? <><LoaderCircle className="spin" size={14}/>{t("正在读取图片…")}</> : t("可粘贴图片 · 最多 4 张 · 图片会缩放压缩后发送")}</span>}
    </div>
    <input ref={fileInput} type="file" hidden accept={CHAT_IMAGE_ACCEPT} multiple disabled={disabled || composer.busy} onChange={event => {
      const files = Array.from(event.currentTarget.files || []); event.currentTarget.value = ""; void composer.addFiles(files);
    }}/>
    {composer.error && <p className="chat-image-error" role="alert">{composer.error}</p>}
  </div>;
}
