import {createRoot} from "react-dom/client";
import {session} from "./api";
import "./styles.css";
import "./shellLayout.css";
import "./skin.css";
import {Workbench} from "./local/Workbench";
import "./local/local.css";

const link=new URL(location.href);
if(link.hash.startsWith("#unlock=")){
  session.token=link.hash.slice(8);
  history.replaceState(null,"",link.pathname);
}
createRoot(document.getElementById("root")!).render(<Workbench/>);
