export const onlineModules={
  friends:"friends.chat", "knowledge-qa":"knowledge.qa",traces:"trace.square",recycle:"recycle.cloud"
} as const;
export type OnlinePanel=keyof typeof onlineModules;
export const names:Record<OnlinePanel,string>={friends:"好友","knowledge-qa":"知我问答",traces:"痕迹广场",recycle:"回收空间"};
export function onlinePanel(panel?:string):panel is OnlinePanel{
  return !!panel&&Object.prototype.hasOwnProperty.call(onlineModules,panel);
}
export function panelFor(id:string){
  return (Object.keys(onlineModules) as OnlinePanel[]).find(p=>onlineModules[p]===id);
}
