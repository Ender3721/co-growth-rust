import { t } from "./i18n";

export const agentScopeOptions = [
  ["context:read", "检索相关摘录", "按问题返回相关知识与背景，不是完整正文。"],
  ["cards:read", "读取完整卡片与卡片包", "读取卡片正文、卡片包成员、文档与搜索结果。"],
  ["cards:write", "创建和更新卡片", "允许程序新增卡片，或修改已有卡片内容。"],
  ["library:manage", "管理卡片包与文档", "整理卡片包成员、上传文档及管理学习状态。"],
  ["projects:read", "读取项目画布", "读取可访问画布的内容、节点和连线。"],
  ["projects:write", "创建和编辑画布", "创建画布、修改布局和内容，或关联卡片。"],
  ["ai:use", "调用平台 AI", "使用账号的 AI 额度进行解释、追问等操作。"]
] as const;

export function AgentScopePicker({ value, onChange, disabled = false }: {
  value: string[]; onChange: (scopes: string[]) => void; disabled?: boolean;
}) {
  return <fieldset className="mg-card" disabled={disabled}>
    <legend>{t("允许此密钥做什么")}</legend>
    {agentScopeOptions.map(([scope, label, hint]) => <label className="mg-check" key={scope}>
      <input type="checkbox" checked={value.includes(scope)} onChange={event => onChange(event.target.checked ? [...value, scope] : value.filter(item => item !== scope))} />
      <span><strong>{t(label)}</strong><br/><small>{t(hint)}</small></span>
    </label>)}
  </fieldset>;
}
