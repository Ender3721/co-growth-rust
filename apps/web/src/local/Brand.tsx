import logo from "../assets/co-growth-logo.png";

export function Brand({size=36}:{size?:number}) {
  return <img className="cg-local-brand" width={size} height={size} src={logo} alt="Co-Growth" draggable={false}/>;
}
