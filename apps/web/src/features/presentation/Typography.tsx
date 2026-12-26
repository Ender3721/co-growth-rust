import { forwardRef, type ComponentPropsWithoutRef, type CSSProperties, type ReactNode } from "react";
import typeScale from "./typeScale.json";
import "./typography.css";

export { typeScale };
export type TextRole = keyof typeof typeScale;
export type TypeSizes = Record<TextRole, number>;
export type Typography = {
  font: "system" | "sans" | "serif";
  size: "normal" | "large";
  sizes?: TypeSizes;
};
export const textRoles = Object.keys(typeScale) as TextRole[];
const families = {
  system: 'var(--skin-font, Inter, "Microsoft YaHei", system-ui, sans-serif)',
  sans: '"Microsoft YaHei", "PingFang SC", Arial, sans-serif',
  serif: '"Source Han Serif SC", "Songti SC", SimSun, serif'
};

export function resolveSizes({ size, sizes }: Typography): TypeSizes {
  const result = {} as TypeSizes;
  for (const role of textRoles) {
    const entry = typeScale[role];
    const value = sizes?.[role];
    result[role] = value !== undefined && entry.sizes.includes(value) ? value : entry[size];
  }
  return result;
}

// Keep type responsive to the browser's default font size. Never scale artwork or canvas coordinates.
export function typographyStyle(value: Typography): CSSProperties {
  const sizes = resolveSizes(value);
  const vars: Record<string,string> = { "--ui-font": families[value.font] };
  for (const role of textRoles) vars["--ui-" + role] = sizes[role] / 16 + "rem";
  return vars as CSSProperties;
}

// A text role is independent of HTML heading depth. Preserve native controls,
// refs, accessibility attributes and keyboard semantics without adding wrappers.
type HeadingProps = ComponentPropsWithoutRef<"h2"> & { as?: "h1" | "h2" | "h3" | "h4" };
type CopyProps = ComponentPropsWithoutRef<"span"> & { as?: "p" | "small" | "span" | "strong" | "div" };
function Title({ as: Tag = "h1", ...props }: HeadingProps) {
  return <Tag {...props} data-ui-text="title"/>;
}
function Heading({ as: Tag = "h2", ...props }: HeadingProps) {
  return <Tag {...props} data-ui-text="heading"/>;
}
function Body({ as: Tag = "p", ...props }: CopyProps) {
  return <Tag {...props} data-ui-text="body"/>;
}
function Note({ as: Tag = "small", ...props }: CopyProps) {
  return <Tag {...props} data-ui-text="caption"/>;
}
const Button = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button">>(
  (props, ref) => <button {...props} data-ui-text="control" ref={ref}/>
);
Button.displayName = "UI.Button";

function Panel(props: ComponentPropsWithoutRef<"section">) {
  return <section {...props} data-ui-panel=""/>;
}

function Properties({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return <dl className="ui-properties">{rows.map(([label, value]) =>
    <div key={label}><dt data-ui-text="body">{label}</dt><dd data-ui-text="body">{value}</dd></div>
  )}</dl>;
}

export const UI = { Panel, Properties, Title, Heading, Body, Note, Button };
