import { useId, type SVGProps } from "react";

type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };
type Point = readonly [number, number];
type CanvasVariant = "discovery" | "summary" | "engineering";
type LinkedGraphVariant = "build" | "conversation" | "document";
type CardVariant = "knowledge" | "personal" | "engineering";

// Simplified top-down cuts from personalGemArt: slender diamond, balanced
// octagon and broad soft hexagon. A few inner edges suggest the raised table.
const friendGems = [
  { outline: "M8.8 2.2L16.5 7.8Q17 8.1 16.8 8.6L13.8 17.6Q13.6 18.1 13.2 17.8L5.5 12.2Q5 11.9 5.2 11.5L8.2 2.4Q8.4 1.9 8.8 2.2Z", cuts: "M7.5 10.9L9.7 5.1L14.6 8.9" },
  { outline: "M27.3 9.9L29.1 13.4Q29.3 13.9 29.2 14.5L28.1 18.5Q27.9 19.1 27.5 19.4L24.1 21.6Q23.7 21.9 23.1 21.7L19.5 20.8Q19 20.6 18.7 20.1L16.9 16.6Q16.7 16.1 16.8 15.5L17.9 11.5Q18.1 10.9 18.6 10.6L21.9 8.4Q22.3 8.1 22.9 8.3L26.5 9.2Q27 9.4 27.3 9.9Z", cuts: "M19.4 15.2L20.6 12.2L23.2 10.9L25.9 11.9" },
  { outline: "M11.1 16.1L16.2 17Q17.6 17.2 18 18.5L19.5 23.1Q19.9 24.4 18.9 25.4L15.3 29.1Q14.3 30.1 12.9 29.9L7.8 29Q6.4 28.8 6 27.5L4.5 22.9Q4.1 21.6 5.1 20.6L8.7 16.9Q9.7 15.9 11.1 16.1Z", cuts: "M7.4 21.9L10.9 18.7L15.5 19.7" },
];

export function FriendIcon(props: IconProps) {
  const id = "friend-gems-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return <IconFrame data-concept="friend" strokeWidth={2.15} {...props}>
    <defs>{friendGems.slice(0, 2).map((_, index) => <mask key={index} id={`${id}-${index}`} maskUnits="userSpaceOnUse" x={0} y={0} width={32} height={32}>
      <rect width={32} height={32} fill="white" stroke="none"/>
      {friendGems.slice(index + 1).map((gem, next) => <path key={next} d={gem.outline} fill="black" stroke="black" strokeWidth={3.3}/>)}
    </mask>)}</defs>
    {friendGems.map((gem, index) => <g key={index} mask={index < 2 ? `url(#${id}-${index})` : undefined}>
      <path d={gem.outline}/><path d={gem.cuts} strokeWidth={1.5}/>
    </g>)}
  </IconFrame>;
}

/** All navigation marks use a 32-unit grid, two-unit strokes and the same rounded terminals. */
function IconFrame({ size = 24, className = "", children, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth={2}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={"concept-icon " + className} {...props}>{children}</svg>;
}

export function WebpagePortalIcon(props: IconProps) {
  return <IconFrame size={14} viewBox="0 0 24 24" strokeWidth={1.5} {...props}>
    <path d="M6 8V3h15v18H6v-5M1 12h9M12 9l1-2M15 11l2-1M15 13l2 1M12 15l2 2"/>
  </IconFrame>;
}
function NodeLink({ from, to, radius }: { from: Point; to: Point; radius: number }) {
  const dx = to[0] - from[0], dy = to[1] - from[1], distance = Math.hypot(dx, dy);
  return <line x1={from[0] + dx * radius / distance} y1={from[1] + dy * radius / distance}
    x2={to[0] - dx * radius / distance} y2={to[1] - dy * radius / distance}/>;
}
function Nodes({ points, radius }: { points: Point[]; radius: number }) {
  return <>{points.map(([cx, cy]) => <circle key={cx + ":" + cy} cx={cx} cy={cy} r={radius}/>)}</>;
}
/** A folded sheet uses the same geometry for file-related variants across all three families. */
function FileMark({ x, y, width = 10, height = 14 }: { x: number; y: number; width?: number; height?: number }) {
  const fold = 3;
  return <><path d={`M${x + 1} ${y}H${x + width - fold}L${x + width} ${y + fold}V${y + height - 1}Q${x + width} ${y + height} ${x + width - 1} ${y + height}H${x + 1}Q${x} ${y + height} ${x} ${y + height - 1}V${y + 1}Q${x} ${y} ${x + 1} ${y}Z`}/>
    <path d={`M${x + width - fold} ${y}V${y + fold}H${x + width}M${x + 3} ${y + 7}H${x + width - 3}M${x + 3} ${y + 10}H${x + width - 3}`}/></>;
}

/** One canonical card, with books, a person or a file identifying its type. */
export function CardIcon({ variant, ...props }: IconProps & { variant?: CardVariant }) {
  return <IconFrame data-concept="card" data-variant={variant} {...props}>
    {variant === "knowledge" ? <><path d="M3 23H12.5M19.5 23H29"/><circle cx={16} cy={23} r={3.5}/>
      <rect x={7} y={3} width={4} height={10} rx={1}/><rect x={14} y={3} width={4} height={10} rx={1}/><path d="M22 3L25 2L28 12L25 13Z"/></>
    : variant === "personal" ? <><path d="M3 11H12.5M19.5 11H29"/><circle cx={16} cy={11} r={3.5}/><path d="M9 27V25A7 7 0 0 1 23 25V27"/></>
    : variant === "engineering" ? <><path d="M3 16H11M21 16H29"/><FileMark x={11} y={7} height={18}/></>
    : <><path d="M3 16H12M20 16H29"/><circle cx={16} cy={16} r={4}/></>}
  </IconFrame>;
}
/** Connected branches, differentiated by an independent hammer, conversation bubble or document mark. */
export function LinkedGraphIcon({ variant, ...props }: IconProps & { variant?: LinkedGraphVariant }) {
  const points: Point[] = [[12, 5], [5, 25], [27, 25]], radius = 2.8;
  return <IconFrame data-concept="linked-graph" data-variant={variant} {...props}>
    <NodeLink from={points[0]} to={points[1]} radius={radius}/>
    <NodeLink from={points[1]} to={points[2]} radius={radius}/>
    {variant === "build" && <><path d="M24 2L28 6L21 13L17 9Z"/><path d="M24 9L29 14L27 16L22 11"/></>}
    {variant === "conversation" && <><path d="M21 3H28Q30 3 30 5V10Q30 12 28 12H25L21 15V12H21Q19 12 19 10V5Q19 3 21 3Z"/></>}
    {variant === "document" && <><FileMark x={20} y={3}/></>}
    <Nodes points={points} radius={radius}/>
  </IconFrame>;
}
/** Multiple independent groups identify canvases; the upper-right mark identifies their purpose. */
export function CanvasIcon({ variant, ...props }: IconProps & { variant?: CanvasVariant }) {
  const points: Point[] = variant ? [[8, 5], [4, 16], [13, 16], [13, 27], [27, 27]]
    : [[9, 5], [4, 16], [16, 16], [22, 5], [28, 16], [12, 27], [26, 27]];
  const links = variant ? [[0, 1], [1, 2], [3, 4]] : [[0, 1], [1, 2], [3, 4], [5, 6]];
  return <IconFrame data-concept="canvas" data-variant={variant} {...props}>
    {links.map(([a, b]) => <NodeLink key={a + ":" + b} from={points[a]} to={points[b]} radius={2.4}/>)}
    {variant === "discovery" && <><path d="M20 6A4 4 0 0 1 28 6C28 8 26.5 8.5 25 9.5C24 10.2 24 11 24 12"/><circle cx={24} cy={17} r={1} fill="currentColor" stroke="none"/></>}
    {variant === "summary" && <path d="M20 5H29M20 10H26M20 15H29"/>}
    {variant === "engineering" && <FileMark x={20} y={3}/>}
    <Nodes points={points} radius={2.4}/>
  </IconFrame>;
}
