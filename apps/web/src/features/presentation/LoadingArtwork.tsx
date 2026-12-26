import { linked, pointText, rounded, switchPose, visitPose } from "./loadingGeometry";
import { loadingMedia } from "./loadingPlayer";

export type LoadingKind = "entry" | "switch";
type RingPose = { at: readonly [number, number]; radius: number; width: number };

function Ring({ pose, stroke, dot }: { pose: RingPose; stroke: string; dot?: number }) {
  return <g data-ring="" transform={`translate(${pointText(pose.at)})`}>
    <circle r={rounded(pose.radius)} stroke={stroke} strokeWidth={rounded(pose.width)} />
    {dot !== undefined && <circle r={dot} fill={stroke} />}
  </g>;
}

const brandC = "M531 361 507 372Q490 378 480 361C456 318 409 290 356 290C275 290 211 355 211 436S275 582 356 582C410 582 457 551 481 508Q488 494 503 501L531 514Q547 521 539 539C502 606 434 648 356 648C241 648 148 553 148 436S241 223 356 223C437 223 506 266 541 333Q549 351 531 361Z";

function FirstVisit({ id, phase }: { id: string; phase: number }) {
  const brand = `url(#${id}-brand)`, rays = "#" + id + "-rays";
  const pose = visitPose(phase);
  return <>
    <defs>
      <linearGradient id={id + "-brand"} x1="160" y1="565" x2="528" y2="220" gradientUnits="userSpaceOnUse">
        <stop stopColor="#005bff" /><stop offset=".5" stopColor="#00a4f3" /><stop offset="1" stopColor="#00eddb" />
      </linearGradient>
      <linearGradient id={id + "-left"} x1="68" y1="130" x2="182" y2="244" gradientUnits="userSpaceOnUse">
        <stop stopColor="#007efc" /><stop offset="1" stopColor="#02a1f5" />
      </linearGradient>
      <linearGradient id={id + "-inner"} x1="355" y1="439" x2="405" y2="367" gradientUnits="userSpaceOnUse">
        <stop stopColor="#01a0f2" /><stop offset="1" stopColor="#02e2e2" />
      </linearGradient>
      <g id={id + "-rays"}>
        <path d="M68 130L182 244" stroke={`url(#${id}-left)`} strokeWidth="50" />
        <path d="M357 25V177" stroke="#00d2e6" strokeWidth="50" />
        <path d="M647 130L533 245" stroke="#00ecdc" strokeWidth="50" />
        <path d="M280 368L355 439L357 335" stroke={`url(#${id}-inner)`} strokeWidth="42" />
        <circle cx="429" cy="373" r="22" fill="#03eade" />
      </g>
      <mask id={id + "-sweep"} maskUnits="userSpaceOnUse" x="140" y="215" width="420" height="445">
        <path data-part="sweep" d="M533.8 445.3A178 178 0 1 1 533.8 426.7" pathLength="1" stroke="white"
          strokeWidth="94" strokeLinecap="butt" strokeDasharray="1 1" strokeDashoffset={pose.sweep} />
      </mask>
    </defs>
    <g className="cg-loading-motion">
      <path data-part="cross" d={pose.cross} opacity={pose.crossOpacity} stroke="var(--cg-thread-soft)" strokeWidth="4.25" />
      <path data-part="cuts" d={pose.cuts} stroke="var(--cg-thread-soft)" strokeWidth="6" strokeLinecap="butt" />
      <g data-part="network" opacity={1 - pose.skin}>
        <path data-part="branches" d={pose.branches} stroke="var(--cg-thread)" strokeWidth={pose.width} />
        {pose.nodes.map((node, i) => <Ring key={i} pose={node} stroke={i === 7 || i === 9 ? "var(--cg-node-accent)" : "var(--cg-thread)"} />)}
      </g>
      <use data-part="skin" href={rays} opacity={pose.skin} />
      <path d={brandC} fill={brand} mask={`url(#${id}-sweep)`} />
    </g>
    <g className="cg-loading-still"><use href={rays} /><path d={brandC} fill={brand} /></g>
  </>;
}

function PageSwitch({ id, phase }: { id: string; phase: number }) {
  const accent = `url(#${id}-node)`;
  const pose = switchPose(phase);
  return <>
    <defs>
      <linearGradient id={id + "-node"} x1="0%" y1="85%" x2="100%" y2="15%">
        <stop stopColor="var(--cg-node-blue)" /><stop offset="1" stopColor="var(--cg-node-accent)" />
      </linearGradient>
    </defs>
    <g className="cg-loading-motion">
      <path data-part="cross" d={pose.cross} opacity={pose.crossOpacity} stroke="var(--cg-thread-soft)" strokeWidth="1.5" />
      <path data-part="pairs" d={pose.pairs} stroke="var(--cg-thread-soft)" strokeWidth="2.3" />
      <path data-part="threads" d={pose.threads} stroke="var(--cg-thread)" strokeWidth={pose.width} />
      {pose.nodes.map((node, i) => <Ring key={i} pose={node}
        stroke={i === 6 ? accent : i < 4 ? "var(--cg-thread-soft)" : "var(--cg-thread)"}
        dot={i === 6 ? pose.dot : undefined} />)}
    </g>
    <g className="cg-loading-still" stroke="var(--cg-thread)" strokeWidth="3.8">
      <path d="M-15.6 -24L-32.4 24M-26.6 32H26.6" />
      {linked.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="8.6" stroke={i === 1 ? accent : undefined} />)}
    </g>
  </>;
}

// Frame master for the offline transparent media export.
export function LoadingArtTemplate({ kind, phase }: { kind: LoadingKind; phase: number }) {
  const entry = kind === "entry";
  return <svg className="cg-loading-art" aria-hidden="true" focusable="false" fill="none"
    width={entry ? 320 : 208} height={entry ? 200 : 130}
    viewBox={entry ? "-443 -176 1600 1000" : "-160 -100 320 200"} strokeLinecap="round" strokeLinejoin="round">
    {entry ? <FirstVisit id="cg-art-seed" phase={phase} /> : <PageSwitch id="cg-art-seed" phase={phase} />}
  </svg>;
}

export function LoadingArtwork({ kind }: { kind: LoadingKind }) {
  const media = loadingMedia[kind];
  return <picture className="cg-loading-art" aria-hidden="true">
    <source media="(prefers-reduced-motion: reduce)" srcSet={media.still} />
    <img src={media.motion} alt="" decoding="async" width={kind === "entry" ? 320 : 208} height={kind === "entry" ? 200 : 130} />
  </picture>;
}
