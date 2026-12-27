import { useId, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { Braces, Check, Code2, Download, FileUp, GitFork, Network, PanelsTopLeft, Table2, Waypoints, X } from "lucide-react";
import { t, useUiLanguage } from "../../i18n";
import type { CanvasDetail } from "../../types";
import { fileStem, prepareExport, targets, type Format, type Projection, type Table } from "./exchange";
import { mixedDirections } from "./model";
import { Preview } from "./Preview";
import "./panel.css";

type Props = {
  triggerRef?: Ref<HTMLButtonElement>;
  snapshot: () => CanvasDetail;
  selected: readonly string[];
  enabled: boolean;
  relationKind?: Projection["relationKind"];
  onOpenChange?: (open: boolean) => void;
  onImport?: () => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
};
type Snapshot = { detail: CanvasDetail; selection: ReadonlySet<string> };
const icons = { canvas: PanelsTopLeft, graphml: Network, dot: GitFork, drawio: Waypoints, csv: Table2, json: Braces };

function descriptions() {
  return {
    canvas: [t("Obsidian 白板"), t("保留卡片位置和大小，分组转成矩形框。标题和正文合并为卡片文字。")],
    graphml: [t("Gephi 等图分析工具"), t("保留节点属性、坐标和连线方向。省略装饰框，布局由读取工具决定。")],
    dot: [t("Graphviz 自动排版"), t("按连线重新排版，省略装饰框。正文放在提示文字中，无向线不显示箭头。")],
    drawio: [t("可编辑的流程图"), t("保留位置、文字和连线。分组转成独立边框，长文字可在目标工具中拉大查看。")],
    csv: [t("Excel 等电子表格"), t("用编号对应节点和连线。合并表还包含分组和成员编号。可分别导出节点表和连线表。")],
    json: [t("安卓离线阅读"), t("包含整张画布、全部正文、应用字段和附件信息，可能含内嵌文件。分享前请检查。")]
  };
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  try {
    link.href = url; link.download = name;
    document.body.append(link); link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
const explanation = (error: unknown) => error instanceof Error ? error.message : t("导出失败");

export function GraphTransfer({ triggerRef, snapshot, selected, onError, ...props }: Props) {
  const [data, setData] = useState<Snapshot>();
  useUiLanguage();
  return <>
    <button ref={triggerRef} type="button" className="graph-export-trigger" aria-haspopup="dialog" onClick={() => {
      try {
        const detail = snapshot();
        setData({ detail, selection: new Set(selected) });
      } catch (error) { onError(explanation(error)); }
    }}><Download size={15}/>{props.onImport ? t("导出/导入画布") : t("导出画布")}</button>
    {data && createPortal(<Panel {...props} {...data} close={() => setData(undefined)}/>, document.body)}
  </>;
}

function Panel({ detail, selection, enabled, relationKind, onOpenChange, onImport, onNotice, close }:
  Omit<Props, "triggerRef" | "snapshot" | "selected" | "onError"> & Snapshot & { close: () => void }) {
  const heading = useId(), dialog = useRef<HTMLDialogElement>(null);
  const [format, choose] = useState<Format>(enabled ? "canvas" : "json");
  const [name, rename] = useState(() => fileStem(detail.canvas.title));
  const [selectedOnly, restrict] = useState(false), [includeContent, include] = useState(true);
  const [table, setTable] = useState<Table>("all"), [uniform, unify] = useState(false);
  const [code, viewCode] = useState(false), [failure, fail] = useState("");
  const lang = useUiLanguage();
  const native = format === "json", target = targets[format], info = descriptions();
  const onlyEdges = format === "csv" && table === "edges";
  const options = useMemo(() => {
    try {
      const file = prepareExport(detail, format, {
        selected: selectedOnly ? selection : undefined, includeContent: includeContent && !onlyEdges,
        table, uniformDirection: uniform, relationKind
      });
      return { file };
    } catch (error) { return { error: explanation(error) }; }
  }, [detail, selection, selectedOnly, includeContent, onlyEdges, format, table, uniform, relationKind, lang]);
  const { file } = options;
  const noRows = file && !(file.totals.nodes || file.totals.edges || file.totals.groups);
  const extension = format === "csv" && table !== "all" ? table + ".csv" : target.extension;
  const filename = fileStem(name) + "." + extension;
  const limited = selectedOnly || !includeContent;
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector<HTMLButtonElement>('.cge-formats [aria-pressed=true]')?.focus({preventScroll:true});
    onOpenChange?.(true);
    return () => { element.close(); onOpenChange?.(false); };
  }, [onOpenChange]);

  function save() {
    if (!file || (noRows && !native)) return;
    try {
      download(file.blob, filename);
      onNotice(t("已开始下载 {0}。原画布保持不变。", filename));
      close();
    } catch (error) { fail(explanation(error)); }
  }
  return <dialog className="cge-dialog" ref={dialog} aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); close(); }}
    onPointerDown={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) close(); }}
    onKeyDown={event => {
      event.stopPropagation();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") event.preventDefault();
    }}>
    <div className="cge-shell">
      <header>
        <h2 id={heading}>{t("导出画布")}</h2>
        {onImport && <button type="button" className="cge-import" title={t("导入 Co-Growth JSON 或 GraphML")}
          onClick={() => { close(); onImport(); }}><FileUp size={15}/>{t("导入画布")}<small>JSON / GraphML</small></button>}
        <button type="button" className="cge-close" aria-label={t("关闭")} onClick={close}><X size={18}/></button>
      </header>
      <div className="cge-body">
        <div className="cge-formats" role="group" aria-label={t("导出格式")}>
          {(Object.keys(targets) as Format[]).map(id => {
            if (id !== "json" && !enabled) return null;
            const Icon = icons[id];
            return <button type="button" key={id} data-format={id} aria-pressed={id === format}
              disabled={id === "json" && limited} title={id === "json" && limited ? t("Co-Growth JSON 需要导出整张画布及正文。") : undefined}
              onClick={() => { choose(id); fail(""); }}>
              <Icon size={19}/><span><strong>{targets[id].name}</strong>
                <small>{id === "json" && limited ? t("需整图和正文") : info[id][0]}</small></span>
              {id === format && <Check size={15}/>}
            </button>;
          })}
        </div>
        <div className="cge-main">
          {!native && <div className="cge-options">
            <div className="cge-toggle" role="group" aria-label={t("导出范围")}>
              <button type="button" aria-pressed={!selectedOnly} onClick={() => restrict(false)}>{t("整张画布")}</button>
              <button type="button" aria-pressed={selectedOnly} disabled={!selection.size} onClick={() => restrict(true)}
                title={t("只保留两端都在选区内的连线")}>{t("仅选中（{0}）", selection.size)}</button>
            </div>
            {!onlyEdges && <label><input type="checkbox" checked={includeContent} onChange={e => include(e.target.checked)}/>{t("包含正文")}</label>}
          </div>}
          {format === "csv" && <label className="cge-extra">{t("表格内容")}
            <select value={table} onChange={e => setTable(e.target.value as Table)}>
              <option value="all">{t("合并表")}</option>
              <option value="nodes">{t("仅节点")}</option>
              <option value="edges">{t("仅连线")}</option>
            </select>
          </label>}
          {format === "graphml" && file && mixedDirections(file.graph) &&
            <label className="cge-extra"><input type="checkbox" checked={uniform} onChange={e => unify(e.target.checked)}/>
              {t("兼容 NetworkX，统一为有向图并另存原方向")}</label>}
          <div className="cge-preview">
            <div className="cge-preview-head">
              <strong>{code ? t("文件内容") : format === "csv" ? t("前 6 行") : t("结构预览")}</strong>
              {file && <small>{file.blob.size < 1024 ? file.blob.size + " B" : (file.blob.size / 1024).toFixed(1) + " KB"}</small>}
              <button type="button" aria-pressed={code} onClick={() => viewCode(!code)}>
                {code ? <Network size={14}/> : <Code2 size={15}/>}{code ? t("返回预览") : t("文件内容")}
              </button>
            </div>
            <div className="cge-stage">
              {file && <Preview graph={file.graph} format={format} table={table} source={file.source} code={code}/>}
              {options.error && <p role="alert">{options.error}</p>}
            </div>
            {file && <div className="cge-counts" aria-live="polite">
              {noRows ? t("当前范围内没有可导出的数据。") : <>
                {!onlyEdges && <span>{t("节点数 {0}", file.totals.nodes)}</span>}
                {!(format === "csv" && table === "nodes") && <span>{t("连线数 {0}", file.totals.edges)}</span>}
                {file.totals.groups > 0 && <span>{t("分组数 {0}", file.totals.groups)}</span>}
              </>}
            </div>}
          </div>
          <div className="cge-description">
            <p>{info[format][1]}</p>
            {!native && <p>{t("外部格式不含附件、评论和编辑历史。")}</p>}
          </div>
          {file?.exceedsImportLimit && <p role="alert">{t("文件超过 20 MB，可以下载。若要导回 Co-Growth，请先缩小范围或拆分画布。")}</p>}
          {failure && <p role="alert">{failure}</p>}
        </div>
      </div>
      <footer>
        <label className="cge-filename">
          <input aria-label={t("文件名")} value={name} maxLength={100} onChange={e => rename(e.target.value)}
            onBlur={() => rename(fileStem(name))} placeholder="canvas"/>
          <span>.{extension}</span>
        </label>
        <button type="button" className="cge-save" disabled={!file || (noRows && !native)} onClick={save}>
          <Download size={16}/>{t("下载文件")}
        </button>
      </footer>
    </div>
  </dialog>;
}
