import { t } from "./i18n";
export function usageErrorMessage(message: string): string {
  if (message === "ai_connection_base_url_invalid") return t("请输入服务商的公网 HTTPS 接口地址。");
  if (message === "ai_connection_auth_rejected") return t("服务商拒绝了密钥，请检查 API Key 和模型权限。");
  if (message === "ai_connection_rate_limited") return t("服务商暂时限流，请稍后重试。");
  if (message === "ai_connection_credit_required") return t("服务商账户余额不足，请检查余额后重试。");
  if (message === "ai_connection_model_rejected") return t("服务商未接受测试请求，请检查接口地址和模型 ID。");
  if (message === "ai_connection_timeout") return t("验证模型超时，请重试或分批添加模型。");
  if (message === "ai_connection_empty_reply") return t("模型未返回测试正文，请检查模型 ID 和服务状态。");
  if (message === "ai_connection_unreachable") return t("无法连接模型服务，请检查接口地址或稍后重试。");
  if (message === "ai_connection_model_unavailable") return t("所选模型连接已不可用，请在设置中重新选择模型。");
  if (message === "ai_connection_vault_unavailable") return t("无法读取服务器密钥保险库，请联系管理员。");
  if (message === "ai_connection_response_too_large") return t("模型返回的数据过大。");
  if (message === "billing_disabled" || message === "referral_program_paused") return t("此入口暂未开放。");
  if (message === "ai_concurrency_limit_exceeded") return t("同时处理的 AI 请求已达 10 个，请稍后再试。");
  if (message === "storage_quota_exceeded") return t("存储空间不足，请清理不需要的附件。");
  if (message === "daily_ai_budget_exceeded") return t("今日平台体验额度不足，请明天再试或使用自带 API。");
  if (message === "canvas_limit_exceeded") return t("画布数量已达上限，请删除不需要的画布。");
  if (message === "free_model_requires_deepseek") return t("免费账号请使用平台 DeepSeek 模型。");
  if (message === "monthly_canvases_limit_exceeded") return t("画布数量已达上限，请删除不需要的画布。");
  if (message === "monthly_linked_graphs_limit_exceeded") return t("本月联图新增数量已达上限，请下月再试。");
  if (message === "monthly_cards_limit_exceeded") return t("本月卡片新增数量已达上限，请下月再试。");
  if (message === "afdian_existing_subscription_review_required") return t("当前已有付费或高级权益，请联系支持确认续费或升级方式。");
  if (message === "afdian_rate_limited") return t("订单请求较频繁，请稍后再试。");
  return message;
}
