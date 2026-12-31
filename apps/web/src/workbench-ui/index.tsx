import { createContext, Fragment, useContext, useLayoutEffect, type CSSProperties, type ReactNode } from "react";
import { typographyStyle, type Typography } from "../features/presentation";
import { defaultLayout, type Layout, type Section } from "./layout";
import { usePreferredLayout } from "./textSettings";
import "./layout.css";
export { TextSizeSetting } from "./textSettings";
export {moduleAvailability,OfflineLabel,type Availability} from "./availability";

const Arrangement = createContext(defaultLayout);

// The application and builder use separate documents. Attach one scale to each
// document so native dialogs and portals inherit the same settings as the page.
export function useWorkbenchTypography(value: Typography = defaultLayout) {
  const { font, size, sizes } = value;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const props = Object.entries(typographyStyle({ font, size, sizes }));
    const previous = props.map(([key]) => [key, root.style.getPropertyValue(key)]);
    root.dataset.workbenchType = size;
    for (const [key, value] of props) root.style.setProperty(key, value);
    return () => {
      delete root.dataset.workbenchType;
      for (const [key, value] of previous) root.style.setProperty(key, value);
    };
  }, [font, size, sizes]);
}

export type WorkbenchProps = {
  account?: string;
  children: ReactNode;
  collapsed: boolean;
  wide: boolean;
  width: number;
  layout?: Layout;
};

// Composition owns navigation actions. Presentation owns only their placement.
export function WorkbenchFrame({ children, collapsed, wide, width, layout: override }: WorkbenchProps) {
  const preferred = usePreferredLayout();
  const layout = override ?? preferred;
  useWorkbenchTypography(layout);
  return <Arrangement.Provider value={layout}>
    <div className={`app-shell${collapsed ? " sidebar-collapsed" : ""}${wide ? " sidebar-wide" : ""}`}
      style={{ "--sidebar-width": `${width}px` } as CSSProperties}
      data-font={layout.font} data-text-size={layout.size}>{children}</div>
  </Arrangement.Provider>;
}

export function WorkbenchNavigation({ label, items }: { label: string; items: Record<Section, ReactNode> }) {
  const { order } = useContext(Arrangement);
  return <nav aria-label={label}>{order.map(id => <Fragment key={id}>{items[id]}</Fragment>)}</nav>;
}
