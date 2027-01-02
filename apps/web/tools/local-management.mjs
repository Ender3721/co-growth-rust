// The parent test creates a disposable account and starts a loopback-only
// server. Never sign in to production or upload real documents in this test.
import assert from "node:assert/strict";
export async function runManagement({passwordCode,page,click,shot,db,request,actions,errors,external,codes,chunks,session,user,email,password,other,otherEmail,team,mode}){
  assert.match(email,/@example\.invalid$/);
  assert.equal(new URL(page.url()).hostname,"127.0.0.1");
  const visible=(s,scope=page)=>scope.getByText(s,{exact:true}).first().waitFor();
  const tab=name=>page.getByRole("tab",{name,exact:true}).first().click();
  const dialog=page.locator("dialog.mg-dialog");
  const press=name=>click(name,dialog);
  const close=async()=>{await press("关闭");await dialog.waitFor({state:"hidden"});};
  const ready=async(name)=>{await click(name);await dialog.waitFor();};
  const resize=width=>page.setViewportSize({width,height:width<500?760:846});
  const fit=async(scope,name)=>{
    const sizes=await scope.evaluate(e=>[e.clientWidth,e.scrollWidth]);
    assert(sizes[1]<=sizes[0]+1,name+" overflow "+sizes.join("/"));
  };
  await click("登录并同步");
  await page.locator(".lc-auth-terms").waitFor();
  await shot("login");
  await resize(390);await shot("login-small");await fit(page.locator(".lc-entry-page"),"login");
  await resize(1210);
  const auth=page.locator(".lc-auth");
  await auth.locator('[name=email]').fill(email);
  await auth.locator('[name=password]').fill(password);
  if(!["ask","plans"].includes(mode))await auth.getByText(/允许操作个人内容/).locator("input").check();
  assert.equal(await auth.getByText(/编辑账号设置时免重复验证/).count(),0);
  await auth.getByText(/我信任此设备/).locator("input").check();
  await auth.getByText(/我已阅读并同意服务条款/).locator("input").check();
  const cross=auth.getByText(/单独同意/).locator("input");
  if(await cross.count())await cross.check();
  await click("登录并授权这台设备",auth);
  await page.locator(".lc-desktop .stat-band").waitFor({timeout:mode==="mixed"?240000:26000});
  assert.equal(page.context().pages().length,1);
  if(mode==="plans"){
    const plans=page.locator(".personal-plans");
    await visible("启用账号计划",plans);
    await click("新建计划",plans);await plans.getByLabel("主要事宜").fill("旧版的本机计划");
    await plans.getByLabel("备注").fill("保存前不应发送");
    assert(await plans.getByRole("button",{name:"启用账号计划"}).isDisabled());
    await click("保存计划",plans);await visible("旧版的本机计划",plans);
    const before=(await request("/plans")).plans.length;
    await ready("启用账号计划");
    await dialog.getByRole("checkbox",{name:/允许操作个人空间/}).check();await press("保存权限");
    await visible("账号计划 ▾",plans);await close();await shot("cloud-plans");
    assert.equal((await request("/plans")).plans.length,before);
    await click("账号计划 ▾",plans);await visible("旧版的本机计划",plans);
    await click("复制到账号：旧版的本机计划",plans);
    await visible("保存后在账号中新建一条计划。本机原件保留，后续分别编辑。",plans);
    assert.equal((await request("/plans")).plans.length,before);
    assert.equal(await plans.getByLabel("备注").inputValue(),"保存前不应发送");
    await click("取消",plans);await click("账号计划 ▾",plans);await click("复制到账号：旧版的本机计划",plans);
    await plans.getByLabel("主要事宜").fill("账号中的计划");
    await shot("copy-plan");await click("保存计划",plans);
    await visible("账号中的计划",plans);
    const remote=(await request("/plans")).plans;
    assert.equal(remote.length,before+1);assert(remote.some(p=>p.title==="账号中的计划"&&p.notes==="保存前不应发送"));
    await click("账号计划 ▾",plans);await visible("旧版的本机计划",plans);
    await resize(390);await fit(plans,"plans");await shot("local-plans-small");
    console.log("PASS home grants, separate account plan, cancel before submission, persistence and local preservation");
    return;
  }
  if(mode==="study"){
    await click("卡片");
    const studyToggle=page.getByRole("button",{name:/加入学习 · 账号 一张验收卡/});
    await studyToggle.click();
    await page.getByRole("button",{name:/移出学习 · 账号 一张验收卡/}).waitFor();
    await click("交互学习");
    const study=page.locator(".lc-study");
    await click("阅读式学习",study);
    const card=study.locator(".study-reading-card").first();
    await card.hover();await study.locator(".study-reading-meter[data-phase=reading]").waitFor();
    await shot("account-reading");
    await study.locator(".study-reading-meter[data-phase=done]").waitFor({timeout:26000});
    await card.getByText(/熟练度 5%.*今日已读/).waitFor();
    await shot("account-reading-done");
    const [items]=await db.execute("SELECT card_id,mastery_score FROM cg_card_learning WHERE user_id=?",[user]);
    assert.equal(items.length,1);assert.equal(items[0].mastery_score,5);
    const reply=await request("/study/readings",{card_id:items[0].card_id},session,[200,201]);
    assert(reply.already_read_today);
    await click("卡片");
    assert.equal(await page.getByRole("button",{name:/移出学习 · 账号 一张验收卡/}).getAttribute("aria-pressed"),"true");
    await visible("熟练度 5%",page.locator(".lc-card-progress"));
    console.log("PASS synced study selection, 15 second real read, server gains 5, no duplicate credit, card library refreshed");
    return;
  }
  if(mode==="mixed")return;
  if(mode==="teams"){
    await click("空间");
    await ready("创建或管理团队");await press("新建团队");
    await dialog.getByLabel("团队名称").fill("录屏验证");
    await dialog.getByLabel("团队介绍").fill("只在隔离环境中使用");
    await press("创建团队");await press("编辑团队");await dialog.getByLabel("团队名称").fill("一次编辑");
    await press("保存修改");await visible("一次编辑",dialog);
    await dialog.getByLabel("已注册邮箱").fill(otherEmail);
    await press("添加成员");await click("确认",dialog.locator("dialog"));await dialog.getByText(/协作者/).first().waitFor();await shot("team");
    await resize(390);await fit(dialog,"teams");await shot("team-small");await resize(1210);
    await press("画布");await press("新建团队画布");
    await dialog.getByLabel("画布名称").fill("成员共享的画布");
    await press("创建");await visible("成员共享的画布",dialog);
    await visible("空白画布",dialog);await press("收起");await press("预览");await shot("team-canvas");
    await press("知识库");await visible("从个人空间复制卡片",dialog);await shot("team-cards");
    await close();await visible("一次编辑");
    assert((await request("/workspaces")).workspaces.some(t=>t.name==="一次编辑"&&t.member_count===2));
    console.log("PASS team create, rename, member, canvas, preview and refreshed list");
    return;
  }
  if(mode==="share"){
    await click("卡片");
    const menu=page.locator(".lc-project-share"),choose=async()=>{await click("分享 一张验收卡");await menu.waitFor();};
    await choose();await menu.getByLabel("发送给好友").selectOption({label:"协作者"});
    await shot("share");await click("发送卡片",menu);await visible("已发送给 协作者",menu);await click("关闭",menu);
    await choose();await click("复制到团队",menu);
    await dialog.locator("select").selectOption({label:"测试团队"});await press("确认复制到团队");await visible("已复制到「测试团队」",dialog);await close();
    await choose();await click("加入个人画布",menu);
    await dialog.locator("select").selectOption({label:"个人测试画布"});await press("加入个人画布");
    await visible("已加入「个人测试画布」",dialog);await close();
    await choose();await click("分享到广场",menu);await press("预览公开内容");
    await dialog.getByLabel("介绍").fill("先核对预览，再提交给测试队列");
    await dialog.getByRole("checkbox").check();await shot("share-public");await press("确认送审");
    await visible("已提交审核，可以在广场查看进度。",dialog);await close();
    console.log("PASS four separate destinations, friend, team, personal canvas, reviewed public snapshot");
    return;
  }
  if(mode==="friends"){
    await click("好友");
    await page.getByRole("button",{name:/协作者/}).first().click();
    await click("打开聊天");
    await page.getByRole("button",{name:/^readme2\.txt/}).click();await dialog.waitFor();
    const pending=page.waitForEvent("download");
    await press("保存附件");const downloaded=await pending;
    assert.equal(downloaded.suggestedFilename(),"readme2.txt");
    const {readFile}=await import("node:fs/promises");
    assert.equal(await readFile(await downloaded.path(),"utf-8"),"second attachment");await close();
    const previewRequests=[];
    const record=req=>{
      if(/\/canvases\/[^/]+\/collection-status$/.test(new URL(req.url()).pathname))previewRequests.push(req.method());
    };
    page.on("request",record);
    // Exercise the actual controls. A visible button can contain an SVG with zero width.
    for(const [kind,title] of [["canvas","一张好友画布"],["graph","一张好友联图"]]){
      await page.locator(".lc-received").filter({hasText:title}).click();
      const preview=page.locator("dialog[open]").last();
      const tools=preview.locator(".react-flow__controls").first();
      const viewport=preview.locator(".react-flow__viewport").first();
      await preview.locator(".react-flow__node").first().waitFor();
      assert(!await preview.locator("[role=alert]").count());
      for(const width of [1210,390]){
        await resize(width);
        await tools.waitFor();
        await page.waitForTimeout(450);
        const icons=await tools.locator("button svg").evaluateAll(list=>list.map(svg=>{
          const {width,height}=svg.getBoundingClientRect();
          return {width,height,minus:!!svg.closest(".react-flow__controls-zoomout")};
        }));
        assert.equal(icons.length,3);
        for(const i of icons)assert(i.width>=8&&i.height>=(i.minus?1.25:8),kind+" zoom icon collapsed");
        const zoom=async selector=>{
          await tools.locator(selector).click();
          await page.waitForTimeout(350);
          return viewport.evaluate(el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).a);
        };
        const initial=await zoom(".react-flow__controls-fitview");
        const smaller=await zoom(".react-flow__controls-zoomout");
        assert(smaller<initial-.01);
        assert(await zoom(".react-flow__controls-zoomin")>smaller+.01);
        await zoom(".react-flow__controls-zoomout");
        assert(Math.abs(await zoom(".react-flow__controls-fitview")-initial)<.02);
        if(kind==="graph"){
          const actual=tools.locator(".linked-graph-actual-size");
          assert(await actual.evaluate(el=>{
            const range=document.createRange();range.selectNodeContents(el);
            return range.getClientRects().length===1&&el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1;
          }),"1:1 must stay on one line and inside the control");
          assert(Math.abs(await zoom(".linked-graph-actual-size")-1)<.01);
        }
        await shot("friend-"+kind+(width===390?"-narrow":""));
      }
      await preview.getByRole("button",{name:"关闭",exact:true}).first().click();
      await page.locator("dialog[open]").waitFor({state:"hidden"});
      await resize(1210);
    }
    page.off("request",record);
    assert.deepEqual(previewRequests,[],"shared snapshots must not poll the original canvas");
    console.log("PASS received second attachment bytes and canvas in the local window");
    console.log("PASS friend canvas and graph zoom, reset and actual size at 1210 and 390");
    return;
  }
  if(mode==="tools"){
    await click("其他功能");
    await ready("模型评价广场");await press("评价模型");
    const include=dialog.getByRole("checkbox",{name:"将这次评分计入公开平均分"});
    assert(!(await include.isChecked()));await shot("rating");await press("保存评分");await visible("评分已保存",dialog);
    await press("修改我的评价");assert(!(await include.isChecked()));await close();
    await ready("语义宇宙");await press("2D");await dialog.getByLabel("搜索标题或摘要").fill("聚类点 5");
    await dialog.getByLabel("选择卡片查看摘要").selectOption({index:1});await visible("这是第 5 张卡的摘要",dialog);
    const scene=dialog.locator(".mg-universe");
    const metrics=async mode=>{
      const data=await scene.evaluate(el=>{
        const stage=el.querySelector(".card-cluster-stage");
        const panel=stage.querySelector(":scope>svg,:scope>canvas");
        const controls=stage.querySelector(".card-cluster-touch-zoom");
        const bounds=node=>node.getBoundingClientRect();
        const clips=[stage,panel,controls,...stage.querySelectorAll("button")].some(node=>{
          const {top,left,right,bottom}=bounds(node),r=bounds(el);
          return top<r.top-1||left<r.left-1||bottom>r.bottom+1||right>r.right+1;
        });
        const sizes=[...stage.querySelectorAll("button svg")].map(x=>Math.max(bounds(x).height,bounds(x).width));
        return {clips,sizes,height:bounds(panel).height,foot:bounds(controls).height,width:bounds(controls).width};
      });
      assert(!data.clips&&data.height>=265&&data.foot>=32&&data.foot<=62&&data.width<200,mode+" "+JSON.stringify(data));
      if(mode==="2D")assert(data.sizes.length===3&&data.sizes.every(v=>v>=14&&v<=23),JSON.stringify(data));
      await fit(dialog,mode);
    };
    await dialog.getByLabel("搜索标题或摘要").fill("");
    await metrics("2D");await shot("universe2d");
    const zoom=dialog.locator(".card-cluster-touch-zoom");
    await click("放大",zoom);assert.match(await scene.locator("svg>g").first().getAttribute("transform"),/scale\(1\.25\)/);
    await press("复位视角");
    await resize(360);await metrics("2D");
    await page.waitForFunction(()=>Array.from(document.querySelectorAll(".mg-universe circle")).every(n=>n.getBoundingClientRect().width>8.5));
    await scene.getByRole("button",{name:"聚类点 3",exact:true}).click();
    await visible("这是第 3 张卡的摘要",dialog);
    await shot("universe2d-small");
    await resize(1210);await press("3D");await metrics("3D");await shot("universe3d");
    await click("放大",zoom);await visible("125%",zoom);
    await press("复位视角");await visible("100%",zoom);
    await resize(360);await metrics("3D");await shot("universe3d-small");await resize(1210);await close();
    await ready("文件逆 RAG");const original="如何组织阅读笔记？\n\n整理一个知识主题时，先用卡片记下具体的论点，核对出处，再标出论点间的联系。";
    await dialog.locator("input[type=file]").setInputFiles({name:"材料.txt",mimeType:"text/plain",buffer:Buffer.from(original)});
    await dialog.getByLabel("一并发送的文件名").waitFor();
    assert.equal(await dialog.getByLabel("核对要发送的文字").inputValue(),original);
    assert(await dialog.getByRole("button",{name:"开始分析"}).isDisabled());
    await dialog.getByRole("checkbox").check();await press("开始分析");
    await dialog.getByLabel("选择片段").waitFor({timeout:115000});
    await dialog.getByLabel("标题",{exact:true}).fill("阅读笔记实践");
    await shot("analysis");await press("保存当前片段");await visible("已保存到个人空间",dialog);await close();
    await ready("文件逆 RAG");await press("提交记录");await dialog.getByText(/阅读笔记实践/).first().waitFor();await close();
    console.log("PASS private rating, cluster 2D/3D, local file analysis and verified submission");
    return;
  }
  if(mode==="ask"){
    await click("知我问答");await ready("允许参考个人空间卡片");
    await dialog.getByRole("checkbox",{name:/允许操作个人空间/}).check();await press("保存权限");
    await page.getByLabel("回答模型").waitFor();await close();
    const question=page.getByLabel("问题",{exact:true}),composer=page.locator(".lc-net-question");
    const image=await page.locator(".lc-qa-heading").screenshot({animations:"disabled"});
    await composer.locator("input[type=file]").setInputFiles({name:"question.png",mimeType:"image/png",buffer:image});
    await composer.locator("img").first().waitFor();await page.locator(".qa-configure").click();
    const config=page.locator(".qa-config-panel");
    await config.getByRole("combobox",{name:"知识库材料"}).selectOption("manual");
    await config.getByRole("searchbox",{name:"查找资料卡或卡片包",exact:true}).fill("验收");
    await config.getByRole("checkbox",{name:"一张验收卡"}).check();
    await click("应用",config);
    await question.fill("测试时图片和卡片如何一起发送？");await shot("ask");
    await click("提问",composer);
    await click("同意并记住本账号");await visible("撤回账号同意");
    const answer=page.locator(".lc-net-answer");await answer.waitFor({timeout:16000});await answer.locator("img").first().waitFor();
    await shot("answer");await click("撤回账号同意");
    await page.getByRole("button",{name:"撤回账号同意"}).waitFor({state:"hidden"});
    assert.equal((await request("/knowledge-qa/consent")).agreed,false);
    assert((await request("/knowledge-qa/history")).items.some(v=>v.image_count===1));
    await click("设置");await click("知我问答");
    await page.locator(".lc-net-list button").first().click();await answer.locator("img").first().waitFor();await shot("history");
    console.log("PASS in-app grant, image question, selected source, account consent and withdrawal, re-open image history");
    return;
  }
  await click("设置");
  if(mode==="profile"){
    const anonymous=page.getByRole("checkbox",{name:"匿名参与（不展示宝石）"});
    const before=(await request("/gem")).preferences.anonymous;
    await anonymous.click();await visible("展示偏好已保存");
    assert.equal((await request("/gem")).preferences.anonymous,!before);
    await ready("前往个人背景卡");await press("写背景卡");
    await dialog.getByLabel("标题",{exact:true}).fill("只在测试库的背景卡");
    await dialog.getByLabel("正文").fill("测试正文");
    await press("保存到个人空间");await visible("只在测试库的背景卡",dialog);
    await press("编辑");
    await dialog.getByLabel("标题",{exact:true}).fill("本地编辑后再次读取");
    await press("保存到个人空间");await visible("本地编辑后再次读取",dialog);
    assert((await request("/gem/background")).items.some(x=>x.title==="本地编辑后再次读取"));
    await close();
    await ready("领取你的宝石");
    let total=0;
    for(let scale=0;scale<3;scale++){
      const groups=dialog.locator(".mg-answers");
      await groups.first().waitFor();
      if(!scale){
        await resize(390);await fit(dialog,"questionnaire");await shot("survey-narrow");
        await resize(1210);await shot("survey");
      }
      for(let i=0;i<20;i++){
        const n=await groups.count();assert(n>0&&n<=6);total+=n;
        for(let j=0;j<n;j++)await groups.nth(j).locator("label").nth(2).click();
        if(await dialog.getByRole("button",{name:"预览结果"}).count())break;
        await press("下一组");
      }
      await press("预览结果");await visible("保存背景卡",dialog);
      if(!scale)await shot("preview");
      await press("保存背景卡");
      if(scale===2)await dialog.getByRole("button",{name:"收起个人画像",exact:true}).waitFor();
      else await groups.first().waitFor();
      assert.equal((await request("/gem")).gem.missing.length,2-scale);
    }
    await press("收起个人画像");await press("查看个人画像");await shot("gem");
    await close();
    await page.locator(".lc-personalization .personal-gem-portrait").waitFor();
    await page.getByRole("img",{name:"你的个性宝石"}).waitFor();
    assert.equal(await page.getByRole("button",{name:"领取你的宝石"}).count(),0);
    console.log("PASS personal profile write and edit, anonymous, claim, portrait, answers",total);
    return;
  }
  if(mode==="keys"){
    await tab("进阶设置");await ready("平台 API 密钥");
    const name=dialog.getByLabel("连接名称"),form=dialog.locator("form");
    await name.fill("本机生成测试");
    await dialog.getByRole("checkbox",{name:/我已核对/}).check();await shot("agent");
    await click("生成 API 密钥",form);await visible("密钥只显示这一次",dialog);
    const token=dialog.getByLabel("新密钥");
    assert.equal(await token.getAttribute("type"),"password");
    assert((await token.inputValue()).startsWith("ag1."));
    await press("已保存，关闭");await press("改名");await name.fill("测试后撤销");await press("保存名称");
    await dialog.locator("h3").filter({hasText:"测试后撤销"}).waitFor();
    await press("撤销授权");await click("撤销授权",dialog.locator("dialog"));
    await visible("已撤销",dialog);await close();
    await ready("智能体协作");await visible("已撤销",dialog);
    await press("一次性配对");await name.fill("配对测试");
    await dialog.getByRole("checkbox",{name:/我已核对/}).check();
    await click("一次性配对",form);await visible("配对链接在 10 分钟内有效",dialog);
    assert((await dialog.getByLabel("配对链接").inputValue()).includes("bootstrap#pair="));
    await press("已保存，关闭");await visible("等待领取",dialog);await close();
    await ready("外部模型连接");await visible("当前空间还没有模型连接。",dialog);await shot("models");await close();
    await ready("按入口设置资料与提示词");await dialog.getByLabel("共同补充要求").waitFor();await shot("prompts");await dialog.getByLabel("共同补充要求").fill("请用小例子说明");await press("保存当前入口");await visible("已保存当前入口的设置",dialog);assert.equal((await request("/settings")).explain_custom_prompt,"请用小例子说明");await close();
    console.log("PASS masked agent credential, rename, revoke, pairing, model and prompt panels");
    return;
  }
  if(mode==="access"){
    await ready("已授权设备");
    assert.equal(await dialog.locator("input[type=password]").count(),0);
    await press("管理权限");
    await dialog.getByRole("checkbox",{name:/允许操作个人空间/}).waitFor();await shot("permissions");await close();
    await ready("管理本机权限");
    const check=dialog.getByRole("checkbox",{name:/允许使用联网功能/}),workspace=dialog.getByRole("checkbox",{name:/允许操作个人空间/});
    await check.uncheck();await press("保存权限");
    await visible("在本机授权");await close();
    await ready("在本机授权");await check.check();await workspace.check();await press("保存权限");
    await visible("管理本机权限");await close();
    await ready("注销账号");await press("继续注销");await dialog.getByLabel("当前账号密码").waitFor();
    assert(await dialog.getByRole("button",{name:/请等待/}).isDisabled());await shot("cooldown");await press("取消");
    await page.locator(".lc-account .lc-status-choice").click();await page.getByRole("menuitemradio",{name:"离线"}).click();
    await visible("切回在线");
    assert(await page.getByRole("button",{name:"账号信息"}).isDisabled());
    await click("切回在线");await ready("账号信息");
    await dialog.getByLabel("昵称").waitFor();
    assert.equal(await dialog.locator("input[type=password]").count(),0);
    await press("修改密码");
    assert.equal(await dialog.getByLabel("当前密码",{exact:true}).count(),0);
    await dialog.getByLabel("邮箱验证码",{exact:true}).fill(await passwordCode());
    await dialog.getByLabel("新密码",{exact:true}).fill(password+"Z");
    await dialog.getByLabel("确认新密码",{exact:true}).fill(password+"Z");
    await press("修改密码并退出");await visible("登录并同步");
    await request("/auth/me",null,session,401);
    console.log("PASS no repeat verification, grant, revocation, offline resume, deletion countdown, one code password change and sign out");
    return;
  }
  if(mode==="roles"){
    await ready("反馈");
    const report="模拟窄窗工具栏显示测试";
    await dialog.locator("textarea").fill(report);
    const image=await dialog.locator("h2").screenshot({animations:"disabled"});
    await dialog.locator("input[type=file]").setInputFiles({name:"test.png",mimeType:"image/png",buffer:image});
    await dialog.locator("img").first().waitFor();await press("提交反馈");
    await visible("返回我的反馈",dialog);await visible(report,dialog);await shot("feedback");await close();
    await tab("平台信息");await ready("开发者选项");
    await visible("每日活跃与事件",dialog);await shot("stats");
    await press("用户反馈");await press("查看");await visible(report,dialog);
    assert.equal(await dialog.getByRole("button",{name:"标记已处理"}).count(),0);await close();
    await ready("管理者选项");await visible("当前列表为空。",dialog);
    assert.equal(await dialog.getByRole("button",{name:"人员管理"}).count(),0);
    await press("用户反馈");await press("查看");await dialog.getByLabel("处理说明").fill("窗口复测完成");
    await press("标记已处理");await click("标记已处理",dialog.locator("dialog"));
    await visible("查看",dialog);await close();await ready("反馈");await press("我的反馈");
    await dialog.getByRole("button",{name:new RegExp(report)}).click();
    await press("确认已解决");await visible("已确认修复",dialog);
    assert(chunks.some(s=>s.includes("/Statistics-"))&&chunks.some(s=>s.includes("/Review-")));
    assert(!chunks.some(s=>s.includes("/Staff-")));
    console.log("PASS feedback screenshot, restricted tabs, role privileges, process and verify");
    return;
  }
  if(mode==="privacy"){
    const pin="See"+crypto.randomUUID().slice(0,7)+"1a";
    await ready("卡片查看密钥");
    const field=dialog.getByLabel("卡片查看密钥",{exact:true});
    await dialog.getByLabel("新查看密钥",{exact:true}).fill(pin);await dialog.getByLabel("重复新密钥").fill(pin);
    await press("设置查看密钥");await visible("查看密钥已保存",dialog);await close();
    await click("卡片");await visible("一张验收卡");await shot("library");
    const lock=page.locator(".lc-project-lock").first();
    await click("开启轻锁 一张验收卡");await click("解除轻锁 一张验收卡");
    await page.getByRole("button",{name:"开启轻锁 一张验收卡"}).waitFor();
    await lock.hover();await page.mouse.down();await dialog.waitFor();await page.mouse.up();
    await field.fill(pin);await press("验证并开启强锁");await press("完成");
    await shot("shield");assert(!(await page.locator("body").innerText()).includes("一段只属于此处的正文"));
    await lock.click();await field.fill("incorrect-123");await press("验证并查看");await dialog.getByRole("alert").waitFor();
    await field.fill(pin);await press("验证并查看");await visible("一段只属于此处的正文",dialog);await press("立即隐藏");
    assert.equal(await field.inputValue(),"");await close();
    await lock.click();await field.waitFor();assert.equal(await field.inputValue(),"");
    assert(!(await page.locator("body").innerText()).includes("一段只属于此处的正文"));
    await press("解除强锁");await field.fill(pin);await press("确认解除强锁");await press("完成");
    await page.getByRole("button",{name:"开启轻锁 一张验收卡"}).waitFor();
    console.log("PASS separate view key, toggle light lock, long press, hide, second prompt, unlock");
    return;
  }
  if(mode==="english"){
    await page.locator(".lc-language select:visible").first().selectOption("en");
    await tab("Basic settings");await visible("Account information");
    const enDialog=async button=>{
      await ready(button);
      await dialog.getByRole("button",{name:"Close",exact:true}).waitFor();
      await fit(dialog,"English "+button);
      await fit(dialog.locator(".mg-body"),"English "+button+" body");
      assert.equal(await dialog.getByRole("link").count(),0);
    };
    await resize(390);await shot("english-basic");await enDialog("Account information");
    await dialog.getByLabel("Nickname").waitFor();await fit(dialog.locator(".mg-body"),"English nickname");
    await shot("english-identity");await press("Close");
    await tab("Advanced settings");await shot("english-advanced");
    await enDialog("Collaboration records");await visible("Save to account",dialog);
    await shot("english-records");await press("Close");
    await resize(1180);await tab("Platform information");await shot("english-platform");
    assert.equal(await page.locator("html").getAttribute("lang"),"en");
    await tab("Basic settings");await page.locator(".lc-language select:visible").first().selectOption("zh-CN");
    await visible("账号信息");
    console.log("PASS native language switch, narrow account and collaboration panels, no browser");
    return;
  }
  await visible("账号信息");await shot("account");
  await ready("账号信息");
  await dialog.getByLabel("昵称").fill("验收修改后的昵称");
  await press("保存昵称");await visible("昵称已保存",dialog);
  assert.equal((await request("/auth/me")).user.display_name,"验收修改后的昵称");
  await close();
  await tab("进阶设置");await ready("协作记录");
  await dialog.getByLabel(/空闲时间/).fill("18");
  await press("保存到账号");await visible("已保存到账号",dialog);
  assert.equal((await request("/settings")).collaboration_schedule.idle_minutes,18);
  await shot("schedule");await close();
  await ready("按入口设置资料与提示词");await dialog.getByLabel("提问入口").selectOption("knowledge");
  await dialog.getByText("此入口使用内置提示词。可自定义提示词的入口为画布解释和追问。",{exact:true}).waitFor();
  await shot("sources");await dialog.getByLabel("联网搜索").selectOption("always");await press("保存当前入口");
  await visible("已保存当前入口的设置",dialog);assert.equal((await request("/question-sources/knowledge")).web,"always");
  await close();await tab("平台信息");await visible("查看账号用量明细");
  assert.equal(await page.getByRole("button",{name:/管理者选项|开发者选项/}).count(),0);
  assert(!chunks.some(path=>/\/(Staff|Statistics|Review|Inbox|Roles)-/.test(path)));
  await ready("查看账号用量明细");await visible("云端存储",dialog);await shot("usage");await close();
  console.log("PASS direct sign-in, settings, conditional saves, restricted module isolation");
}
