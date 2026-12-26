import React, { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, CircleAlert } from "lucide-react";
import type { NodeView } from "prosemirror-view";
import { t, useUiLanguage } from "./i18n";
import { copyPlainText } from "./textClipboard";

export function CodeCopyButton({ readCode }: { readCode: () => string }) {
  useUiLanguage();
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const timer = window.setTimeout(() => setStatus("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [status]);
  const label = status === "copied" ? t("已复制") : status === "failed" ? t("未能复制，请选中文本手动复制。") : t("复制代码");
  const Icon = status === "copied" ? Check : status === "failed" ? CircleAlert : Copy;
  return <button type="button" className="markdown-code-copy nodrag nopan" title={label} aria-label={label}
    onPointerDown={event => event.stopPropagation()} onMouseDown={event => { event.preventDefault(); event.stopPropagation(); }}
    onMouseUp={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
    onClick={async event => {
      event.stopPropagation();
      try {
        await copyPlainText(readCode(), event.currentTarget.closest("dialog") ?? document.body);
        setStatus("copied");
      } catch { setStatus("failed"); }
    }}><Icon size={15} aria-hidden="true" /></button>;
}

export function MarkdownCodeBlock({ source, children }: { source: string; children: ReactNode }) {
  return <div className="markdown-code-block">{children}<CodeCopyButton readCode={() => source} /></div>;
}

// ProseMirror edits only the code element. The copy control lives outside the document content.
export function editableCodeBlock(buttons: Map<HTMLElement, () => string>): NodeView {
  const dom = document.createElement("div"), pre = document.createElement("pre");
  const contentDOM = document.createElement("code"), controls = document.createElement("span");
  dom.className = "markdown-code-block";
  controls.contentEditable = "false";
  pre.append(contentDOM);
  dom.append(pre, controls);
  buttons.set(controls, () => contentDOM.textContent ?? "");
  return {
    dom, contentDOM,
    stopEvent: event => controls.contains(event.target as Node),
    ignoreMutation: mutation => controls.contains(mutation.target),
    destroy: () => { buttons.delete(controls); }
  };
}
