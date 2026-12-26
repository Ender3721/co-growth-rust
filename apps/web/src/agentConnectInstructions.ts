import {agentLabel} from "./canvasAgentIdentity";
import { t } from "./i18n";
export type CanvasCredential = {connection_id:string;display_no?:number;name?:string;token?:string;pairing_code?:string;trusted_device?:boolean;pairing_version?:string;pairing_expires_in_seconds?:number;expiresAt?:number};
export function agentConnectInstructions(base: string, canvasId: string, title: string, credential?: Partial<CanvasCredential>) {
  const lines = [
    t("连接当前画布，直接使用平台接收脚本，不要重新编写监听程序。"),
    `${t("画布")}: ${title} (${canvasId})`,
    `${t("API 地址")}: ${base}`,
    `${t("下载平台接收脚本")}: ${base}/agent/client.py`,
    `${t("快速接入协议")}: ${base}/agent/quickstart.md`
  ];
  if (credential?.connection_id) {
    if(credential.name)lines.push(t("你的画布身份是 {0}。握手时请向用户报出这个名称和短号。",agentLabel({...credential,name:credential.name})));
    lines.push(`${t("你的 Agent ID（配对连接 ID）")}: ${credential.connection_id}`,
      t("接收定向卡片时核对 recipient_agent_id。向其他 Agent 指派卡片时从画布成员列表选择完整 ID。"));
  }
  if (credential?.pairing_code || credential?.token) {
    if (credential.pairing_code) lines.push(t("配对码在 10 分钟内有效。请保留开头的 0，激活后即失效。"));
    const input = credential.pairing_code
      ? {connection_id: credential.connection_id, pairing_code: credential.pairing_code}
      : {token: credential.token};
    lines.push(t("在目标设备的工作目录执行以下命令，完成配对并开始监听。"),
      `python client.py canvas-connect --api-base ${base} --canvas-id ${canvasId} --credentials-stdin --listen`,
      t("通过标准输入传入下面一行 JSON，然后结束输入。"),
      JSON.stringify(input));
  } else if (credential?.connection_id) {
    lines.push(t("请在原设备的配对工作目录执行。换目录时，将 CO_GROWTH_CONFIG_HOME 设为连接回执中的 config_home。"),
      `python client.py --api-base ${base} --connection-id ${credential.connection_id} guide-listen --canvas-id ${canvasId}`,
      t("若提示 No saved credential here，请告知用户缺少该 Agent 的本机凭据。连接所有者可在原 Agent 详情中选择「为此 Agent 重新生成配对码」并复制完整指令。没有补发选项时，需用原密钥配对。"));
  } else {
    lines.push(t("请在画布中选择要连接的 Agent，复制该 Agent 的协作指令。"));
    return lines.join("\n");
  }
  lines.push(t("收到 ready 后，向用户报出握手返回的名称和短号。保持同一进程和工具会话，主动读取任务并回传结果。"),
    t("收到 canvas_changed 时，按变更的卡片或连线 ID 读取最新内容，继续用户已交办的操作。"),
    t("收到 handoff_suggested 时提醒用户换会话。收到 handoff_paused 时停止监听，新会话在同一设备按快速接入协议接续。"),
    t("只读可接收和回复文字。仅 write 可创建卡片、修改布局或写入协作轨迹。布局修改直接使用 canvas/layout 与 canvas/edit。"));
  return lines.join("\n");
}
