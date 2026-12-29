// WebView may resize its layout viewport (Android) or only its visual
// viewport (iOS). Temporarily move the rendered flow, never the saved
// viewport, node coordinates or zoom. The editor scrolls its own content.
export function keepEditorVisible(){
  const visual=window.visualViewport;
  let fullHeight=visual?.height??innerHeight, width=innerWidth;
  let shifted:HTMLElement|null=null, offset=0, frame=0;
  const reset=()=>{
    shifted?.style.removeProperty("--lc-keyboard-offset");
    shifted=null;
    offset=0;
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
    if(!active?.matches("input,textarea,[contenteditable=true]")||
       !active.closest(".lc-shell .react-flow__node")||fullHeight-height<80||
       (!matchMedia("(pointer:coarse)").matches&&innerWidth>820)){
      reset();return;
    }
    const layer=active.closest<HTMLElement>(".react-flow__viewport");
    const bounds=layer?.closest(".react-flow")?.getBoundingClientRect();
    if(!layer||!bounds){reset();return;}
    if(layer!==shifted){reset();shifted=layer;}
    const top=Math.max(bounds.top,visual?.offsetTop??0)+12;
    const bottom=Math.min(bounds.bottom,height+(visual?.offsetTop??0))-16;
    if(bottom<=top)return;
    let rect=active.getBoundingClientRect();
    const selection=window.getSelection();
    if(rect.height>bottom-top&&selection?.rangeCount&&active.contains(selection.focusNode)){
      const caret=selection.getRangeAt(0).getBoundingClientRect();
      if(caret.height>0)rect=caret;
    }
    const from=rect.top-offset,to=rect.bottom-offset;
    const next=to>bottom?Math.max(top-from,bottom-to):Math.max(top-from,0);
    if(Math.abs(next-offset)<0.5)return;
    offset=Math.round(next);
    layer.style.setProperty("--lc-keyboard-offset",offset+"px");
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
