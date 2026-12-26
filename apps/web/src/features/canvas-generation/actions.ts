import { t, intlLocale } from "../../i18n";
import { CANVAS_NODE_LIMIT, CANVAS_EDGE_LIMIT, type CanvasNode } from "../../types";
import { defaultImageQuestion, type ChatImage } from "../../chatImages";
import { selectedImageText, imageTextKey, type CanvasImageSelection } from "../../canvasImageText";
import { canvasImageContextText, canvasImageSourceFingerprint, canvasSourceImages, prepareCanvasSourceImages } from "../../canvasSourceImages";
import { canvasImageMedia, canvasQuestionImages, canvasRequestImageError } from "../../canvasChatImages";
import { presentationOf, withPresentation } from "../../canvasPresentation";
import { refreshContext, isCanvasContentNode } from "../../canvasObjects";
import { conversationForRequest } from "../../canvasConversation";
import { canvasFollowUpContext } from "../../canvasFollowUp";
import { explanationPlacement } from "../../canvasExplanationLayout";
import { canvasRetryGeneration, canvasRetryValidationError, canvasGenerationContext, type CanvasGeneration } from "./snapshot";
import type { GenerationOperations, GenerationActionPorts, GenerationActions } from "./contracts";

export function createGenerationActions(runtime: GenerationOperations, getPorts: () => GenerationActionPorts): GenerationActions {
  const withNodeImages = async (key: string, nodeId: string, explicit: ChatImage[], history: ChatImage[], includeSource: boolean,
    ready: (images: ChatImage[]) => Promise<boolean>, selectedImageKey?: string): Promise<boolean> => {
    return Boolean(await runtime.prepare(key, async ({signal, current}) => {
      const ports = getPorts();
      try {
        ports.flushEditors();
        const nodes = ports.read().nodes;
        if (!nodes.some(node => node.id === nodeId)) { ports.error(t("来源卡片已删除，请重新添加原图后提问")); return false; }
        const fingerprint = canvasImageSourceFingerprint(nodeId, nodes);
        const sources = includeSource ? canvasSourceImages(nodeId, nodes, Boolean(selectedImageKey))
          .filter(source => !selectedImageKey || imageTextKey(source.url) === selectedImageKey) : [];
        if (includeSource && selectedImageKey && !sources.length) throw new Error(t("划选的原图已缺失，请重新添加原图后重试"));
        if (sources.length) ports.notice(t("正在读取卡片图片…"));
        const images = await prepareCanvasSourceImages(sources, explicit, history, signal);
        if (!current()) return false;
        ports.flushEditors();
        if (fingerprint !== canvasImageSourceFingerprint(nodeId, ports.read().nodes)) {
          ports.error(t("来源卡片已变化，请核对内容后重新提问；问题已保留")); return false;
        }
        return await ready(images);
      } catch (error) { if (current()) ports.error((error as Error).message); return false; }
    }));
  };
  const retryNodeGeneration = async (nodeId: string, question?: string) => {
    const ports = getPorts();
    if (!runtime.available() || runtime.running(nodeId)) return false;
    ports.flushEditors();
    const nodes = ports.read().nodes;
    const node = nodes.find(item => item.id === nodeId);
    if (!node || node.cardId || node.collectionCardId || ports.collectionIds().has(nodeId)) return false;
    const generation = canvasRetryGeneration(node, nodes, new Set(runtime.getSnapshot().pendingIds), ports.multiTurnEnabled?.() === true);
    if (!generation) return false;
    if (ports.allowQuestion?.(false) === false) return false;
    const request = generation.request;
    request.html_embed_enabled = ports.htmlEmbedEnabled();
    const selectedImage = generation.kind === "explain" ? presentationOf(node)?.imageSource : undefined;
    if (selectedImage) { request.source_context_snippet = ""; delete request.user_question; }
    if (question !== undefined) request[generation.kind === "explain" ? "selected_text" : generation.kind === "follow-up" ? "user_question" : "question"] = question.trim();
    const savedImages = Array.isArray(request.images) ? request.images as ChatImage[] : canvasQuestionImages(node);
    const history = Array.isArray(request.conversation_history) ? (request.conversation_history as Array<{ images?: ChatImage[] }>).flatMap(item => item.images || []) : [];
    // Retrying is the same question. Never supplement its snapshot from ancestors.
    const includeSource = false;
    const sourceId = includeSource && node.parentNodeId ? node.parentNodeId : nodeId;
    return await withNodeImages(`retry:${nodeId}`, sourceId, savedImages, history, includeSource, async images => {
      const latest = ports.read().nodes.find(item => item.id === nodeId);
      if (!latest || latest.cardId || latest.collectionCardId || JSON.stringify(latest.generation) !== JSON.stringify(node.generation)) return false;
      if (images.length) {
        request.images = images;
        if (!request.selected_text && (generation.kind === "follow-up" || generation.kind === "explain")) request.selected_text = t("图片卡片");
      }
      const imageError = canvasRequestImageError(generation.request);
      if (imageError) { ports.error(imageError); return false; }
      const invalid = canvasRetryValidationError(generation);
      if (invalid) {
        ports.error(invalid.reason === "question-too-long" ? t("问题最多可输入 {0} 个字符", invalid.limit)
          : invalid.reason === "selection-too-long" ? t("原选中文字超过 {0} 个字符，无法直接重新生成", invalid.limit)
          : invalid.reason === "missing-question" ? t("原问题已缺失，无法重新生成")
          : invalid.reason === "missing-source" ? t("原选中文字已缺失，无法重新生成")
          : t("重试上下文不完整或超过长度限制，无法重新生成"));
        return false;
      }
      if (images.length) ports.updateNodes(items => items.map(item => {
        if (item.id !== nodeId) return item;
        const existing = new Set(canvasQuestionImages(item).map(image => image.data_url));
        const missing = images.filter(image => !existing.has(image.data_url));
        return missing.length ? { ...item, media: [...(item.media || []), ...canvasImageMedia(missing)] } : item;
      }));
      if (question !== undefined) ports.updateNodes(items => items.map(item => item.id === nodeId ? { ...item, sourceTerm: question.trim(), title: question.trim().slice(0, 255) } : item));
      ports.notice(t("正在重新生成…"));
      return await runtime.run(nodeId, generation);
    }, includeSource ? selectedImage?.key : undefined);
  };

  const addStandaloneQuestion = async (question: string, images: ChatImage[] = []) => {
    await runtime.prepare("standalone", async ({ current }) => {
      const ports = getPorts();
      const draft = ports.question();
      if (!runtime.available() || !draft) return;
      const {position: standaloneQuestionPosition, context: questionContext} = draft;
      const validateEdit = ports.validateEdit;
      const allowed = validateEdit ? await validateEdit() : true;
      if (!current() || ports.question()?.position !== standaloneQuestionPosition) return;
      if (!allowed) { ports.contextError("无法确认画布编辑权限，问题已保留；请检查连接或重新打开画布。"); return; }
      if (!runtime.available()) return;
      ports.flushEditors();
      const latestNodes = ports.read().nodes;
      if (latestNodes.length >= CANVAS_NODE_LIMIT) {
        ports.error(t("单个画布最多可保存 {0} 个节点", CANVAS_NODE_LIMIT.toLocaleString(intlLocale())));
        return;
      }
      const cleanQuestion = (question.trim() || defaultImageQuestion(images)).slice(0, 4000);
      if(questionContext?.length && cleanQuestion.length>2000){ports.error("问题最多 2000 字");return;}
      if (!cleanQuestion) return;
      let selectedContext = questionContext;
      if (questionContext?.length) {
        try { selectedContext = refreshContext(questionContext, latestNodes); }
        catch (error) { ports.contextError(error instanceof Error ? error.message : "无法读取上文，请重新选择。"); return; }
      }
      const uniqueImages=new Map([...images,...(selectedContext||[]).flatMap(item=>item.images||[])].map(image=>[image.data_url,image]));
      images=[...uniqueImages.values()];
      const imageError = canvasRequestImageError({ images });
      if (imageError) { ports.contextError(imageError); return; }
      ports.contextError("");
      const now = new Date().toISOString();
      const node: CanvasNode = {
        id: crypto.randomUUID(), type: "qa", title: cleanQuestion.slice(0, 255), subtitle: questionContext?.length ? "上文对话 · 正在生成" : t("独立问答 · 正在生成"),
        content: "", comment: "", media: canvasImageMedia(images), sourceTerm: cleanQuestion, locked: true,
        x: standaloneQuestionPosition.x, y: standaloneQuestionPosition.y, width: 420, height: 420,
        createdAt: now, updatedAt: now
      };
      if (ports.allowQuestion?.(true) === false) return;
      ports.appendQuestion(node, selectedContext);
      ports.notice(t("独立问答卡已创建，正在生成回答；可以继续发起其他问题"));
      void runtime.run(node.id, { version: 1, kind: selectedContext?.length ? "conversation" : "standalone", status: "pending", request: {
        question: cleanQuestion, ...(images.length ? {images} : {}), web_search_mode: "auto",
        html_embed_enabled: ports.htmlEmbedEnabled(),
        ...(selectedContext?.length ? {turns:selectedContext.map(item=>({question:`上文资料：${item.title}`.slice(0,180),answer:canvasImageContextText(item.text)||"本轮所选图片见附件。",segment_start:true}))} : {})
      } });
    });
  };

  const explainSelection = async (nodeId: string, rawTerm: string, selectionY?: number, image?:CanvasImageSelection, field: "body" | "title" = "body", onCreated?: (id: string) => void, selectionX?: number) => {
    const ports = getPorts();
    const term = rawTerm.trim();
    if (!runtime.available() || !term) return;
    ports.flushEditors();
    await withNodeImages(`explain:${nodeId}:${term}`, nodeId, [], [], true, async images => {
      const nodes = ports.read().nodes, parent = nodes.find(item => item.id === nodeId);
      if (!parent) return false;
      if (image && selectedImageText(parent,image).trim()!==term) {ports.error(t("图片文字已变化，请重新划选"));return false;}
      const imageError = canvasRequestImageError({ images });
      if (imageError) { ports.error(imageError); return false; }
      const placeholderId = crypto.randomUUID();
      const placement = explanationPlacement(parent, selectionY, selectionX);
      const now = new Date().toISOString();
      const child:CanvasNode = {
        id: placeholderId, type: "explanation", title: term, subtitle: "", content: "", comment: "", media: canvasImageMedia(images),
        sourceTerm: term, parentNodeId: nodeId, locked: true, ...placement,
        createdAt: now, updatedAt: now
      };
      if (ports.allowQuestion?.(true) === false) return false;
      ports.appendChild(nodeId, image ? withPresentation(child,{imageSource:image}) : field === "title" ? withPresentation(child,{sourceField:"title"}) : child, term, false);
      onCreated?.(placeholderId);
      ports.notice(t("已创建“{0}”解释卡，正在生成内容；可以继续划词并发生成", term.slice(0, 28)));
      return await runtime.run(placeholderId, { version: 1, kind: "explain", status: "pending", request: {
        ...(images.length ? { images } : {}),
        source_card_id: parent.cardId || parent.collectionCardId || ports.collectionIds().get(parent.id) || undefined,
        selected_text: term, source_type: "canvas", source_context_snippet: image ? "" : canvasGenerationContext(field === "title" ? `${parent.title}\n\n${parent.content}` : parent.content, term),
        source_context_method: "canvas_node", use_personal_context: false, web_search_mode: "auto", html_embed_enabled: ports.htmlEmbedEnabled()
      } });
    }, image?.key);
  };

  const askNode: GenerationActions["ask"] = async (nodeId, question, images = [], context) => {
    const ports = getPorts();
    const selectedText = context && "selectedText" in context ? context.selectedText.trim() : undefined;
    const conversation = context && "turns" in context ? context : undefined;
    const cleanQuestion = question.trim() || (selectedText ? t("请解释这段文字。") : defaultImageQuestion(images));
    if (!runtime.available() || !cleanQuestion || runtime.getSnapshot().busyNodeId || ports.collecting() || runtime.preparing(`ask:${nodeId}`)) return false;
    if (selectedText && selectedText.length > 4000) { ports.error(t("划选内容超过 4000 字，请缩小选区后再提问。")); return false; }
    if (cleanQuestion.length > 2000) { ports.error(t("问题最多可输入 {0} 个字符", 2000)); return false; }
    if (conversation && (conversation.turns.length>100 || conversation.turns.reduce((n,turn)=>n+turn.question.length+turn.answer.length,0)>200000 || conversation.turns.some(turn=>turn.question.length>4000 || turn.answer.length>100000))) {
      ports.error(t("所选对话太长，请减少选取内容"));return false;
    }
    ports.flushEditors();
    const followUp = selectedText ? { selectedText, sourceContextSnippet: "", conversationHistory: [] }
      : canvasFollowUpContext(nodeId, ports.read().nodes, new Set(runtime.getSnapshot().pendingIds), ports.multiTurnEnabled?.() === true);
    const sourcesAvailable = () => !conversation || conversation.turns.every(turn => ports.read().nodes.some(node => node.id === turn.id && isCanvasContentNode(node)));
    if (!sourcesAvailable()) { ports.error(t("上文来源已不存在，请返回调整后再试。")); return false; }
    const release = runtime.claimQuestion(nodeId);
    if (!release) return false;
    try { return await withNodeImages(`ask:${nodeId}`, nodeId, images, [], !conversation && !selectedText, async preparedImages => {
      images = preparedImages;
      const { nodes, edges } = ports.read();
      if (!sourcesAvailable()) { ports.error(t("上文来源已不存在，请返回调整后再试。")); return false; }
      const parent = nodes.find(item => item.id === nodeId);
      if (!parent) return false;
      if (nodes.length >= CANVAS_NODE_LIMIT || edges.length >= CANVAS_EDGE_LIMIT) {
        ports.error(t("画布节点或关系已达到上限，请清理后再提问")); return false;
      }
      const placeholderId = crypto.randomUUID(), childCount = edges.filter(edge => edge.source === nodeId).length;
      const now = new Date().toISOString();
      const generation: CanvasGeneration = { version: 1, kind: conversation ? "conversation" : "follow-up", status: "pending", request: conversation ? {
        question: cleanQuestion, ...(images.length ? {images} : {}), turns: conversationForRequest(conversation), web_search_mode: "auto", html_embed_enabled: ports.htmlEmbedEnabled()
      } : {
        selected_text: followUp.selectedText || (images.length ? t("图片卡片") : t("卡片正文")), user_question: cleanQuestion, ...(images.length ? {images} : {}), conversation_history: followUp.conversationHistory,
        source_card_id: parent.cardId || parent.collectionCardId || ports.collectionIds().get(parent.id) || undefined,
        source_type: "canvas", source_context_snippet: followUp.sourceContextSnippet, source_context_method: "canvas_node",
        use_personal_context: true, web_search_mode: "auto", html_embed_enabled: ports.htmlEmbedEnabled()
      } };
      const imageError = canvasRequestImageError(generation.request);
      if (imageError) { ports.error(imageError); return false; }
      if (ports.allowQuestion?.(true) === false) return false;
      ports.appendChild(nodeId, {
        id: placeholderId, type: "qa", title: cleanQuestion, subtitle: t("追问回答 · 正在生成"),
        content: "", comment: "", media: canvasImageMedia(images), sourceTerm: cleanQuestion, parentNodeId: nodeId, locked: true,
        x: parent.x + (parent.width ?? 320) + 110, y: parent.y + childCount * 190, width: 320,
        createdAt: now, updatedAt: now
      }, t("追问"));
      if (conversation) ports.closeConversation();
      release();
      ports.notice(t("问答卡已创建，正在根据卡片内容生成回答…"));
      return await runtime.run(placeholderId, generation);
    }); }
    finally { release(); }
  };

  return { retry: retryNodeGeneration, standalone: addStandaloneQuestion, explain: explainSelection, ask: askNode };
}
