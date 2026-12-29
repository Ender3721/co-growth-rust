// A keyboard can already be open when rotating, so in very short landscape
// views there may be no previous full height to compare against.
export function shortFileInput(){
  const height=window.visualViewport?.height??innerHeight;
  if(height>220||height>=innerWidth||!matchMedia("(pointer:coarse)").matches)return null;
  const input=document.activeElement;
  return input?.matches("input,textarea,[contenteditable=true]")&&input.closest(".react-flow__node")
    ?input.closest<HTMLElement>(".cg-file-editor[data-touch-file]"):null;
}

// WebView may resize its layout viewport (Android) or only its visual
// viewport (iOS). Temporarily move the rendered flow, never the saved
// viewport, node coordinates or zoom. The editor scrolls its own content.
export function keepEditorVisible(){
  const visual=window.visualViewport;
  let fullHeight=visual?.height??innerHeight, width=innerWidth;
  let compact:HTMLElement|null=null,shifted:HTMLElement|null=null, offset=0, x=0, frame=0;
  const reset=()=>{
    compact?.removeAttribute("data-short-input");
    compact=null;
    shifted?.style.removeProperty("--lc-keyboard-offset");
    shifted=null;
    offset=x=0;
  };
  function update(){
    frame=0;
    const height=visual?.height??innerHeight;
    if(Math.abs(width-innerWidth)>64){
      fullHeight=height;
      width=innerWidth;
    }
    fullHeight=Math.max(fullHeight,height);
    const active=document.activeElement;
    const file=shortFileInput();
    if(!active?.matches("input,textarea,[contenteditable=true]")||
       !active.closest(".lc-shell .react-flow__node")||(!file&&fullHeight-height<80)||
       (!matchMedia("(pointer:coarse)").matches&&innerWidth>820)){
      reset();return;
    }
    const layer=active.closest<HTMLElement>(".react-flow__viewport");
    if(layer!==shifted||file!==compact){
      reset();
      shifted=layer;
      compact=file;
      compact?.setAttribute("data-short-input","");
      // WebKit can report the pre-rotation caret until the next layout.
      if(compact)schedule();
    }
    const bounds=layer?.closest(".react-flow")?.getBoundingClientRect();
    if(!layer||!bounds){reset();return;}
    const top=Math.max(bounds.top,visual?.offsetTop??0)+(file?6:12);
    const bottom=Math.min(bounds.bottom,height+(visual?.offsetTop??0))-(file?8:16);
    if(bottom<=top)return;
    let rect=active.getBoundingClientRect();
    const nextX=file?Math.round(bounds.left+(bounds.width-rect.width)/2-rect.left+x):0;
    const selection=window.getSelection();
    if(rect.height>bottom-top&&selection?.focusNode&&active.contains(selection.focusNode)){
      const {focusNode,focusOffset}=selection;
      const range=document.createRange();
      range.setStart(focusNode,focusOffset);
      let caret=range.getBoundingClientRect();
      // After Enter or IME commit WebKit can leave the caret between DOM
      // nodes. A collapsed range there has zero size. Read the adjoining
      // line (including an empty paragraph's <br>) without moving selection.
      if(!caret.height&&focusNode instanceof Element){
        const adjacent=focusNode.childNodes[Math.max(0,focusOffset-1)];
        if(adjacent)range.selectNode(adjacent);
        const lines=range.getClientRects();
        caret=lines[focusOffset?lines.length-1:0]??focusNode.getBoundingClientRect();
      }
      if(caret.height>0)rect=caret;
    }
    const from=rect.top-offset,to=rect.bottom-offset;
    const next=to>bottom?Math.max(top-from,bottom-to):Math.max(top-from,0);
    if(Math.abs(next-offset)<0.5&&nextX===x)return;
    offset=Math.round(next);
    x=nextX;
    layer.style.setProperty("--lc-keyboard-offset",x+"px "+offset+"px");
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(update);}
  window.addEventListener("resize",schedule);
  visual?.addEventListener("resize",schedule);
  visual?.addEventListener("scroll",schedule);
  for(const event of ["focusin","focusout","selectionchange","input"])document.addEventListener(event,schedule);
  return ()=>{
    window.removeEventListener("resize",schedule);
    visual?.removeEventListener("resize",schedule);
    visual?.removeEventListener("scroll",schedule);
    for(const event of ["focusin","focusout","selectionchange","input"])document.removeEventListener(event,schedule);
    cancelAnimationFrame(frame);
    reset();
  };
}
