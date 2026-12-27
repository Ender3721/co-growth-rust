import assert from "node:assert/strict";
import {zipSync,strToU8} from "fflate";

// Build a local, selectable-text PDF with a genuinely empty middle page.
function pdf(lines){
  const objects=["<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count "+lines.length+" /Kids ["+lines.map((_,i)=>(4+2*i)+" 0 R").join(" ")+"] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  for(const line of lines){
    const content=line?"BT /F1 12 Tf 35 112 Td ("+line+") Tj ET\n":"";
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 160] /Resources << /Font << /F1 3 0 R >> >> /Contents "+(objects.length+2)+" 0 R >>");
    objects.push("<< /Length "+content.length+" >>\nstream\n"+content+"endstream");
  }
  let body="%PDF-1.4\n";
  const offsets=[];
  for(const [i,value] of objects.entries()){
    offsets.push(body.length);
    body+=(i+1)+" 0 obj\n"+value+"\nendobj\n";
  }
  const table=body.length;
  body+="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";
  body+=offsets.map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("");
  return Buffer.from(body+"trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+table+"\n%%EOF\n");
}

export async function reviewDocuments({page,click,more,shot,read,modelCalls}){
  const before=await read(),calls=modelCalls.length;
  const panel=page.locator(".lc-generate");
  const picker=panel.locator("input[type=file]");
  const text=panel.getByRole("textbox",{name:"原始材料",exact:true});
  const upload=(name,buffer)=>picker.setInputFiles({name,mimeType:/pdf$/i.test(name)?"application/pdf":"application/octet-stream",buffer});
  const alerts=panel.getByRole("alert");
  const w="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const content='<w:document xmlns:w="'+w+'"><w:body>'+
    '<w:p><w:r><w:t>植物</w:t></w:r><w:r><w:t>观察</w:t></w:r></w:p>'+
    '<w:p><w:del><w:r><w:t>删除稿</w:t></w:r></w:del><w:r><w:t>日期</w:t><w:tab/><w:t>冬季</w:t><w:br/><w:t>温室</w:t></w:r></w:p>'+
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>叶片</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
  const doc=Buffer.from(zipSync({"word/document.xml":strToU8(content),"word/header1.xml":strToU8("忽略页眉")}));
  const original="植物观察\n\n日期\t冬季\n温室\n\n叶片";
  const packets=[];
  const capture=req=>{if(req.method()==="POST"||!req.url().startsWith(new URL(page.url()).origin+"/"))packets.push(req);};
  await more("联图生成");
  await text.waitFor();
  page.on("request",capture);
  try{
    await upload("观察.DOCX",doc);
    await panel.getByText("观察.DOCX",{exact:true}).waitFor();
    assert.equal(await text.inputValue(),original);
    await upload("较大.txt",Buffer.alloc(1024*1024+1,97));
    await alerts.filter({hasText:"1 MB"}).waitFor();
    assert.equal(await text.inputValue(),original);
    await upload("无正文.docx",Buffer.from(zipSync({"word/header1.xml":strToU8("只有页眉")})));
    await alerts.filter({hasText:"读不到 DOCX 正文"}).waitFor();
    assert.equal(await text.inputValue(),original);
    await upload("损坏.docx",Buffer.from("no zip"));
    await alerts.filter({hasText:"读不到 DOCX 正文"}).waitFor();
    assert.equal(await text.inputValue(),original);
    await upload("扫描件.pdf",pdf([""]));
    await alerts.filter({hasText:"扫描件需要先做文字识别"}).waitFor({timeout:18000});
    assert.equal(await text.inputValue(),original);
    const add=pdf(["Root hairs","","Stem cells"]);
    await upload("补充.pdf",add);
    await panel.getByText(/其中 1 页没有可提取的文字/).waitFor();
    await panel.locator(".lc-import-choice summary").click();
    const extra=await panel.locator("pre").textContent();
    assert.equal(extra,"Root hairs\n\nStem cells");
    assert(await text.isDisabled());
    await shot("document-choice");
    await click("取消");assert.equal(await text.inputValue(),original);
    await upload("新文档.md",Buffer.from("新的材料"));
    await click("替换原文");assert.equal(await text.inputValue(),"新的材料");
    await upload("观察.docx",doc);await click("替换原文");
    await upload("补充.pdf",add);
    await panel.getByText(/其中 1 页没有可提取的文字/).waitFor();
    const prev=page.viewportSize();
    const lang=value=>page.evaluate(newValue=>window.dispatchEvent(new StorageEvent("storage",{
      key:"cg.ui-language",newValue,storageArea:localStorage
    })),value);
    await lang("en");await page.setViewportSize({width:360,height:740});
    const append=panel.getByRole("button",{name:"Append",exact:true});
    await append.waitFor();await panel.evaluate(el=>el.scrollTop=0);
    assert(!await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1));
    await shot("document-mobile-en");
    await append.click();await page.setViewportSize(prev);await lang("zh-CN");
    assert((await text.inputValue()).startsWith(original+"\n\nRoot hairs"));
    await click("预览结果");
    const rows=panel.locator("article.lc-fragment");
    assert.equal(await rows.count(),5);
    await rows.nth(1).getByRole("checkbox").uncheck();
    assert.equal((await read()).nodes.length,before.nodes.length);
    assert.equal(modelCalls.length,calls);
    assert(!packets.some(req=>new URL(req.url()).origin!==new URL(page.url()).origin||
      /Root hairs|植物观察|观察.docx|补充.pdf|word\/document.xml|application\/pdf/.test(req.postData()??"")||
      /\/explain$|\/upload/.test(new URL(req.url()).pathname)));
  }finally{page.off("request",capture);}
  await click("确认放入画布");await panel.waitFor({state:"hidden"});
  const next=await read();
  const added=next.nodes.filter(n=>!before.nodes.some(old=>old.id===n.id));
  assert.deepEqual(added.map(n=>n.content).sort(),["植物观察","叶片","Root hairs","Stem cells"].sort());
  assert.equal(next.edges.length,before.edges.length+3);
  assert.equal(modelCalls.length,calls);
  console.log("PASS DOCX runs, soft breaks, tabs and tables, PDF worker and blank pages, local-only preview, errors, append, replace, cancel, persisted selection");
}
