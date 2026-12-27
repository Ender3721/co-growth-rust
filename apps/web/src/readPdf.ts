import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export async function readPdf(file: File, signal: AbortSignal, translate: (key: string) => string,
  scan?: (page: import("pdfjs-dist").PDFPageProxy, number: number) => Promise<string>,
  progress?: (page:number, total:number, empty:boolean) => void) {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const data = await file.arrayBuffer();
  signal.throwIfAborted();
  const task = getDocument({ data });
  let cleanup:Promise<void>|undefined;
  const destroy = () => cleanup ??= task.destroy();
  const cancel = () => { void destroy().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 500) throw new Error(translate("PDF 页数过多，请拆分后分析"));
    const pages: string[] = [];
    let length = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(i);
      try {
        const content = await page.getTextContent();
        let text = content.items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("");
        if (scan && !text.trim()) text = await scan(page, i);
        length += text.length;
        if (length > 400000) throw new Error(translate("文件文本超过 40 万字符，请拆分后分析"));
        signal.throwIfAborted();
        progress?.(i, pdf.numPages, !text.trim());
        pages.push(text);
      } finally { page.cleanup(); }
    }
    return pages.join("\n\n");
  } finally {
    signal.removeEventListener("abort", cancel);
    await destroy();
  }
}
