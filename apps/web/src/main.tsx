import {createRoot} from "react-dom/client";
import {session} from "./api";
import "./styles.css";
import "./shellLayout.css";
import "./skin.css";
import {FileHost} from "./local/cgraph";
import {LocalApp} from "./local/LocalApp";
import "./local/local.css";
import "./local/phone.css";

const link=new URL(location.href);
if(link.hash.startsWith("#unlock=")){
  sessionStorage.removeItem("cg.local.guest");
  session.token=link.hash.slice(8);
  history.replaceState(null,"",link.pathname);
}
createRoot(document.getElementById("root")!).render(<FileHost><LocalApp/></FileHost>);
