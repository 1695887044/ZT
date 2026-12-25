
# RGV 双车 3D 演示项目记忆

## 2026-12-25 齿轮线 11 车客户演示工程

- 已在独立 Control Win x64 工程副本配置新版 WebVisu 控件 1.20812.589.1151、启动页 Visu_Rgv1V514CV24DV47F、GVL_Rgv1V514CV24DV47F 和配套 PLC_PRG。CODESYS V3.5 SP22 Patch 6 本机安装后核对控件 XML、两个 JS，保存重开读回 87/87 项绑定及 ST 实现，完整生成代码 0 错误、7 警告（含库内旧控件的叠加要求及未签名提示）。81 项由案例程序赋值，m1、m2 两条固定轨的 6 项保留初值。记录见 E:/AI/Codesys/RGV_WebVisu_ExportTest/demo11_1225_0837/clean.log。
- 同级 RGV_11Cars_SP22_客户演示_1225.zip 含 16 个文件，已逐项比对。个人工程 RGV_11Cars_Demo.project 沿用本机设备和库，另附可独立投屏的离线 HTML 和按 38.5 秒一圈编排的讲解卡。未登录、下载或替换运行应用。下次若需在线演示，仅在隔离的本机软 PLC 核实新版页面。现场 521C 仍须另行验证。
## 2026-12-25 WebVisu 性能、车辆跟随与工位聚焦（本机 UTC+8）

- [运行时](../web/src/codesys/runtimeEntry.js)与同目录 ViewerTools.vue、viewerFocus.js、viewerDetail.js、viewerMotion.js 增加下拉和双击跟车、定点聚焦、回全景及等待车位。保留单击信息牌。自动细节依据投影大小和滞回区简化内置双头、单头、齿轮车与销排，近景标签限宽 112 px。自动与精细限 60 FPS，省电 30 FPS、画布宽高 75%。[交付说明](WebVisu-521C性能与聚焦.md)及包内安装说明已更新。
- 本机旧版 WebVisu 行驶时约 200 ms 才改一次里程。补帧仅用已收位置或进度，单段最多 250 ms，可切回原值。实测同一反馈可能同时给出到位与离轨，故交接和切轨端点直接对齐。相同 11 车数据回放下每帧绘制 1125 → 310，三角形约 807611 → 20364，约 6 秒 RGV-02 不同位置采样 30 → 346。非实机测试。
- 工程规则重导无内容差异，工程检查 29 项、前端 589 项、隔离生产构建、[浏览器回归](../web/tests/codesys-browser.mjs) 31 项通过。原始按钮下载来自 web/.build-tmp/platform-check-5FElys，交付于 E:/AI/Codesys/RGV_WebVisu_ExportTest/WebVisu_性能与聚焦_1225_0815。齿轮线 1.20812.589.1151 与自定义双线 1.20812.587.1734 沿用原场景和 87 / 114 项语义 ID。本次未在 IDE 重新编译这两份新包，未部署正式服务，未写现场设备。
- 依据广成 JS-WI-0521C-001-V1.00 第 4、17、23 页与厂家 52X/53X 设备描述，系列 WebVisu 和内置 Web 服务标志为 1。下一步须核实 521C 实际固件、授权、控件签名和叠加支持、文件容量与控制周期余量。

## 2026-12-25 模板定义、设备显示和只读交叉引用

- 用户确认「信息牌模板」「车身标识模板」只维护定义、预览和查询。原 #/signs、#/marks 书签保留。[交叉引用表](../web/src/components/signs/ReferenceTable.vue)从实际牌面和带模板编号的安装面生成，按模板筛选、按设备检索，停用和未装载的引用仍计数。独立设计面不计入。点「定位设备」按原场景、完整对象键、牌面编号或安装面进入「小车管理 → 设备显示」。
- [设备显示](../web/src/components/signs/DeviceDisplay.vue)支持单台引用、变量和弹出策略、独立设计与批量引用。信息牌跳过重复引用和未装载对象，标识只批量写入适配的空白面。小车、轨道、附件、通用设备原有快速引用入口保留。模型与机构读数模板改为在模板页明确添加。单件预览和内置演示使用各自原有浏览器存档，方案仍需保存。见[车身标识](车身标识使用说明.md)、[变量绑定](PLC通讯配置与变量管理.md#在-3d-信息牌里绑定变量)。
- [数据绑定](../web/src/components/signs/signBindings.js)只修改选中牌。普通动态控件新绑 PLC 后不改模板或其他牌的默认仿真字段。旧版 slot 和嵌入点位继续识别，模板可选「未绑定时显示空值」。旧网页校验器要求有 PLC 绑定的控件必须有 slot，给旧网页回读新方案前应先核对版本及该选项。此轮没有迁移正式数据或向设备写入。
- 工程导出无规则差异，engineering:check 29/29，隔离生产构建成功，前端单测 584/584。Edge 使用本机静态预览和模拟接口，[共享模板](../web/tests/shared-design-browser.mjs) 25/25、[模型与机构](../web/tests/model-signs-browser.mjs) 29/29、[地图工作区](../web/tests/map-workspace-checks.mjs) 74/74、[车辆与安装面](../web/tests/vehicle-mount-panel-browser.mjs) 61/61。报告在 web/.build-tmp/display-check。保留监控和单件预览，未发布。后续发布前按现场使用的网页版本复核跨版本回读，真实 PLC 点表未联调。

## 2026-12-25 SP22 原生页面与变量表一起导入（本机 UTC+8）

- [打包入口](../web/src/codesys/package.js)在每份 WebVisu ZIP 加入 `RGV_WebVisu.export`，同时提供原生页面、限定作用域的全局变量表、CSV 完整变量路径、UTF-16LE 的 ControlTexts.csv 和工具箱图标。安装控件后，在目标 Application 下同时导入两个对象。PLC 工程方按表映射数据，原生页面的每个属性已预先绑定。重导出的控件、页面和变量表名称随版本变化，旧项目可继续用原包。
- [原生结构](../web/src/codesys/nativeImport.js)取自 SP22 Patch 6 本机测试工程。页面成员按 ASCII 属性名 CRC32 匹配，控件 XML 属性树序号另行分配。生成时拒绝重复标识、保留成员冲突和非法变量类型。页面对象使用新 GUID，父路径留空，导入位置由目标应用决定。[单元测试](../web/tests/codesys-native.test.mjs)和[浏览器测试](../web/tests/codesys-browser.mjs)核对属性、CSV、声明、版本、转义和资源。
- 最终按钮下载的两包为自定义双线 `1.20811.42934.1731`、齿轮线 `1.20811.42936.724`，与下节在线仿真包的运行 JS、场景和变量逐一相同。补齐图标与文本表后安装无相应错误。原生导入同一测试副本后保存重开，114/114 与 87/87 项均经 IDE 逐一读回，完整生成代码 0 错误、8 警告。另用两个副本分别移除原应用的 Visu_Gear3D 与 GVL_Twin，加载各自的只读画面仿真程序，指定新起始页，重开后各 0 错误、7 警告。警告涉及原工程库、WebVisu 叠加条件和未签名控件。工程规则导出无内容差异、工程检查 29 项、前端 582 项和 Edge 离线 20 项通过。
- 原生交付另存于 `E:/AI/Codesys/RGV_WebVisu_ExportTest/WebVisu-SP22-原生导入与模型示例.zip`，两份带仿真配置的本机工程单独保存在同级 `WebVisu-SP22-模型交付示例-6e/仅留本机-已绑定的仿真工程`。记录见 `auto-import-6e/final/check.log`、`active.log` 与 `clean.log`。本批原生导入工程止于本机生成代码，未下载或替换在跑应用，未更新正式服务。后续在目标环境另核对签名策略、硬件资源、实际点位及刷新性能，未确认的机械适配仍需复核。

## 2026-12-25 自定义模型交付与普通地图载车横移验收

- 用户要求模型作者能交付通用属性和非标属性，地图人员导入、布置信息牌后直接导出 PLC Web 前端。见[操作与验收说明](WebVisu自定义模型交付.md)。同基型的 STEP 或设备 JSON 外形、运动副与属性可随型号复用，沿用原有端口、安装面和车型适配。设备设计器负载按安装实例生成独立的关节与信息板变量。缺失插件、错误安装面、属性冲突及损坏装配均有拒绝测试。
- [线路映射](../web/src/codesys/routeInputs.js)按本线模块顺序处理停车点，导出 `scene.routes` 的工位里程、切轨编号、停车里程、进出进度和世界坐标。[运行时](../web/src/codesys/runtimeEntry.js)让普通线路和齿轮线共用横移计算。里程不变时，承载轨进度也能更新车位。支持反向通过，驶离后复位不带回车辆。保持 PLC 为唯一运动输入，控制端须自行保证停车、到位和放行时序。
- 本机交付目录为 `E:/AI/Codesys/RGV_WebVisu_ExportTest/WebVisu交付_1225_0755`。两个 ZIP 均为本轮隔离生产构建中按钮下载的原文件。校验源为 `web/.build-tmp/platform-check-2iEdn0`，实际运行工程、截图、读回值和采样分别保存在 `button_custom_1.20811.42850.1949` 与 `button_gear_1.20811.42853.315`。只在本机 Control Win x64 上使用独立仿真副本，未更新正式服务或连接现场。
- 自定义双线装入 SP22 Patch 6 后绑定 114/114，编译 0 错误。本机 WebVisu 在 46.7 秒内采集 7781 帧数值，RGV-01 通过 6300 和 12900 mm 两处交接点，挡块覆盖 0 至 60 mm，机械手两轴、批次和条码变化。第二条线独立往返。交付的整套方案重新导出得到相同的 114 个语义 ID，车型、轨道和机械手文件分别回读后与快照几何吻合。
- 齿轮线 87/87，编译 0 错误，已在本机启动。WebVisu 的 46.712 秒内采集 6639 帧，11 辆车分别走过 18335 至 18758 mm，均超过一圈 15420 mm，每车观察到 16 个不同卡号。两端横移均覆盖全部车辆，交接点 Z 坐标与进度换算误差小于 0.01 mm。点击工位 06、07 与 RGV-01 后由 2 块牌变为 5 块，第 30.371 秒恢复为两块常驻牌。用 Edge 硬件合成验证，禁用 GPU 合成的无头环境曾把鼠标事件留在 iframe 外层。采样帧数不代表 PLC 扫描或推送次数。
- 两个本机演示工程通过自动绑定 `GVL_Twin` 和 `Visu_Gear3D` 运行。原生导入另用包内的独立 GVL 和页面，CSV、XML、原生页面 201 项逐一对应。平行验收记录 `auto-import-6e/final/check.log` 中同场景的另外两次导出，经原生导入后重开仍保留 114 和 87 项，生成代码 0 错误、8 警告。两组的场景除控件版本外一致，运行 JS 相同，原生导入结构去除生成标识与时间后相同。交付 ZIP 为实测运行的版本，未替换成后续加工具箱图标的包。
- 工程规则重新导出无内容差异，工程检查 29/29，前端测试 582/582（含 WebVisu 20 项），生产构建通过，隔离浏览器[入口回归](../web/tests/codesys-browser.mjs)与脚本错误检查 20/20。下一步在实际目标浏览器核对性能与网络刷新，正式交付另核对控件签名、PLC 侧变量来源及机械适配。当前覆盖已登记基础接口，不能据此推定任意未知机械结构可直接上图。

## 2026-12-25 设备属性热更新与源码同步

- 设备属性模型、项目同步接口、属性管理器和专项测试已作为同一组提交并推送到 `origin/main`：`2f3fc8c`。范围为单车、项目同型号和可复用模板；未改动发布版本号，正式项目、主程序和现场证书未因提交改变。
- 当轮验证：.NET 后端与打包工具 Release 构建成功，前端生产构建通过，属性模型 8/8、CODESYS 导出及属性 16/16、Edge 属性检查 12/12。浏览器验证覆盖继承、单台隔离、项目历史和冲突、模板导入导出、窄屏和运行绑定。
- 证书核对更正。Windows 的 `Thumbprint` 是 SHA-1（40 位），升级中心按 SHA-256（64 位）登记。用 `$cert.GetCertHashString('SHA256')` 核对当前用户证书，与登记值一致。服务证书也已在当前用户受信任根中。使用 PowerShell 的 `-Certificate $cert -NoProxy` 直接调用升级中心，原管理员身份验证成功。此前 Node 连接重置无法证明证书失效。未重签、导出私钥或改动白名单。
- 旧试包（SHA-256 前缀 `759448E1`）只含入口和两个资源，缺少入口引用的 53 个文件，未上线，原文件已改为 `.invalid`。改用完整前端构建目录生成清单。WebVisu 运行文件由 Vite 按内容命名，导出 ZIP 内仍叫 `ViewerRuntime.js`。新旧网页可分别使用各自运行文件。
- 本机实际应用的[网页包](../.build-tmp/prop-verify-2513/RgvCollector-1.0.13-web.rgvupdate) SHA-256 为 `5F33406669EED315EEBC541AD89893C40E22D6609F197CD59DD7E53BAD4B3D98`。从 `d46d3f3` 和本次运行文件路径修复构建，未包含并行开发内容。隔离副本实际应用后，以正式 1.0.12 核心验证属性、跨方案冲突、WebVisu 导出及界面。该快照单元测试 14/14，Edge 属性 15/15、界面 39/39（含隔离环境与脚本错误检查）。
- 本机时间 2026-12-25 07:15，升级中心确认网页 1.0.13 已生效，采集核心仍为 1.0.12，未创建发行版或标签。PID 39524 和启动时间未变，TCP 30121 正常，项目列表响应摘要未变。正式 HTTP 逐项校验 89 个网页文件均与签名清单一致。Edge 只读打开小车管理，核对三个属性页签、17 项继承属性和监控入口，无脚本报错。未向现场设备发送指令。
- 后续核对时区分网页与核心编号。1.0.12 核心按用户确认逐份保存关联方案，遇到冲突即停，需按提示核对已同步范围。真实 PLC 与 CODESYS 上的自定义属性仍待现场验收。


## 2026-12-25 设备基础属性与项目、实例、模板三种扩展方式

- 用户选定第一种方式。见[使用说明](设备属性管理.md)和[车载监测示例](rgv-dual-monitor.properties.json)。[属性管理器](../web/src/twin/PropertyManager.vue)位于方案配置的小车管理，可选单车及方案中的负载、轨道、传感器和自建设备。继承基础字段，支持七组模块及六种数据类型。具名模板通过 JSON 跨项目复用，同基型合并，不携带点表，不更改适配。
- [定义与校验](../web/src/twin/propertyModels.js)在方案 motion.properties v1 保存型号和实例字段。运行绑定、手动值、信息牌与 WebVisu 扩展字段共用标识。[项目同步](../web/src/twin/projectProperties.js)在保存时检查其他方案及点位冲突，[后端](../src/RgvCollector/Api/TwinProjects.cs)按项目和方案版本在同一事务中追加版本，只复制型号定义，保留各方案独立点位和实例。
- 验证依据包括[属性用例](../web/tests/property-models.test.mjs)、[隔离浏览器专项](../web/tests/properties-browser.mjs)和原项目、运动专项。工程导出无规则差异，工程检查 29 项、前端 561 项通过，.NET 编译与前端生产构建通过。Edge 回环属性检查 12 项，覆盖跨方案历史、冲突回滚、导入下载、窄屏、撤销及重做。项目专项 23 项和运动专项 17 项通过。未部署或连接现场。
- 未决与下一步为核对现场单位、范围、信号含义及非标动作。模块只提供数据字段，新增机构需单独建模。模板暂以文件复用。项目属性依赖配套前后端，历史方案保存时需核对同步提示。未在真实 PLC 或 CODESYS SP22 上验收。

### 2026-12-25 补充：车不动 / 点不出的根因与修复

- **「小车不动」不是渲染 bug**：测试用 `PLC_PRG` 在切轨点写了 `IF aS in [7470,7480] OR [15180,15190] THEN (* hold *) ELSE aS+=21`，没有离开条件，车到切轨点永久停住。删除 hold 分支后 11 车持续绕圈（实测 RGV-01 1113→2310→3444）。导出器与运行时无此问题。
- **「点车辆/工位没弹信息板」根因**：`runtimeEntry.js` 把 `SignLayer` 挂到 `signRoot`（`pointer-events:none` 的包装 div），而 `SignLayer.onMounted` 用 `stage = layer.value.parentElement`（= signRoot）做 pointer 捕获监听；canvas 与 signRoot 是兄弟节点，canvas 上的 pointer 事件不会到达 signRoot。修复：`SignLayer` 新增可选 `stage` prop，`runtimeEntry` 传 `stage: host`（与 canvas 同级的父容器），`SignLayer.onMounted` 改 `stage=props.stage || layer.value.parentElement`。本地 headless 验证：点前 2 块常驻牌 → 网格点击后 16 块（弹出 14 块车/工位牌）→ 把 `Date.now` 前移 31 秒后回到 2 块（timed 30s 到期自动消失）。注意：绝不能 `app.mount(host)`（Vue 挂载会清空 host，把 canvas 删掉——v6 曾出现画面只剩信息板、轨道车消失）。
- **通用性补强**：`createSceneVehicle` 增加 `rgv-suspended`（`createSuspendedRgv`）与 `rgv-side-mounted`（`createSideMountedRgv`）；`createWebVisuExport` 改为容错导出——信息板引用已删除的模板/对象时跳过并记入 warnings、运动绑定解析失败/未知字段跳过、未知 driver 类型默认 STRING、已移除的 custom_ 扩展字段不再抛错而是静态化。实测：单头车方案（31 变量）与多车方案（4 车 42 变量，同线 3 车）导出模型在浏览器实例化全部车辆可见、无报错。
- **当前 8080 演示状态**：`1.0.0.8` 控件版、`Visu_Gear3D` 页面、`GVL_Twin` 87 变量，11 车绕圈运行中；截图间隔 2.5s 车位置变化、切轨进度 0.997→0.762。

## 2026-12-25 齿轮线 11 车导出与 Win x64 WebVisu 验收

- 用户要求把「齿轮线 3D 演示区」的 **11 辆齿轮车 · 双直轨往返** 方案（`SingleModeLineView.vue` 的内置单模线）作为 PLC WebVisu 导出验收对象：两段 7240mm 长轨 + 两端端头切轨（470mm/250mm 行程）构成 15420mm 闭环，10 个工位 W01–W10，11 辆 `rgv-pin-rack`。包括切轨横移、RFID 卡号（UDINT 32 位）、工位加工状态；每辆车/每个工位的板点击弹出、30 秒自动消失（timed 30s），只有两个切轨状态牌为常驻（always）。
- 新增 `createGearLineExport({name, version})`（`web/src/codesys/exportModel.js`）：87 个语义变量（11×routePositionMm/currentRfid/state/progress/cargo、4 段切轨 animationProgress/position/state、10 工位 state/value），23 块板（21 timed 30s + 2 always），47 条板引用。运行入口 `runtimeEntry.js` 对 `model.scene.gearLine` 使用 `createGearLineTrack` 搭建轨道、`buildRouteFromMap` 建闭环 route，车辆固定车头朝向 π/2、按 `routePositionMm` + 切轨 `animationProgress` 插值（jump 在 s=7475/15185）。`currentRfid` 的原始 UDINT 数值存 `rawRfid`，`values` 里存 8 位大写十六进制供信息板显示；`tagMap` 匹配按 32 位数值（兼容标记 ID 为 0001/2C00010D 等不同写法）。
- **Win x64 实测通过**：CODESYS SP22 Patch 6 工程（自制 `GVL_Twin` + 仿真 `PLC_PRG` 驱动 11 车/2 切轨/10 工位）经 `export.win_online` 登录本机 Control Win x64（Gateway-1 localhost:1217 / 0301.3000.D7BF），下载并 start 运行；浏览器打开 http://127.0.0.1:8080/webvisu.htm 截图确认 11 辆齿轮车在双直轨+端头切轨上随 PLC 变量移动、10 个工位标签、2 个切轨常驻状态牌实时显示「载车横移中」和进度值，间隔 2.5s 画面有变化，控制台无报错。
- **导出控件格式关键点（踩坑记录，已固化进导出器）**：① 标准 XML 节点 ID 1–5 保留给 `m_StaticPosition/m_StaticCenter/m_pAbsoluteAnimation/m_pStateVariables/InputConfiguration(PropertyType=0)`，自定义属性用 0 和 6..N+5；② `ViewerRuntime.js` 必须带 `window.process = window.process || {env:{}}` 兜底并在 Vite define 替换 `process.env`（否则 CODESYS 沙箱报 `ReferenceError: process is not defined`，整个运行时挂掉）；③ 安装 `InstallHtml5Control('System', xml)` 对同 Company+Name 已存在版本**不覆盖**，每次导出需用新版本号（`nextControlVersion()` 按日期生成或调用方传 `version`），或先 `UninstallHtml5Control('System', company, name, version)`；④ `visu.build` 的 complex 属性绑定可走 `pairs`，无窗 MCP 下插入 HTML5 控件需反射构造 `VisualElemEditorContext`；⑤ WebVisu HTML5 控件从 PLC 拉 `Application.nativeelements.json`（含 `wrapper` 类名和 `js` 列表），经 `viewerruntimeN.js`/`elementwrapperN.js` 通过 blob URL 注入 iframe。
- **性能优化（WebVisu 内）**：`values` 改为普通 Map 去掉 Vue 响应式开销；`setValue` 对相同值直接 return（PLC 每周期推全量变量）；`SignLayer.update` 节流至 ~10fps；`renderer.setPixelRatio(1)` 且关闭阴影贴图。实测 11 车场景 `setValue` 平均 0.07ms/最大 0.5ms。此前的「卡顿」主要来自 11 车 + 齿条几何在无独立显卡的浏览器里光栅化；「穿模」来自测试用 1600mm/s 高速在 50ms 扫描下整数跳步跨切轨，改用 420mm/s 后消失。
- 测试：`web/tests/codesys-export.test.mjs` 6/6 通过（双线 5 项 + 齿轮线 11 车导出项）。齿轮线导出 ZIP（`RGV_GearLine11_WebVisu.zip`）含 `1.0.0.5` 控件、变量表、ST 声明、场景快照。当前 CODESYS 工程 `RGV_WebVisu_ExportTest/win_route/RGV_WebVisu_Demo.project` 的 8080 页面即为该 11 车演示（`Visu_Gear3D`）。

## 2026-12-25 通用导出：新增车型 / 线体 / 背负机构都能导出

- 目标：用户导入/新增任何小车、线体（轨道模块）、背负机构（负载）后，点地图编辑的「导出 PLC Web 前端」按钮，生成的 WebVisu 包必须能直接用。本轮按「导出模型 → 浏览器运行时实例化」逐类验证。
- **标准地图样例回归（6 个导出模型，全部通过）**：two-lines（2 车 32 变量）、单线/双线对比示例（2 个设计，21/19 模块，曲线+旋转切轨+平移切轨）、DEMO-03（3 车，含 lift 提升切轨 H1 + rot90 旋转切轨 R1）、双面标识、双线四车（4 车 47 变量）。浏览器 harness（`E:/AI/Codesys/RGV_WebVisu_ExportTest/harness/`，端口 5393）实例化结果均为 `visible == vehicles, errs == 0, svErrs == 0`。覆盖模块：straight / curve-left/right / rotation-left/right / translation / lift / rot90_single / end-transfer；dual-transfer 单独替换会令线路 route 为 null（平台几何校验拒绝，非导出缺陷）。
- **背负机构（设备设计器导入的 STEP/JSON 模型，`document.equipment.items[kind=load]`）**：`exportModel` 之前完全忽略 `equipment`。现在导出 `scene.payloads.defs`（含 `doc` = 设备设计器模型：parts base64 顶点/索引、joints、installation），把 joints 转成挂载目标的语义变量（如 `mount:["RGV-01","rgv-dual","deck","top","load-0010ab008001"]/axis1`、`/axis2`，LREAL）；运行时 `runtimeEntry` 用平台同一份 `equipment/runtime.mjs` 的 `makePayload(doc).create({THREE, mm: MM, plate: face})` 渲染，`setValue` 调 `onField` → `onData({source:'plc', ready:true, data})` 驱动关节。实测 `lift.json`（id `load-0010ab008001`，34 parts，2 joints）在浏览器 harness：`payload=load-0010ab008001`、`joints={"axis1":30,"axis2":30}`、errs=0。
- **随平台交付的负载插件（`deploy/payloads/*.payload.js`：xyz-stage 三轴取放台、side-lift 侧挂升降双夹爪）**：运行时静态打包两个插件模块，经 `pluginHost.js` 的 `describePlugin`/`createPluginInstance` 创建，`setField` 驱动 `onData`。`exportModel` 用 `BUNDLED_PLUGIN_FIELDS` 导出插件字段（xyz-stage: axisX/axisY/axisZ/grip；side-lift: height/grip/leftReach/rightReach）。实测 xyz-stage 挂在 RGV-01 顶板：`payload=xyz-stage`、errs=0，导出变量 36 个。side-lift 需要 `rgv-side-mounted`（部件库 `lineMode:'review'`，平台暂不允许作为线路车辆，属平台约束）。
- **容错**：`createWebVisuExport` 对失效信息板模板/对象（跳过并记 warnings）、运动绑定解析失败/未知字段（跳过）、未知 driver（默认 STRING）、已移除的 custom_ 扩展字段（静态化）不再抛错；`sceneVisuals.createSceneVehicle` 新增 `rgv-suspended`、`rgv-side-mounted` 两种模型工厂。
- 测试：`web/tests/codesys-export.test.mjs` 8/8 通过（新增背负机构与 xyz-stage 插件两项）。运行时代码包 `web/public/assets/ViewerRuntime.js`（约 1.0MB，74 模块）由 `web/scripts/build-codesys-runtime.mjs` 生成。
- 尚未覆盖：用户自写、平台未登记的第三方插件（不在 `deploy/payloads` 且未在 `BUNDLED_PLUGIN_FIELDS` 的 id）目前只挂载目标不渲染模型，需要把插件模块加入打包或改为运行时注入；齿轮线单模线的导出入口仍是专门函数 `createGearLineExport`，尚未接入地图编辑器的通用导出按钮。

## 2026-12-25 采集设备档案与工程小车只读来源

- 用户要求自动上报的小车可分别认领车型，采集与工程分开，工程按需读取映射字段。详见[操作、接口和验收说明](现场设备与工程车辆映射.md)。[设备档案](../web/src/collector/DeviceProfiles.vue)按项目保存，监控、单件预览、历史和原有设备绑定保留。硬件 UUID、设备序列号、MAC 和协议车号交叉核对，报文计数器不参与认车。仅 IP 的会话使用临时档案，新增网卡与既有归属冲突时需复核。
- [工程小车管理](../web/src/twin/VehicleManager.vue)只保存可选的 `liveSource.deviceKey`。[进程内状态适配](../src/RgvCollector/Devices/VehicleSemanticProjection.cs)按设备覆盖及全局配置映射上、下行样本。仅同一运行项目读取，过期、冲突、停用或离线时隐藏读数。现场与设计型号不一致只提示，禁止自动换型、放宽轨道适配或驱动仿真。离线 WebVisu 导出移除现场来源。
- 本轮本机回环验收通过。[后端档案检查](../tests/DeviceProfiles.Tests/Program.cs) 30 项、[接口回环](../tests/device-profile-contract.mjs)、跨项目采集 6 项和 RFID 5 组通过。工程规则重新导出无内容变化，工程检查 29 项、前端全量 553 项通过。隔离生产构建及 .NET 编译通过。Edge [专项](../web/tests/device-profiles-browser.mjs) 14 项、平台 16 项通过，含重复 MAC、刷新持久化、撤销重做、390 像素窄屏、跨页面双线地图恢复、监控墙和部件库。未部署或连接现场。
- 未决与下一步依赖各型号的真实上报样本。核对硬件字段名称、车号唯一性、是否可见多张网卡、RFID 方向及速度单位。只有协议车号时无法分辨换车复用车号。普通方案移入另一项目时应重新核对同名设备键。


## 2026-12-24 小项目 PLC 视图与大项目服务器孪生双部署定位

- 用户提出两种交付形态：小项目由 PLC 控制车辆，配套 3D 外部视图；大项目使用本平台并配置服务器承载数字孪生。两者应视为不同运行目标，共用场景/几何资产的可能性需要单独验证，不能把普通网页或 glTF/GLB 文件当作可直接安装的 PLC 可视化控件。
- 用户确认本平台新增的是面向 Web UI 的离线导出器，不接 PLC、不配置协议、不读取现场点表。交付内容为前端工程及变量表；将已编辑地图、车辆当前 RFID、工位、信息板布局/字段，以及车辆与前端动画所需变量一起导出。PLC 项目方在自己的 PLC 工程声明变量并自行映射到前端接口。
- 变量表范围覆盖每块信息板上所有可绑定变量的动态字段，以及前端动画本身需要的变量；纯静态文字、分隔线等不生成 PLC 变量。变量表定义平台侧稳定的语义变量、IEC 类型、单位、用途/显示位置及读写方向，不填写 PLC 地址、设备型号或通信驱动。信息板现有仿真字段和既有 PLC 绑定都转换为导出接口的语义槽位，由对方在 PLC 工程中自行映射。车辆运动由 PLC 项目方控制，导出的前端按绑定值显示/动画；导出器自身不发 PLC 命令。
- 用户进一步确认：所有会影响导出 3D 画面的变量都要转为中性的语义槽位，而不只是信息板字段。平台现有仿真后端和 PLC 侧分别适配同一份前端状态契约；前端只消费该契约，PLC 项目方可按表声明变量并映射，以便在平台仿真后端与 PLC 提供的数据源之间平滑切换。
- 信息板中已声明的变量字段作为变量表主来源：每个可绑定动态字段复用其稳定语义 ID 和类型，多个牌面引用同一字段时在变量表合并为一行、保留全部使用位置；前端属性与变量表引用相同 ID。当前牌面存档只有仿真 source 或设备 ID/PLC 变量名/位号，缺少独立中性变量名与 IEC 类型，需要为导出契约补齐这一层；不把现有设备地址带入导出包。牌面未覆盖但 3D 动画必需的变量另行加入同一变量表。
- 单文件交付容器可采用一个包，内含可安装的 CODESYS WebVisu HTML5 控件工程、场景数据和变量表；目标仍需在 SP22 WebVisu 验证。独立 RGVTrack POC 可参考控件包装结构，其固定 28 米示例环线必须改为导出工程数据。CODESYS 官方 HTML5 控件开发文档作为实现参考；本平台不因此变成 PLC 接入系统。
- 用户澄清此前所称 App ID 是小车当前 RFID 卡号；源码车辆运行属性注册表已有 `tag`（当前 RFID）字段。导出变量表按每辆车提供对应语义变量，不把它误当项目标识。
- 源码盘点：方案文档含地图实例、线路/车型、车辆关联、工位与信息板模板/绑定。信息板绑定可保存仿真字段引用，也可保存当前采集设备 ID、变量名和位号；导出须保留牌面变量语义与控件关联，但清除设备专属地址，生成供对方映射的变量槽位。当前运动字段注册表记录驱动类别及单位，未统一声明 IEC 类型；导出契约需要明确每个变量的类型、方向、单位和用途。
- 当前未确定变量表文件格式、稳定变量命名和方向字段细节，也未在本轮重跑 CODESYS 编译。下一步定义覆盖全部信息板动态字段及动画输入的导出变量契约，再用一个已编辑工程产出前端工程与变量表并在 SP22 WebVisu 验收。


## 2026-12-24 地图直轨中段插入平移切轨

- 按用户确认的方式，选中平移切轨工具后点击直轨中段，会先计算并预览拆分方案，再一次性提交。原直轨前后段分别接至切轨 A 线，B 线两个端口保持空闲。插入失败时不改地图，并提示调整切轨长度或位置。
- 插入校验保留原轨两端连接、T 接点、工位和附件的世界位置。切轨范围内存在工位或 T 接点、拆分段低于 200 mm、直轨带坡度，或 B 线会意外吸附其它轨道时拒绝操作。地图格式与仿真行为不变，撤销和重做可恢复整次插入。
- Edge 回环验收 6/6：过长切轨拒绝且地图不变；预览显示 A 线接通、B 线留空；插入新增两个空闲端口；撤销与重做均恢复预期，无浏览器异常或控制台错误。前端全量测试 528/528、工程规范检查 29/29，隔离生产构建成功。测试只在本地静态地图与回环 stub 运行，没有向真实设备发送指令。


## 2026-12-24 修复一键部署启动闪退并替换 1.0.4 发行包

- 用户实测双击 `一键部署远程升级.cmd` 后闪退。复现确认 Windows PowerShell 5.1 将无 BOM 的中文 `.ps1` 按系统代码页解析，在启动时产生语法错误；旧 `.cmd` 在 GBK 控制台无法可靠传递中文脚本路径。已为部署 `.ps1` 加 UTF-8 BOM，`.cmd` 先切 UTF-8 代码页，并用绝对路径调用系统自带的 Windows PowerShell 5.1。
- 修复了提权失败提示被 `exit` 绕过而不显示的问题；检测到 `-Elevated` 但无管理员权限时明确中止。安装、监听、防火墙、证书或服务逻辑未改。升级中心和平台网页不受此启动层修复影响。
- `tests/remote-deployment.mjs` 8/8 通过：包括 GBK cmd 传入中文路径、Windows PowerShell 5.1 解析、错误码与启动拦截。Windows PowerShell 5.1 交互式复现能继续到提权请求；当前会话无管理员权限，未继续注册或修改任何服务/防火墙。本地完整 ZIP 已只替换两个启动文件、重打包并经 Windows ZIP 解压与 `tests/verify-full-release.ps1` 校验（101 项、原 `.rgvupdate` 签名与内容不变）。本地 ZIP SHA-256：`79a8becdd86e6ca0091b69a4d329091dc846677cac7b24e9ffd679656346b827`。用户确认替换现有 1.0.4：已将 GitHub Release v1.0.4 的完整 ZIP 及其 `.sha256` 附件替换为上述哈希，远端 ZIP 大小 `173619891` 字节及附件摘要一致，公开下载校验文本与本地一致；`.rgvupdate`、独立升级器和其余两个校验文件未动。v1.0.4 保持公开、非预发布，标签与版本未变。替换已公开下载包，下载缓存可能短暂保留旧文件，不能以版本号区分两批包，应核对 SHA-256。未创建提交。
## 2026-12-24 系统升级页内置首次部署 SOP 引导（本机已升 1.0.5）

- 用户反馈远程升级首次部署学习成本高，希望在「系统升级」（`#/upgrade`）检测到未配置升级中心时直接展示 SOP 引导页。已实现：当 `/api/system/update-center` 返回 `configured:false` 时，状态卡下方直接展开 4 步纵向 SOP（标注「笔记本 / 工程电脑」操作位置、参数准备进度、与真实部署状态分离的检查按钮）；已配置页面也保留「首次部署 SOP / 其他电脑授权说明」折叠入口。保留了原有“尚未配置升级中心”标题和唯一“重新检查”按钮，兼容 `tests/update-center.mjs` 断言。
- SOP 四项降门槛能力：①自动列出工程电脑私网 IPv4，提示固定目录与完整 ZIP；②提供几 KB 的「笔记本证书工具」下载（自含 PowerShell 5.1 BOM 脚本，生成非导出证书并把 64 位 SHA-256 指纹写入 `client-fingerprint.txt`），网页可直接粘贴指纹并自动清洗分隔符；③按来源自动识别笔记本 IP（回环访问时不误填 127.0.0.1，改用当前私有主机名或留空），一键生成预填参数的定制部署 ZIP（ASCII 文件名 `setup-remote-upgrade.cmd` + BOM `.ps1`），脚本自提权、自动修正私有 ACL（根目录关继承、子项单独重置，避免 icacls 对根 `/reset` 重引 Authenticated Users 写权限的坑）、正常停旧免安装进程、备份并配置监听、注册/复用采集服务与防火墙、支持断点续装升级中心；④指引导入 `server.cer` 并一键检查入口。参数存本浏览器 localStorage，纯只读下载接口不在服务端执行任何安装动作。
- 后端在 `src/RgvCollector/Api/UpdateCenterSetupPackage.cs` 与 `UpdateCenterApi.cs` 新增 `/api/system/update-center/setup-info`、`laptop-cert-tool`、`setup-script`（POST 严格校验私网 IP、本机已分配 IP、姓名、64 位指纹、端口不冲突、≤16KB 请求，拒绝注入字符）；原 `/api/system/update-center` 返回字段完全未变。前端新增 `UpgradeSetupGuide.vue` 与 `platform/upgradeSop.js`（单测 `web/tests/upgrade-sop.test.mjs` 4/4 通过）。顺带修复 `deploy/offline-release.ps1` 与 `deploy/generate-client-cert.ps1` 无 BOM 导致 PowerShell 5.1 中文乱码/解析失败的问题（`tests/remote-deployment.mjs` 9/9 通过）。
- 验证与交付：`tests/upgrade-sop-api.mjs`（隔离临时端口 + 假目录非提权拦截 + Edge 桌面/390px 下载交互，0 页面错误）全部通过；桌面与移动端截图人工检查无横向溢出或遮挡。本机已用原 DPAPI 密钥（指纹 `b05bab6b...`）签发 1.0.5 full 包并通过 `tests/verify-full-release.ps1`（101 项 ZIP 与 RSA-PSS 86 项签名）。本机实例已通过 `https://192.168.2.165:30122/` 真实 HTTPS 接口从 1.0.4 升级到 1.0.5（升级状态 `succeeded`，`/api/status` 确认 v1.0.5、Windows 服务、TCP 监听正常）。1.0.5 本机 SHA-256：`.rgvupdate` `ee871cda7b0b8f5baaae52a1dff244fc07b4f13a7782c042272bdca675954ca3`，ZIP `4edd5fe1b3511a8b03dea96cebf713ef243b3ccbb109da771ffef37d27618313`，独立升级器 `7e8d87e97bacbb4ac308fff1e0d09905b5129562d097c462dbfbc357fdd36e2c`。GitHub 远程发布暂未发布 1.0.5（远程 v1.0.4 仍是仅修闪退的完整 ZIP，不含 SOP 后端接口），代码改动未提交 Git。
## 2026-12-24 本机完成提权部署验收

- 用户确认在本机完成管理员提权部署。安装目录 `C:\RgvCollector`（仅管理员和 SYSTEM 完全控制写入），使用本地已替换的 1.0.4 完整包，复制了原免安装实例 `E:\百度云\RgvCollector-1.0.3-full-win-x64\...` 的 `data` 与自定义 `config`，原 1.0.3 目录保留未删。原 1.0.3 进程通过 `Local\RgvCollector.Stop.<pid>` 正常退出。
- 已注册并启动 `RgvCollector`（自动启动，运行 `C:\RgvCollector\RgvCollector.exe`）与 `RgvCollector.Updates`（自动启动，HTTPS `192.168.2.165:30122`）两个 Windows 服务。Web 管理页 `http://127.0.0.1:30120/` 与 `http://192.168.2.165:30120/` 均返回 200；小车 TCP `0.0.0.0:30121` 监听正常；`/api/status` 确认 1.0.4、`isWindowsService=true`、TCP 监听无回退。
- 已在当前用户 `ADMIN\Admin` 证书库生成 `CN=RGV Update Admin` 客户端证书（SHA-256 指纹 `F4F0E74FDDC688DA83BEFEDF97B11D150F84676CE76A8C5CEAA803D1AC06A985`），升级中心白名单 IP 为本机 WLAN IP `192.168.2.165`（即本机同时作为管理端；若改用另一台笔记本管理，需按流程在笔记本签发证书并把其指纹/IP 加入 `C:\RgvCollector\update-center\settings.json` 与防火墙规则）。服务端证书已加入当前用户 `CurrentUser\Root`，SHA-256 为 `9268E8A2BF3F44A20AADC9FA29201A53F39C81196C3E4772ABCE764AB2BEFC5F`。带客户端证书访问 `https://192.168.2.165:30122/` 返回 HTTP 200。
- 现场安装发现：若用 `icacls <根目录> /reset` 会重新启用根目录对父目录（如 `C:\`）的继承，重新引入 Authenticated Users 的写权限，从而触发 `update-center.ps1` 的“私有目录仅管理员/SYSTEM 可写”拒绝。正确做法是在根目录关闭继承、只保留 SYSTEM 与 Administrators，再仅对 `<根目录>\*` 子项 `/reset`。本机还给 Authenticated Users 补了只读执行权限（`(OI)(CI)RX`），符合升级中心的 ACL 规则且允许非提权读取 `server.cer` 和运行 `-Action Inspect`。
## 2026-12-24 局域网远程升级中心

- 用户决定让管理员以后可在笔记本浏览器经局域网给工程电脑升级。已新增独立 RgvUpdateService Windows 服务，与采集服务分开运行，复用 RgvUpdater 签名验证、事务备份、数据库兼容迁移、重启、健康检查、回退和中断恢复。采集服务重启期间，HTTPS 升级页面仍能显示状态。
- 在公共设置增加系统升级入口。首次完整发布包单独附带升级中心程序、一次性本机安装脚本和管理员手册。常规 .rgvupdate 只更新带签名的主程序与网页，不覆盖升级服务、证书或客户设置。首次启用需要本机一次性启动采集 Windows 服务、设置固定私网 IP、安装独立中心并授权笔记本证书。之后在浏览器上传签名包。
- 升级服务将服务器私钥保存在 Windows 证书库，并按管理员名单、客户端证书 SHA-256 和固定来源 IP 执行双向 HTTPS 认证。上传有容量限制，验签和所有文件哈希在预览确认前校验；确认票据单次使用、绑定操作人、十分钟后过期。每次记录原子持久化，浏览器离线或关闭时，已接受的任务仍继续运行。
- 自动恢复范围限定在已验签的程序备份与网页，不自动恢复客户 SQLite、配置或新增数据。服务启动还会将上一次中断记录标为可恢复。系统升级入口的浏览器测试覆盖主页面跳转、双向证书、无证书拒绝、独立操作人确认、预检与取消、不同宽度、坏包拒绝、真实签名完整升级、升级与回退保留项目以及中断恢复。
- 验证成功：生产前端构建、升级中心 win-x64 单文件发布、工程规范 29/29、现有前端测试 524/524。升级中心隔离集成与无头 Edge 检查全部通过，使用 1.0.1/1.0.2 既有签名包和独立临时端口。未安装或卸载真实 Windows 服务，未添加防火墙规则，未操作客户或现场设备。真实 Windows 服务账户及某现场的固定 IP、端口、防火墙均待部署电脑验收。
- 1.0.3 已使用原发布密钥签发到本地 release/。首次部署 ZIP 含 96 项，其中 update-center/ 包含独立服务、安装脚本和手册。常规升级包的签名清单与发行记录一致，程序和网页 86/86 项验签及哈希校验通过。已有 1.0.2 现场首次启用远程升级时，先按[迁移说明](远程升级中心.md)升级主程序，再从 ZIP 单独复制 update-center/ 并注册服务。
- 本次发行文件已在隔离回环环境通过 1.0.2 → 1.0.3 HTTPS 完整升级、重启、TCP 监听、项目保留、回退和中断恢复。Edge 检查覆盖入口、上传、确认提示、取消和手机宽度。离线扩展测试还覆盖旧版迁移、网页热更新与回退保持 PID、失败恢复和后端增量更新。实际 Windows 服务账户、跨机访问与防火墙仍待现场验收。
- 1.0.3 交付物 SHA-256（文件名前缀 RgvCollector-1.0.3-full-win-x64）
  - .rgvupdate　c82d88ed5e1669ee230c1f68947704e6f9c4fc248288d028b6b48c0aa06ff609
  - .zip　4af227b586a1940421133eeb5dcedfed5ceaa491aad726788fe9313e64b45e01
  - -updater.exe　e096f75ae49bfa1d9225899e580ea4a53714f98c82777a632e4e0d883f7c78c8
- 现场下一步是安装并登记管理员证书，核对指纹后从已授权的笔记本访问。脚本生成的证书有效期一年，到期前由现场管理员更换。


## 2026-12-24 一键部署远程升级中心与默认监听

- 用户最新确认小车 TCP 默认监听所有网卡 `0.0.0.0`，Web 管理页面默认对私有 IPv4 局域网开放，远程升级由独立 HTTPS 服务提供。Web 通过自动绑定 loopback 与启动时所有私有 IPv4 地址实现内网访问。Web 当前没有登录认证，同一可信局域网设备可以查看和修改配置。升级中心按指定工程电脑私网 IP 监听，只接受登记笔记本 IP 和当前 Windows 用户的非导出客户端证书。
- 新增完整包的一键向导入口。笔记本使用 `generate-client-cert.cmd` 创建本机证书；工程电脑双击「一键部署远程升级.cmd」，向导自动提权、验证固定部署目录与服务归属，收集双方固定 IP、管理员名和证书指纹，备份并设置 Web/TCP 地址，注册采集与升级服务。Web 与 TCP 入站防火墙限制到 Private/Domain 配置及本地子网；升级中心额外限定登记的笔记本 IP。公共网络不开放。
- 向导保留手动 PowerShell 安装路径。私钥继续留在笔记本原 Windows 用户证书库，安装后需要人工核对工程电脑生成的 server.cer 指纹并导入公开证书。跨子网小车或公共网络策略须由现场 IT 明确处理。已有 1.0.3 安装包不变，一键工具只会进入后续新完整包，不能当作旧 ZIP 已包含的新文件。
- 验证：部署与证书脚本通过 Windows PowerShell 语法解析，`tests/remote-deployment.mjs` 4/4，前端 528/528，工程规范 29/29，采集器构建 0 警告、0 错误。没有在客户电脑注册服务、创建防火墙规则或重启采集。需生成新版完整包时，须另行授权使用发布密钥。

- 用户随后更正 Web 默认范围：也应允许内网设备访问。源码默认改为 Web `allowLan=true` 并自动绑定所有私有 IPv4 地址，一键向导同步开启 Web 入站规则。完整 ZIP 的验证仍限制 Web 和 TCP 到 Private/Domain 本地子网。无认证风险已加入启动向导和说明书提示。当前 1.0.3 包保持不变，新默认值与部署工具需后续完整包交付，未使用发布密钥签发。

- 用户希望获得一份可直接给笔记本管理员照做的配置引导。新增根目录发行文件[笔记本远程升级配置指南](../deploy/笔记本远程升级配置指南.txt)，覆盖客户端证书生成、固定私网 IP 登记、工程电脑一次性部署、服务端证书指纹核验与信任、浏览器上传签名包、网络排障和安全提示。完整发行构建将其放入 ZIP 根目录，全量发行验证要求存在该文件。签名密钥在 LocalAppData 的发布密钥目录找到，并确认能使用项目原公钥验证签名。

- 1.0.4 完整发行包已签发并验证。ZIP 共 101 项，含一键部署入口和笔记本配置指南；`.rgvupdate` 含 86/86 项签名程序文件。SHA-256：`.rgvupdate` `71215e7b50931cafcf3175668e8dd8c320b007df38045d5d6a83ef6970995c78`，ZIP `0f38c5f31cb17224edae807283d74493ee68850453c04e70b20077975e458644`，独立升级器 `e2b1f4cc536e7237773dde829e8abe976531ccd542217f98cb04190ff2bd51cb`。发行校验确认签名、哈希、版本、默认监听及 101 项 ZIP 清单一致。远程升级中心隔离集成测试通过 1.0.3 → 1.0.4、项目保留、回退和中断恢复。离线升级测试通过 1.0.0 → 1.0.4、旧项目与配置保留、损坏包拒绝和回退。临时端口升级预演成功。`tests/remote-deployment.mjs` 6/6 通过，前端全量 528/528、工程规范 29/29。GitHub Release [v1.0.4](https://github.com/1695887044/ZT/releases/tag/v1.0.4) 已公开并设为 Latest，6 个附件的远程 SHA-256 与本机文件一致。


## 2026-12-24 移除虚拟小车模块

- 用户决定不再需要采集区的虚拟小车功能。已移除虚拟小车导航、页面与配置弹窗、配置 API、TCP 运行服务，以及随该模块提供的三车差异化演示服务和接口。网络助手与手动报文发送保留。
- 默认协议配置中的三套演示协议和默认设备绑定已清理，部署说明和背板负载插件开发指南同步更新。旧变更记录与验收归档保留为历史资料，当前源码、默认配置和现行操作文档不再依赖该功能。已有运行目录中的旧配置文件未删除；旧发布目录 `dist/RgvCollector` 与 `tmp/lan-20261223-113305/source` 快照也保留，未覆盖或部署。
- `dotnet build src/RgvCollector/RgvCollector.csproj --no-restore` 与 Release 构建均成功，0 警告、0 错误。`web` 下 `npm.cmd run build` 成功，工程规范检查通过；构建时 OCCT 依赖仍提示浏览器端 `path` 和 `crypto` externalized 警告，不影响产物生成。当前源码、默认配置、部署说明和现行操作文档没有虚拟小车实现或 API 引用，生成资源中无虚拟小车页面文件。
- 测试不再调用已移除的差异化演示 API。项目隔离测试使用手动报文发送，`tests/project-collection.mjs` 6/6 通过；浏览器平台测试用临时 TCP 测试帧，`web/tests/platform-browser.mjs` 16/16 通过且无浏览器异常，并核对导航不显示虚拟小车入口。测试导航选择器同步到当前分组菜单和地图示例入口。
- 按用户随后要求已部署本机预览包至 `dist/RgvCollector-latest`，使用独立 Home `dist/RgvCollector-latest-home`。Web 仅监听 `127.0.0.1:8080`，TCP 仅监听 `127.0.0.1:30121`，PLC 未启用。`/api/status` 返回 200，前端入口为 `assets/index-BWNg_Qms.js`；已在浏览器打开 `http://127.0.0.1:8080/#/projects`。原 `dist/RgvCollector` 及其现场/历史配置未改动，历史源码快照保留。新包为 framework-dependent，运行机需安装 .NET 9。
- 按用户要求生成生产电脑离线完整更新包 `release/RgvCollector-1.0.2-full-win-x64.rgvupdate`，对应首次安装 ZIP 和独立升级器均已生成。三份 `.sha256` 均与文件实际 SHA-256 一致。升级包指纹与 1.0.1 发布公钥一致。工程规范检查 29/29，签发记录 84/84；升级器只读预演以干净 1.0.1 发行目录为基线通过，显示完整升级至 1.0.2，说明为移除虚拟小车模块并保留网络助手与手动报文发送。完整升级会停采集，已停机实例更新后保持停机，现场须在维护窗口检查后启动。ZIP 含 91 项，默认 Web/TCP 均只监听本机，PLC 默认关闭。未操作生产电脑或真实设备。


## 2026-12-23 地图横移切轨 Tab 换侧

- 用户截图为 m15 端头单条切轨，活动轨 470 mm。旧版 Tab 只循环固定弯轨和旋转切轨的 A/B，横移切轨按键无效果。现由 trackRegistry 的 sidePairs 定义端头 1/2 号位、平移同端 A/B 线和双轨同一主干或支轨前后端的接入对应关系。保持轨距、实体轨和默认停车位。预览端口和虚线仅用于画布提示，Tab 从实际预览接入口换侧，点击落轨，移开或 Esc 后恢复原选口策略。
- 已接入的横移切轨选中后，在画布上按 Tab 或点「切轨换侧」可直接调整。校验全部配对，保护已有接缝、其他空闲口和 T 口。换侧整体撤销，附件跟随所属实体轨。没有增加碰撞检测或改变三维运行、监控、单件预览及地图格式。固定弯轨、旋转切轨保留各自单入口 A/B。用户提出统一符号变量，变量与接入口的划分仍在讨论，未合并底层型号。
- 工程导出复核无差异，工程检查 26/26。共享源码同步车型变更阶段全量 482/484，失败在顶装负载清理与侧挂预览件校验。以本机地图版本为基础单独合入换侧，构建通过，全量 484/484，Edge [换侧验收](code-changes/assets/2026-12-23-map-workspace/transfer/review/browser.json)和 [5174 复测](code-changes/assets/2026-12-23-map-workspace/transfer/live-5174/browser.json)均为 32/32。30010、30120、5174 已核对 index-y1XYaQeP.js 和 DemoView-CqS8D7XZ.js。保留旧资源，未重启服务，未写入项目或连接设备。下次合并其他开发分支后复跑 node tests/map-fleet-browser.mjs --transfer。

## 2026-12-23 RFID 双按钮巡线 · 3D 点位微调

- 按用户最新反馈，停车生成的轨段需要用项目 3D 规格，卡距在模型上直接调整。新增 [离线单文件](../output/读写卡方案/RFID巡线建图3D仿真.html) 和[操作示例](../output/读写卡方案/3D巡线建图使用说明.md)。原仿真、监控、单件预览与正式工程注册表保留。左侧只留前进、停车，每次前进选轨，确认后模拟采集，有位移即成段。示例 E01–E03 可先试调，首次确认前进后从 S01 开始。未接实车、TCP 或 PLC。
- 源码在 `web/previews/rfid-survey-3d/`。复用 trackRegistry 的位姿、端口、实体路径以及原有摩擦板模型和附件工厂。直轨按示例恒速 300 mm/s 估算，固定弯轨 R300、两端各 220 mm，旋转切轨 A/B 分别按所选路径接续。固定件提前停车保留整件与已采里程。右腹板 RFID 和顶槽 Mark 为预览布置。支持弯轨沿程拖动、同类或混合间距、相邻段量距、整段等距分布、改长、恢复、撤销和重做。v4 草稿保留原始与修正值，禁止直接导入工程。
- 伺服三向仅作单件预览，梯形三位置仅示意。未确定的端口、超出标准范围的短段和未采完的连接均待复核。走向选择不替代到位。下一步需核对现场轨型表、板型、安装侧、尺寸、里程来源及 PLC 到位反馈。简版只顺接，各出口补采归并仍保留在旧版。正式接入待用户确认。
- 在根目录执行 `node web/previews/rfid-survey-3d/build.mjs` 重建单页。模型测试 `node --test tests/rfid-survey-3d.test.mjs` 18/18 通过，Edge `tests/rfid-survey-3d-browser.mjs` 通过实际拖动、输入、三类切轨、手动与自动停车、草稿回读、9 种宽度、零网络请求与无前端错误。见[停车后微调](../output/读写卡方案/3D停车生成轨段.png)和[旋转切轨](../output/读写卡方案/3D旋转切轨.png)。web 下工程导出 7 个文件 SHA-256 一致，工程检查 26/26 通过。

## 2026-12-23 直轨分段放置与闭环改长

- 旧版在 1196 mm 缺口输入 300 mm 后仍铺满。二维直轨现默认「按指定长度」，主动选「自动补齐缺口」才按相向同轴端口补齐，无匹配时不落轨。成功后恢复手输长度，同线同驱动撤销、重做也保留输入。闭环改长遇到联动冲突时显示目标长度，按画布方向选固定端，取消保持原连接。保留附件校验和原有几何规则。
- 默认地图移除 m1 后，实测 300 mm 直轨、旋转切轨 B 公共口接入、自动补齐 191 mm，剩 m21:b 分支口。手输下限仍是 200 mm。横向反装与纵向四种固定端均核对断开位置、取消和撤销。见[分段验收](code-changes/assets/2026-12-23-map-workspace/segments/browser.json)和[闭环改长](code-changes/assets/2026-12-23-map-workspace/segments/horizontal.png)。
- 前端 480/480，工程 26/26，导出哈希无变化，Edge 工作区 72/72。30010、30120、5174 均返回 index-DoGPlMY8.js，分别在独立 Edge 会话通过 24 项分段检查。[检查包](../release/RgvCollector-segments-20261223-2155-win-x64.zip)沿用上版后端，核验 82 个文件。未重启后端、未写入用户项目或连接现场。用户实际地图尺寸待按草稿确认，示例长度不代填。

## 2026-12-23 地图新版打包与本机验收

- 用户确认收起二维独立工位操作。已移除 P/A/B 控件、偏移输入、标记和图例。旧图保留定位与几何校验，旧工位关联的信息牌可在「方案配置 → 信息牌设计」继续编辑，删轨仍提示影响。没有自动迁移旧工位或改变仿真动作。方案配置下小车管理、信息牌设计、车身标识现可分别直达，小车列表保留快捷入口。
- [本机检查包](../release/RgvCollector-map-20261223-2026-win-x64.zip)解压核对 82 个文件。前端 480/480，工程检查 26/26，导出未变，Edge 工作区 72/72。新版后端从 web/.build-tmp/map-live-20261223-2026/host 启动，独立 local-test 数据，回环 Web 30120 和 TCP 30121。原预览后端未重启，保留 .local/rgv-preview。30010 和 5174 同步网页，三入口实测均加载 index-DA-bd3Xf.js，均可放轨、打开信息牌与标识编辑器。见[新服务截图](code-changes/assets/2026-12-23-map-workspace/local/map-30120.png)。未连接现场设备。下一步由用户核对界面，旧项目没有迁入独立测试库。

## 2026-12-23 RFID 巡线建图现场流程

- 用户确认预留位未使用时的流程。现场写卡后从起点低速巡线，走完当前支轨或直轨停车，手动添加前方轨型。弯轨选左或右，继续行驶并在驶出时结束该段。旋转切轨先选设备类型，再选本次左转或直行，驶出后停车记录出口。详见[现场操作流程](RFID巡线建图操作流程.md)。
- UID 用区域类型、预留、区域号、工位号四个两位字段。弯轨前为密集卡，普通通行直轨可稀疏布卡。Mark 为工位光电。切轨机械位置有 PLC 反馈时可读，没有反馈时人工记录。本次出口选择不等同机械到位。保留 C 方案的标准弯轨单点和起止点两种采集。
- 本轮仅更新方案。待核对读卡距离和现场轨型匹配表后，再设计采集页面及地图草稿复核。既有监控、读写卡、仿真和单件预览保持原样。

## 2026-12-23 地图编辑分组与二维轨道线宽

- 工程区侧栏将小车管理和信息牌设计归入「方案配置」，与地图编辑分开。地图支持专注、删除、撤销和重做，以及符合条件的摩擦板直轨等长对齐与闭合。保留监控、单件预览和仿真入口。
- 依据用户反馈将二维轨道改为较细的示意线。14% 缩放时普通轨道含边框从约 19 像素降至约 10 像素，选中后约 12 像素。轨身随缩放变化，最高 12 像素。透明点击范围至少 12 像素，保留原普通轨道的点击宽度。工程尺寸、连接与三维模型保持原样。
- [桌面对齐预览](code-changes/assets/2026-12-23-map-workspace/rail-style/alignment.png)、[闭合效果](code-changes/assets/2026-12-23-map-workspace/rail-style/closed.png)与[窄屏暗色效果](code-changes/assets/2026-12-23-map-workspace/rail-style/dark-地图编辑-320.png)已复核。独立构建和前端测试 480/480 通过，工程检查 26/26，导出文件一致。Edge [地图工作区复跑](code-changes/assets/2026-12-23-map-workspace/rail-style/browser.json) 68/68，覆盖外缘外点击、放大线宽、对齐闭合和窄屏。一次运行在仿真页 390 像素宽出现横向溢出，复跑未复现，原因待查。未发布或连接现场设备。
- 用户提出由信息板替代工位。建议统一配置入口，显示用途由信息板承担。旧工位的定位、仿真和几何保护仍需兼容，是否保留行为配置与如何迁移待确认。当前保留原有工位入口和数据。

## 2026-12-23 采集区读写卡接入现有 TCP 连接

- 用户确认 R_UI 的端口可自定义，复用采集长连接。实现与试用步骤见[读写卡与交管](RFID读写卡与交管.md)。协议依据为 R_UI V2.0 说明书 §2、原工具 CartInfo、TOOL、RFIDinfo 和现场回包。原采集读循环旁路解析 F5 帧，沿已识别的原连接发送指定的 A5 命令，不新增生产监听。采集页签与本地模拟分离，3D 演示及离线原型保留纯前端仿真。
- 后端按运行项目、连接编号和心跳车号校验。支持 09 读卡及停读、0A 逆序连续写、A0 1 至 39 组写卡和 02 交管。本车及全部停车常驻，弹窗中也可操作，逐车展示请求、交管位、速度及运行反馈，解除需选车确认。
- 独立后端与前端构建通过，前端 472/472，原项目采集联调 6 项通过。[回环测试](../tests/rfid-collection.mjs)覆盖旧协议并行采集、半包粘包、坏 CRC、写卡防重复、交管、掉线重连和项目切换。Edge 验证写卡弹窗停车、心跳过期、读卡导出与窄屏。另由[本机双车联调](../output/读写卡方案/双车联调/启动本机联调.cmd)验证 8 张读取、两组写入回显、逐车反馈和勾选两台解除。仅使用本机回环地址，未修改现场配置或部署服务。
- 待现场确认写卡状态字与车号重叠、任务结束判据、交管对读写的影响和解除后是否续行。后台不自动重试写卡，反馈待人工核实。下一步在受控现场核对实际心跳格式、速度及安全停车措施，再验证标签回读。交管不能替代硬件急停。

## 2026-12-23 离线升级与签名插件交付

- 用户确定采用 C 方案。平台统一核心、客户独立扩展、项目独立配置，开发环境和客户现场均可完全离线，通过 U 盘交付完整包、程序增量包或网页包。新增离线升级说明 docs/离线升级.md，客户操作入口为独立 RgvUpdater.exe 和 offline-service.ps1。
- 正式交付物已由原签发账户重新构建并复制到 release，版本 1.0.1，公钥指纹 b05bab6b72dca5c5d3dbdae48e914d9cf6da633cdacdb33b42355aa093c1e0d4。完整包同时保留免安装版和 Windows 服务脚本，默认仅回环监听，PLC 关闭。客户的 config、data、payloads、raw、项目和变量绑定在升级时保留，旧独立脚本只提示审核。
- 验证依据包括工程检查 26/26、前端回归 469/469、候选包签发 73/73 项、正式旧版迁移和扩展升级 19 项、候选包插件 Edge 联调。覆盖损坏包拒绝、项目保留、网页热更新 PID 不变、失败自动恢复、历史项目数据库兼容迁移、程序回退和中断恢复。测试只连接本机回环地址，没有连接现场设备或 PLC。
- 未决项与限制。已通过 UAC 提权在独立临时部署目录完成 Windows 服务注册、启动、回环 API 健康检查和卸载，服务及注册表残留已核对清除。真实客户服务账户、现场目录权限和真实设备仍未验收。数据库只支持 v1 兼容迁移，破坏性降级需人工处理。插件同源运行，没有独立 JS 沙箱。密钥备份与轮换仍需组织安全制度确定。
- 下一步。把 release 目录中的正式包交给客户前核对 .sha256，在具备管理员权限的隔离电脑验收服务安装，再按现场维护窗口执行升级。历史直接投放独立脚本的方式已被签名插件管理替代。

## 2026-12-23 读写卡增加随时交管停车

- 用户指出需能随时停车。[离线版](../output/读写卡方案/RFID读写卡.html)和[读写卡页面](../web/src/views/RfidView.vue)的[常驻交管栏](../web/src/collector/RfidTraffic.vue)提供本车停车、全部停车和选车解除，滚动及本页弹窗期间可停车。仅限两个本页模拟车，离开页面后状态清除，无实车控制或急停能力。
- 依据 R_UI_V2.0 通信协议规格说明书 §2.6 至 §2.8、CartInfo.cs 第 361 行和 TOOL.cs 第 748 至 778 行，0x02 停车与解除的模式分别为 1 和 0，序号固定为 0，按车号分别预览。0x09 停止读卡独立保留。原工具的全车交管与解除逐车处理，本页增加按当前车停车。模拟停车中断读写并保留已完成记录，重置示例不解除交管，选车确认解除后需手动启动新任务。以上为原型交互决定，车端能否中止正在写入的任务仍待确认。
- Edge 以模拟接口验证[读卡页](../output/读写卡方案/平台读卡.png)、[写卡中断](../output/读写卡方案/交管停车.png)、[按车解除](../output/读写卡方案/解除交管.png)与手机尺寸滚动停车。独立前端构建通过，读写卡和平台会话测试 10/10。全量 466/469，demo-split 和 parts-library 中 3 项断言与当前工程区菜单和地图编辑入口不一致，未改动这些页面或测试。后续接入前须先确认心跳 CommandStop 与实际运动状态、写入完成反馈和解除后的行为，不能据本地按钮状态判断实车已停。

## 2026-12-23 采集区读写卡页签原型

- [离线交互版](../output/读写卡方案/RFID读写卡.html)与[平台视图](../web/src/views/RfidView.vue)共用实现。入口为采集区 → 运行监控 → 读写卡（`#/rfid`）。页面使用两辆样车，按车保留本页读卡、写卡记录。仅预览请求报文，不订阅现场数据或下发指令。离开页面或刷新后恢复示例。未覆盖服务、发布包、地图或 3D 资源。
- 依据本机 R_UI_V2.0 说明书及同目录 decompiled 下的 tool/tool.baml、TOOL.cs、CartInfo.cs、RFIDinfo.cs。按原界面把 09 的模式 0 用于停止读标签，0A 标为逆序连续写，A0 分组数按大于 0 且小于 40 处理。起止 UID 原样进请求，反向倒序、连续卡号和每次最多显示 256 条仅用于模拟。
- [测试](../web/tests/rfid-preview.test.mjs)含三条现场回包的 CRC、请求偏移、导出和边界。独立目录前端构建通过，前端测试 468/468。Edge 核验[平台读卡](../output/读写卡方案/平台读卡.png)、[平台写卡](../output/读写卡方案/平台写卡.png)和离线操作，平台公共接口用模拟返回，离线版无网络请求。未连接车辆。
- 下一步先评审布局和操作。若考虑实车接入，首先核实写卡错误码偏移与车号的冲突，不能按 data[6] 为 0 判定写卡成功。读卡停止行为、速度和距离单位、连续写入结束条件仍待车端验证。

## 2026-12-23 七个岗位体验评审（20261223-140804）

- [离线评审报告与 60 张截图](../output/RGV-体验评审-20261223/RGV平台-七个岗位体验评审.html)含 24 条建议。7 个智能体分批体验项目交接、地图与 RFID、监控与报文、通用设备设计器、部件与信息牌、通讯配置、3D 演示。主模型在另外两个实例复核。按发布清单核对 91 个文件，均在独立目录、回环端口和 Edge 运行，PLC 关闭，手机尺寸为模拟。未连接现场或修改功能，原包与在用服务保留，测试实例已退出。
- **待修，优先复核报告 01 至 05**　两组内置三车启停各 5 轮，各 2 轮出现同一帧计数的在线推送晚于离线推送。另一次页面停后 15 秒仍显示 3/3 在线，接口均已离线。无温度样本时派生状态显示正常。历史设备筛选未查询时清空目标已改变，测试只打开确认框后取消。通讯配置按完整名称搜索后逐字改名 ZoneA、HeatB，保存重读仅有 Z、H。1366 × 768 下在 1200 mm 摩擦直轨从 30 mm 起按 35 mm 放 32 张卡，约 6% 缩放时两次各有 31 个图标中心被其他卡覆盖，点击 555 mm 卡实际打开 730 mm 卡。
- **下一步**　建议先回归设备断开与缺样、变量改名、RFID 选择和清空历史目标，再统一安装、信息牌及通讯草稿的离开保护，区分草稿与已存方案的导出文件名。未接入设备的直播状态与有效反馈应有清楚区分。保留监控、单件预览、整批撤销与重做。未验证真实设备、实际局域网或现场安全，报告中的验收目标待落实。

## 2026-12-23 14:08 Windows x64 免安装整合版

- [下载 ZIP](../release/RgvCollector-20261223-140804-win-x64.zip) · [SHA-256](../release/RgvCollector-20261223-140804-win-x64.zip.sha256) · [91 个文件清单](code-changes/assets/pack-20261223-140804/manifest.txt)。其他会话均已空闲或未加载，按工作区源码重新[构建前端](code-changes/assets/pack-20261223-140804/build.log)和[发布后端](code-changes/assets/pack-20261223-140804/publish.log)，包含一线多车、跨线同号 RFID、批量放卡选起点、通用设备设计器及模型信息板。[复核](code-changes/assets/pack-20261223-140804/final.log)确认 294 个构建输入未变化。保留现有服务和旧包。
- 在新目录完整解压，双击 start.bat 后打开 http://127.0.0.1:30120/#/projects 。沿用本机 Web 30120、TCP 30121，内网和 PLC 采集默认关闭。使用独立数据目录，不带现场配置、已有项目和采集历史。仅前端仿真，未向设备下发指令。
- [工程检查](code-changes/assets/pack-20261223-140804/engineering.log) 25/25，[前端回归](code-changes/assets/pack-20261223-140804/regression.log) 446/446，[Edge 信息板模拟接口](code-changes/assets/pack-20261223-140804/signs.json) 23/23。[解压与重启验证](code-changes/assets/pack-20261223-140804/smoke.log)通过，核对 67 项网页资源、两个插件、项目保存及重读、监控、单件预览、设备设计器和设置页。测试进程已退出。本机防火墙规则读取权限不足，实际内网跨设备访问待在部署网络复核。迁移前先停机备份 config、data 和自定义 payloads。

## 2026-12-23 地图 3D 批量放置 RFID 由用户选起点

- 用户要求配置好规则和数量后，在轨道区域选第一张卡的位置。[批量面板](../web/src/components/map-editor/RfidBatchPanel.vue)取消默认起始里程。自动生成、逐张填写、清单导入均可点「在 3D 轨道上选起点」或直接输入毫米数。选点前清单按距首张显示。悬停[青色区域](code-changes/assets/2026-12-23-rfid-start/02a-picking.png)显示全部落点，橙色大点标记首张，点击后[预览卡号与实际里程](code-changes/assets/2026-12-23-rfid-start/02b-preview.png)。允许重选和微调，Esc 取消选点，切换路径清空原起点。「确认放置」才加入草稿并选中新批次，「应用并返回地图」后可整体撤销。
- [选点带](../web/src/components/map-editor/attachmentStage.js)随相机投影，按当前侧别和实体轨道路径向终点排卡，普通点选取到 0.1 mm，边界保留原精度。[最晚起点](../web/src/components/map-editor/rfidInstallation.js)为板型末张上限减去整批跨度，含唯一可选位置。[弯轨](code-changes/assets/2026-12-23-rfid-start/08a-curve.png)依中心线里程排列。青色表示长度范围，选定后按原有同线编号和板型规则校验占用。齿轮板两端仍留 34 mm，重叠时禁止确认。摩擦板卡片间距小于 30 mm 仍提示，不新增现场机械限制。用户未指定反向排卡，沿用向终点递增。现场间距和密集大批次性能待实图复核。监控、单件预览及原地图格式保留，仅前端仿真。
- [工程导出](code-changes/assets/2026-12-23-rfid-start/export.log)复核同期目录更新，[RFID 声明未变](code-changes/assets/2026-12-23-rfid-start/part-review.log)。[工程检查](code-changes/assets/2026-12-23-rfid-start/engineering.log) 24/24，[相关测试](code-changes/assets/2026-12-23-rfid-start/related.log) 126/126，[全量](code-changes/assets/2026-12-23-rfid-start/full.log) 439/439。[隔离构建](code-changes/assets/2026-12-23-rfid-start/build.log) 267 模块，[Edge 专项](code-changes/assets/2026-12-23-rfid-start/browser-verify.json) 53/53。本机 wwwroot 配合模拟接口复验[批量](code-changes/assets/2026-12-23-rfid-start/local/browser-verify.json) 53/53、[单件](code-changes/assets/2026-12-23-rfid-start/single/browser-verify.json) 21/21，含窄屏、B 线、弯轨、越界、取消与重选。[本机入口核对](code-changes/assets/2026-12-23-rfid-start/local-check.log)确认 5174 已有本次组件，30010 当时仍为旧网页，未重启服务或改动现场配置。

## 2026-12-23 Web 内网访问和跨设备诊断试用包

- [Windows x64 ZIP](../release/RgvCollector-LAN-20261223-113305-win-x64.zip) · [SHA-256](../release/RgvCollector-LAN-20261223-113305-win-x64.zip.sha256) · [使用说明](内网访问与诊断.md)。公共设置 → 平台设置 → 服务配置新增[内网访问开关](../web/src/components/WebAccessCard.vue)。启动仍为本机 Web 30120、TCP 30121，PLC 关闭。启用后保存并重启，保留回环和启动时可用的私有 IPv4 网卡地址。兼容原有手工监听配置。平台各项目共用，网页免登录，不自动修改防火墙、小车端口、PLC 或当前预览进程。
- [诊断接口](../src/RgvCollector/Api/WebAccessApi.cs)只读核对 Windows 防火墙当前网络配置文件及入站规则，匹配不保证可达。部署电脑发起 60 秒验证，另一台设备打开链接后由前端回执。本机自访和不匹配的网卡不计成功。未收到回执时提示检查实际端口、访客网络、AP 和有线无线隔离。没有读取路由器配置。本机读取防火墙策略返回权限不足，界面提示无法确认。下一步在用户部署网络上核对实际规则和手机到有线主机的连通性。
- [解压及重启](code-changes/assets/2026-12-23-lan-access/smoke.log)验证 [80 个文件](code-changes/assets/2026-12-23-lan-access/manifest.txt)、启动脚本、项目持久化、监控和单件预览。[实际设置页](code-changes/assets/2026-12-23-lan-access/trial-settings.png) · [浏览器验证](code-changes/assets/2026-12-23-lan-access/final-web.log) · [内存接口测试](code-changes/assets/2026-12-23-lan-access/api.log)。双网卡[扫码](code-changes/assets/2026-12-23-lan-access/access.png)、[超时](code-changes/assets/2026-12-23-lan-access/timeout.png)及移动端使用模拟数据。未在在用网络开放端口。工程检查 23/23，侧栏 32/32，项目 18/18，平台 14/14，跨项目采集 10/10。[全量回归](code-changes/assets/2026-12-23-lan-access/regression.log) 424/427，地图编辑试运行旧提示文案断言 1 项及翻转轨时序 2 项未通过。

## 2026-12-23 地图一线多车与跨线同号 RFID

- 用户确认一条线可以有多辆车，每辆车只归属一条线，允许不同线体使用相同卡号。按[线路配置](../web/src/components/track-models/lineConfig.js)保留地图 v2 单车 vehicle，多车使用 vehicles 数组，车号全图唯一。新旧车型继续按板型和驱动核对。地图编辑的「当前线路 → 设置 → 添加小车」支持增删和指定编号。改号视作换车，原车的信息牌、车身标识、装配和变量绑定清除，可整体撤销。整图替换不沿用旧图的装配或读卡来源。原图、旧版单车格式、旧离线 CAD 工具和教学模板保留。
- [工程规则及操作说明](ai-engineering/README.md)与地图、批量导入、3D 安装和 CAD 按线校验重复 RFID。RGV_LINE 的 CAR 用英文逗号分隔车号。逐车选择独立设备或变量，同一 PLC 可用不同变量。按实例读取反馈，按所属线查卡，未知卡不跨线搜索。首次定位前隐藏车辆，失效时保留上次确认位置。同线两车同一里程或活动桥归属不明确时提示冲突并等待新读卡。手动与直播面板显示轨段及本线里程。导出完整方案时保留各车独立的负载、信息牌、车身标识与变量引用。
- [试运行](../web/src/components/track-models/lineTraffic.js)使用摩擦闭环分散起车，齿轮齿条线整队往返。静态预览只列车辆，试运行才创建车模。试运行车心距按模型顶板长加 100 mm 计算，存在横移段时至少为活动段长度加 237.6 mm 轮距和 1 mm 余量。600 mm 端头切轨以车心离开中心超过 418.8 mm 为后轮离桥依据，再用 0.45 秒空载复位。过短线路提示原因，其他可用线路仍可运行。八车循环测试修正了切轨停点取余的浮点误差。按此前用户确认的原位翻转同步两条过时测试，未改翻转轨动作。
- [双线四车项目](code-changes/assets/2026-12-23-multi-cars/two-lines-four-cars.project.json)和[地图](code-changes/assets/2026-12-23-multi-cars/two-lines-four-cars.map.json)在双线教学图基础上添加仿真车和卡点，不含现场地址。模拟四台设备及手动调试一致。[RGV-01 和 RGV-02 同读 2C00010D](code-changes/assets/2026-12-23-multi-cars/local/live.png)，分别在 L01-U1 的 2500 mm、L02-U1 的 1700 mm，其余两车分别在 9150、3200 mm。试运行可查看[独立装配](code-changes/assets/2026-12-23-multi-cars/fleet-run.png)和[窄屏](code-changes/assets/2026-12-23-multi-cars/fleet-mobile.png)。
- 已运行工程导出并核对差异。线路规则、工程识图 Schema 更新，同期目录含布局、图纸和负载物料分组修改，部件 Schema 与原双线教学样例内容不变。[工程校验](code-changes/assets/2026-12-23-multi-cars/check.log) 24/24，[全量回归](code-changes/assets/2026-12-23-multi-cars/all.log) 439/439，[隔离构建](code-changes/assets/2026-12-23-multi-cars/build.log) 267 模块。增量更新本机 5174 前端，保留原静态资源。Edge 模拟接口完成[编辑器](code-changes/assets/2026-12-23-multi-cars/editor/browser.json) 18/18、[试运行](code-changes/assets/2026-12-23-multi-cars/fleet-browser.json) 15/15、[本机入口端到端](code-changes/assets/2026-12-23-multi-cars/local/browser.json) 13/13，页面错误和设备写请求均为零。
- **未决与下一步**　车距、切轨时长及队列规则为前端演示假设。未做现场联调、任意支路派车、整车包络或安全互锁验收。现场接入前逐车核对设备、上行模板、读卡变量、十六进制显示和桥上车辆身份信号，再按现场尺寸和控制要求复核间距及联锁。监控与单件预览保留，未向设备下发指令。

## 2026-12-23 小车自身属性与负载属性分组

- 用户确认「有无物料」属于负载。[运行属性注册表](../web/src/motion/registry.js)已从五款小车中移除载货，保留当前 RFID、故障及倒吊天车自带的三项升降参数。三种内置负载和两种随仓库交付的插件各有一个 cargo 开关量。[分组](../web/src/motion/groups.js)按已装配的型号列出属性，卸下后该面留空。见[窄型单头](code-changes/assets/2026-12-23-motion-groups/single.png)、[标准托盘](code-changes/assets/2026-12-23-motion-groups/pallet.png)、[双侧负载](code-changes/assets/2026-12-23-motion-groups/side.png)和[窄屏](code-changes/assets/2026-12-23-motion-groups/mobile.png)。未扩展车型适配或自动建图范围。
- [地图运行属性](code-changes/assets/2026-12-23-motion-groups/dialog.png)与[手动调试](code-changes/assets/2026-12-23-motion-groups/manual.png)选车后同时列出两组。点位仍按各自实例、型号和字段保存。物料反馈只更新匹配的负载，标准托盘联动料箱显隐。旧版整车载货点位保留并暂停，用户可在对应负载组手动迁移，已有负载点位不覆盖。插件动作继续通过原变量面板配置。物料状态不从夹爪闭合、安装状态或无读数推断。下一步按现场点表核对各负载的检测信号及有效电平。
- [导出差异](code-changes/assets/2026-12-23-motion-groups/diff.txt)核对五款车、五款负载。同期多车与 CAD 工作更新了线路、布局、图纸和工程输入规则，部件 Schema 及双线教学样例未变。[工程检查](code-changes/assets/2026-12-23-motion-groups/engineering.log) 24/24，[专项](code-changes/assets/2026-12-23-motion-groups/targeted.log) 77/77，[全量](code-changes/assets/2026-12-23-motion-groups/all.txt) 439/439，[隔离构建](code-changes/assets/2026-12-23-motion-groups/build.log)通过。[Edge](code-changes/assets/2026-12-23-motion-groups/browser.json) 21/21，包含换装、卸载、双车点位隔离、方案导出和旧点位迁移。仅前端仿真，测试接口使用模拟数据，无设备下发，保留监控和单件预览，未部署到在用服务。

## 2026-12-23 CAD 导入、3D 预览和试运行复核（仅检查，问题待修）

- [检查记录与复现步骤](code-changes/2026-12-23-CAD导入与3D检查.md) · [13 份测试副本](code-changes/assets/cad-inspect-1223/cases.zip) · [逐图结果与运动采样](code-changes/assets/cad-inspect-1223/checks.json)。标准 RGV-CAD-1 双线样图正常生成 7 件轨道、2 辆车、2 个工位、3 张卡和 4 块信息牌。CAD 专项 7/7、工程 20/20、隔离构建 249 模块。临时浏览器脚本补充等待与未保存离页确认后，[CAD](code-changes/assets/cad-inspect-1223/final-cad/browser-verify.json) 15/15、[工程](code-changes/assets/cad-inspect-1223/final-engineering/browser-verify.json) 6/6。项目管理核对到导入确认，未写项目库。仅前端仿真，未改应用、在用服务、监控或单件预览，未向设备下发指令。
- 优先处理[旧车负载残留阻挡换车号后导出](code-changes/assets/cad-inspect-1223/final-extra/car-change.png)和[端头切轨在车辆驶离前开始复位](code-changes/assets/cad-inspect-1223/bridge/return.png)。标准 600 mm 活动轨在 420 mm/s 下回程 0.45 秒后车心仅离轨心约 190 mm。建议换图先复核安装面并支持整体撤销，按车轮完全离轨判断允许复位。跨线完全重合、200 mm 短活动轨搭配 237.6 mm 前后轮组间距、100 mm 中心距搭配 108 mm 翼缘、摩擦轨同侧卡距 1 mm 均未拦截。两线相隔 100 m 可导致全局和俯视空白。数值来自测试图与仿真模型，现场限制仍待实图和机械复核。

## 2026-12-23 倒吊天车按车设置升降属性与变量引用

- 用户要求最大升降行程、当前下放高度和升降速度都开放，后续绑定变量。[车模参数](../web/src/components/track-models/hoistSettings.js)与[运行属性](../web/src/motion/registry.js)共用 travel、hoist、speed，保留原 hoist 轴标识。仿真默认 240 mm、0 mm、80 mm/s，收起后板面仍贴底。单件首次保留下放 144 mm 的展示效果。行程暂从 1 mm、速度从 0.01 mm/s 起，允许小数。手动缩短行程会将超过行程的下放高度收至新上限并提示。非法方案、重复车号、串车绑定及错类型拒绝读入。
- 在[部件库单件](code-changes/assets/2026-12-23-hoist-settings/local-preview.png)设置，展开[方案天车](code-changes/assets/2026-12-23-hoist-settings/local-settings.png)按编号添加或更新，再保存方案。通过[变量绑定](code-changes/assets/2026-12-23-hoist-settings/local-variables.png)选择项目点表，行程与速度用数值，高度用连续位置或开关量。[方案记录](../web/src/twin/hoistProfiles.js)随项目或方案导入导出，独立于地图线路绑定。未指定时不向旧方案添加记录。运行属性仅配置引用，单件仍使用手动值，无实时订阅、采集或设备指令。原工厂示例保留独立节拍，监控不变。倒吊车继续限单件与专用场景，不能自动建图。[离线单件](code-changes/assets/2026-12-23-hoist-settings/倒吊式升降天车.html)可调三项参数，不含方案服务。
- 工程导出核对仅倒吊车参数和运行属性、部件 Schema 增加 instance 与 mm/s，双线样例未变。[工程检查](code-changes/assets/2026-12-23-hoist-settings/engineering.log) 20/20，[专项](code-changes/assets/2026-12-23-hoist-settings/targeted.log) 71/71，[构建](code-changes/assets/2026-12-23-hoist-settings/build.log) 249 模块。[Edge 应用与离线](code-changes/assets/2026-12-23-hoist-settings/browser.json) 23/23，[5174 本机复验](code-changes/assets/2026-12-23-hoist-settings/browserlocal.json) 15/15，[模拟服务保存](code-changes/assets/2026-12-23-hoist-settings/browsersave.json) 17/17，验证两车分开保存和三项引用回读。接口均使用模拟数据。[全量](code-changes/assets/2026-12-23-hoist-settings/all.txt) 392/395，仍有[基线](code-changes/assets/2026-12-23-hoist-settings/base.txt)中的翻转轨两项及双线浮点比较一项失败。下一步核对现场行程、速度与零位方向、变量量纲和端位含义，再接入只读运行反馈与实际工程装车。

## 2026-12-23 五款小车安装板与侧挂双面并装（已实施）

- 用户确认小车自带安装板，负载仅装在声明的面上，每面最多一件，可空置，不同面可并装。核对[车模安装板注册表](../web/src/components/track-models/vehicleMounts.js)和[工程目录](ai-engineering/parts.json)，五款车共 6 块板、6 个允许安装的面。双头、窄型单车头和齿轮版各有一块顶板，使用上表面。倒吊天车用升降板下表面，挂点随板运动。普通窄型单车头和倒吊天车尚无已确认的通用负载。双头和齿轮版可选适配顶装插件。
- 按用户指定在[侧挂车](../web/src/components/track-models/sideMountedRgv.js)增加对侧安装板。A、B 两块 182 × 184 mm 侧板的外侧面分处车体局部 X = ±114 mm，各可装一套三级升降双夹爪，独立升降、装卸和绑定。[配置](../web/src/components/payloads/mountSettings.js)按车号、板 ID、面 ID 保存。新预览默认双装，旧侧挂记录只恢复 A 侧，B 侧留空。见[双侧预览](code-changes/assets/2026-12-23-mount-faces/双侧安装板RGV.html)、[不同高度](code-changes/assets/2026-12-23-mount-faces/offset.png)与[插件说明](背板负载插件开发指南.md)。保留监控和单件预览，仅前端仿真。
- 已[导出](code-changes/assets/2026-12-23-mount-faces/export.log)并核对工程目录和 Schema，双线样例未变。[专项](code-changes/assets/2026-12-23-mount-faces/specific.log) 86/86，含无板、错面、重复占用拒绝和旧方案回读。[Edge 双侧交互](code-changes/assets/2026-12-23-mount-faces/browser.json) 23/23，[地图](code-changes/assets/2026-12-23-mount-faces/map/browser-verify.json) 6/6，[隔离构建](code-changes/assets/2026-12-23-mount-faces/build.log)通过，[GLB 回读](code-changes/assets/2026-12-23-mount-faces/glb-check.json) 2864 个网格。复核时[工程检查](code-changes/assets/2026-12-23-mount-faces/engineering-verified.log) 20/20，[全量](code-changes/assets/2026-12-23-mount-faces/full-verified.log) 387/390，余下翻转轨流程两项、双线路程浮点断言一项在[修改前](code-changes/assets/2026-12-23-mount-faces/baseline.log)亦失败。
- 后续按现场资料核对侧挂车两侧板尺寸、净空、驱动和适配轨道板。该车目前仅供单件预览，禁止自动建图。普通窄型单车头和倒吊天车的适配负载需另行确认。

## 2026-12-23 工程区、采集区与公共设置部署试用版

- [Windows x64 自包含 ZIP](../release/RgvCollector-20261223-102200-win-x64.zip) · [SHA-256](../release/RgvCollector-20261223-102200-win-x64.zip.sha256) · [文件清单](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/manifest.txt)。新目录解压后用 start.bat 启动，仅监听本机 Web 30120 和 TCP 30121。PLC 默认关闭，未带现场配置、历史、已有项目或服务安装脚本。原有配置沿用 legacy，迁移前停机并完整备份 config、data 及自定义 payloads。
- 本次后端由独立源码副本按 win-x64-singlefile 发布。前端使用 10:12 的 index-hy6fQsYZ.js，67 个构建文件逐个核对与已验收的响应式版本一致，另含侧挂式独立预览。打包时另一个开发中的升降参数版本在隔离导出后工程检查为 19/20，行程声明和断言未同步，未纳入本包。后续发布需重新确认该版本工程检查，同时复核原[全量测试](code-changes/assets/sidebar-live/full.log)中翻转轨时序两项和双线路程浮点一项。
- [解压启动及重启](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/smoke.log)在含中文和空格的路径验证 80 个文件、68 个网页资源、两个插件、SQLite 保存与重读、[工程区悬浮分组](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/trial-menu.png)和[通讯配置](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/trial-plc.png)。解压后的 EXE 通过[侧栏](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/sidebar.log) 32/32、[项目](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/projects.log) 18/18、[平台](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/platform.log) 14/14、[跨项目采集](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/collection.log) 10/10 和 [Modbus、S7 回环](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/plc.log)及[配置管理](code-changes/assets/2026-12-23-project-navigation/pack-20261223-102200/manage.log)。测试实例已关闭，未连接现场设备。

## 2026-12-23 工程区通用设备设计器与本机服务更新

- [使用说明](通用设备设计器.md) · [设计器](../web/src/views/EquipmentDesignerView.vue) · [仿真与建模](../web/src/equipment/) · [装车与只读变量](../web/src/components/payloads/usePayloads.js)。用户确认一个停车位置可有多台固定或动力对接台，每台多料位，物料独立编号，规则和物理两种模式。入口为工程设计下的通用设备设计器，地址 #/equipment。支持 STEP 追加和替换、几何自建、刚体分组、父子运动副与限位、抓取点、三维姿态、料位与交接、单设备导入导出。原离线包保留。设备以可选 equipment 随方案保存，旧方案未编辑时保持原结构。
- 当前工程中，双头、齿轮单头的顶板上表面可在 3D 演示中人工选用方案里的自建设备。适配由现有安装板声明约束。对接台和物料在设计器内联动，工位标识尚未联动地图自动停车。采用 Cannon ES 物理求解，物料整体、对接台零件使用包围盒，带料时使用运动学约束，未做车体和夹爪碰撞。示例位置、几何、容差与节拍均为演示假设。下一步用现场 STEP 核对装配基准、尺寸、取放方向与真实承接条件，核对各工位三维定位和对接动作后再接入地图。仅前端仿真，无设备下发。
- [工程声明](../web/engineering/equipment.mjs)独立列出背负、固定平台、皮带、滚筒和物料五种模板，不进入识图自动建图件。已运行 export，核对同期五类车的安装板声明和 Schema，教学样例未变化。[工程检查](code-changes/assets/2026-12-23-equipment/engineering-final.log) 20/20，[专项](code-changes/assets/2026-12-23-equipment/eq.log) 5/5，[隔离服务保存回读](code-changes/assets/2026-12-23-equipment/roundtrip.log)含 5 个设备和 34 件 STEP。[全量](code-changes/assets/2026-12-23-equipment/full-final.log) 384/387，剩余翻转轨 2 项和双线浮点断言 1 项与已有基线一致。
- 用户要求更新并重新拉起本机服务。本轮直接重启命令被自动审批拦截，随后观察到同工作区并行更新已替换两个进程。核实后端由 6832 变更为 49432，程序位于 web/.build-tmp/sidebar-live/preview-host，DLL 与本轮构建哈希相同，前端由 33548 变更为 14228。保留 .local/rgv-preview 配置和旧静态资源。两入口均更新到 index-CsJ8__AV.js，本机 5174、30010 和 TCP 30000 均仅监听回环。原配置采集关闭。Edge [5174](code-changes/assets/2026-12-23-equipment/edge.log) 与 [30010](code-changes/assets/2026-12-23-equipment/edge30010.log) 实测一键交接、抓取拒绝、输送、掉落、导入、窄屏、装车、变量面板、部件库及监控实时连通。

## 2026-12-23 双线 RFID 案例与可调延时回放

- 用户要一个项目案例。[原生项目](../output/RFID-SIM-01/RFID-SIM-01.project.json)可从「项目管理 → 导入项目」导入支持案例回放的版本。[独立试用包](../release/RFID-SIM-01-win-x64.zip)已预装一套初始方案，另有[解压目录](../output/双线RFID案例试用版/RFID-SIM-01/)和[操作说明](../output/RFID-SIM-01/使用说明.md)。选择「打开设计 → 案例回放」即可查看。[项目页](code-changes/assets/2026-12-23-rfid-case/project.png)与[绑定窗口](code-changes/assets/2026-12-23-rfid-case/case-points.png)。只监听 127.0.0.1 的 Web 33621、TCP 33622，独立创建空设备配置和仅含示例的 twin.db，没有覆盖在用程序、原项目、监控或单件预览。未接入现场，未给设备下发指令。
- [案例生成器](../web/engineering/motion-case.mjs)可在 web 下用 node engineering/motion-case.mjs 新目录 重建。按 RGV-CAD-1 读取 [DEMO-02 R01](examples/rgv-cad-v1/DEMO-02_R01.dxf)，原图 3 张卡原位保留。仿真附表另外声明 18 张卡，主线部分间距 2500 mm、工位和切轨前部分间距 40 mm。使用[工程输入](../output/RFID-SIM-01/RFID-SIM-01.input.json)与[报告](../output/RFID-SIM-01/RFID-SIM-01.report.json)追溯来源。7 件轨道、2 辆车、4 块信息牌，主线闭环 13200 mm，往返线全长 6000 mm。未改旧模板、目录适配或原图。
- [教学信号](../web/src/motion/caseReplay.js)只向浏览器历史缓存追加已到达的模拟样本，与实际采集分开。案例 20 秒一轮，默认延时 3 秒，进度条拖动暂停，两车分别只绑定一个当前卡号。右端切轨模拟伺服反馈，左端模拟气缸双端位，各自有在桥信号。画面 6.5 秒对应[右端 50%](../output/RFID-SIM-01/右端切轨.png)，15.9 秒对应[左端行程估算](../output/RFID-SIM-01/左端切轨.png)。这些时序、驱动类型和补充卡位都是案例假设。实际直播不使用示例值，接入需按项目另行选择真实点位。
- [专项](code-changes/assets/2026-12-23-rfid-case/case-unit.log) 17/17，含两桥位姿、全周期 50 ms 间隔采样、反向、零延时、非法引用与路径拒绝。工程导出前后当时快照一致，[工程检查](code-changes/assets/2026-12-23-rfid-case/case-check.log) 18/18，[构建](code-changes/assets/2026-12-23-rfid-case/case-build.log) 232 个模块。[Edge 案例](code-changes/assets/2026-12-23-rfid-case/browser-case.json) 13/13，[模拟直播](code-changes/assets/2026-12-23-rfid-case/browser-motion.json) 10/10。随后并行的设备设计器及安装面目录有更新，保留其改动，重放项目和地图一致，[最新工程检查](code-changes/assets/2026-12-23-rfid-case/current-check.log) 20/20。[全量回归](code-changes/assets/2026-12-23-rfid-case/current-all.log) 384/387，与[基线](code-changes/assets/2026-12-23-rfid-case/baseline.log)相同的翻转轨旧流程两项、往返线浮点严格相等一项仍失败。试用包使用已验收的案例构建。
- [解压核验](code-changes/assets/2026-12-23-rfid-case/case-zip.log) 73 个文件一致，[直接启动程序](code-changes/assets/2026-12-23-rfid-case/case-restart.log)确认默认 3 秒，改为 1.5 秒保存再重启可读。自动审批拦截了启动脚本与临时进程清理联测，[脚本仅静态检查](code-changes/assets/2026-12-23-rfid-case/case-launch.log)。下一步实测双击打开浏览器，并用现场只读样本核对时间戳、丢卡、停顿、在桥判定和端位极性。现场机械净空、安全联锁、通讯抖动及动画误差待验。

## 2026-12-23 倒吊式升降天车收起时安装板贴底

- 用户指出部件库中倒吊天车已收起仍外露白带。[车模](../web/src/components/track-models/suspendedRgv.js)原先的板面和机罩底面分别距机构基准 154、132 mm，残留 22 mm。现在下放 0 mm 时黑板上表面与平底盖贴合。四处 25 × 33 × 9 mm 槽容纳 21 × 29 × 8 mm 夹座，白带和导向框收在罩内，顶部留 1 mm。保留原有板厚、指示灯、随板运动的板底安装面、240 mm 行程与单件初始下放 144 mm。见[同角度对比](code-changes/assets/2026-12-23-hoist-flush/comparison.png)、[下放](code-changes/assets/2026-12-23-hoist-flush/app-down.png)及[新版单件离线预览](code-changes/assets/2026-12-23-hoist-flush/倒吊式升降天车.html)。
- [工厂演示](../web/src/components/factory/hardware.js)两端接驳台上限由板底挂点、行程和箱高计算。实测模型两端交接时台面与箱底均在 2.9247 m，板底与箱顶均在 3.0471 m，下限仍为 1.1227 m，见[几何验证](code-changes/assets/2026-12-23-hoist-flush/factory.log)。仅前端仿真，不涉及设备指令或监控改动。槽与净空为示意，待实测夹座和底盖后核对，不自动放行负载或建图。
- [工程检查](code-changes/assets/2026-12-23-hoist-flush/engineering.log) 19/19，导出仅倒吊车收起基准与夹座宽长变化，Schema 和双线样例未变。[部件库、车身标识与工厂](code-changes/assets/2026-12-23-hoist-flush/targeted.log) 58/58，覆盖四槽避让、板面间距和整程带端对齐。[生产构建](code-changes/assets/2026-12-23-hoist-flush/build.log)通过，5174 上的车模与隔离构建哈希一致。[Edge 部件库与离线预览](code-changes/assets/2026-12-23-hoist-flush/browser.json)含旧版对照共 13/13，无控制台错误或接口写入。[全量](code-changes/assets/2026-12-23-hoist-flush/all.txt) 383/387，和[修改前](code-changes/assets/2026-12-23-hoist-flush/baseline.txt)相同的导航 1 项、翻转轨 2 项、双线路程浮点比较 1 项仍失败。

## 2026-12-23 小车自带安装板与多安装面（初次确认，实施结果见上文）

- 用户确认小车自带一块或多块安装板。安装面是板上明确允许装负载的面。负载只能装在这样的面上，不能直接挂到车身。不同安装面可以同时装载，每面可留空或装一个负载。换装或卸下某一面的负载，应保留其他面的负载和绑定。
- 现状依据。[双头车](../web/src/components/track-models/rgvVehicle.js)与[单头车](../web/src/components/track-models/rgvSingleHeadVehicle.js)各有一个顶板挂点，齿轮车复用单头车接口。[倒吊车](../web/src/components/track-models/suspendedRgv.js)在升降安装板底面留有随动挂点，[侧挂车](../web/src/components/track-models/sideMountedRgv.js)在示意的 +X 侧专用挂点装升降双夹爪。[通用插件选择](../web/src/components/payloads/usePayloads.js)按车保存一个选择。[工程目录](../web/engineering/catalog.mjs)尚未按车型列出安装板及允许的面。轨道板适配和车身标识面不能作为负载安装依据。
- 复核结果。双头、单头、齿轮车分别连续装入两个测试负载，均卸下第一个，只保留第二个。现有插件、单头车、侧挂车、部件库、齿轮线五组测试 64/64 通过。本轮仅记录规则和现状，未修改应用、监控、单件预览或旧方案，未向设备下发指令。
- 未决及下一步。逐车型核对安装板、开放面、尺寸、朝向、随动关系和适配的负载。为板和面分配稳定 ID，按车、板、面分别保存负载与变量绑定。未声明的面和未确认的适配不自动放行。旧方案保留，无法唯一确定安装面的记录需复核。后续验证多面并装、单面换装不影响其他面、无板和错面拒绝、保存回读及旧方案兼容。

## 物料刚体双模式与机台对接台（已确认设计方向，待实现）

- 用户确认物料作为独立刚体，项目可选择规则驱动或物理仿真。夹爪在无承接处松开时，规则模式保持物料原位并提示，物理模式解除抓取约束后按重力和碰撞运动。
- 用户确认在物料对接口放置对接台。现场既有固定承接平台，也有带皮带、滚筒等机构的动力输送台，两类均需支持按项目自主设计。台型和仿真模式分别选择。
- 建议将停车工位、对接台与物料分别建模。工位确定停车位置，对接台定义承接面、交接方向与独立料位，物料在交接前后保留同一编号。对接台关联工位，物料交接口与轨道连接端口分开。双夹爪共用开合时，即使各料位分别判断，也要一起检查所有持料夹爪的承接条件。
- 依据为[现有工位](../web/engineering/project.mjs)、[顶升双皮带](../web/src/components/track-models/payloadRegistry.js)、[双夹爪](../deploy/payloads/side-lift.payload.js)、[工厂接驳台](../web/src/components/factory/hardware.js)及[同一料箱交接](../web/src/components/factory/simulation.js)。现有专用场景未提供通用对接台或刚体求解。下一步核对一个停车位置对应一台还是多台对接台、各台料位及交接关系。车端按车辆、安装板、安装面和负载的实际取放位置区分，未确认的适配不自动放行。只做前端仿真，保留监控和单件预览，不向设备下发指令。

## 2026-12-23 背负机构设计器离线试用版与 STEP 装车验证

- 用户选择在现有 3D 演示中装车、展示动作，可接受 STEP 导入后配置运动副与限位。先交付独立[设计器](../output/RGV背负机构设计器/背负机构设计器.html)、[离线包](../output/RGV背负机构设计器-离线试用版.zip)和[快速上手](../output/RGV背负机构设计器/快速上手.md)。没有替换在用平台、服务、插件目录或发布包，未改监控和部件单件预览。演示只在前端运行，未向实际设备发送指令。
- [源码](../output/RGV背负机构设计器/source/)复用原车模和背板挂点。可离线导入、追加 STEP/STP，按导入网格分组，也可用长方体、圆柱自建并复制调整。移动副与转动副支持上下限、父级跟随、自定义轴向和旋转轴心。原始装配零位需在限位内。rgv-load-studio/1 文件内嵌网格，导出 v1 负载插件保留方案和各运动轴编号。每轴一个毫米或度数值，手动预览可用 cycleDemo 循环，仿真节奏为示意。插件需人工核对和安装，不自动登记成通用建图件。
- 范围依据为工程目录的顶装车型、板面尺寸与当前插件接口。双头 rgv-dual 顶板 216 × 460.8 mm、齿轮单头 rgv-pin-rack 顶板 180 × 230.4 mm。安装前手工确认，加载时检查 payloadMount 及尺寸。接口不传车型身份，不能据此确认真实适配。侧挂和倒吊均不放行。没有把插件放入随仓库发布的 deploy/payloads。运行 engineering:export 前后规则与教学样例哈希一致，[工程检查](code-changes/assets/2026-12-23-payload-studio/engineering.log) 18/18 和[原插件测试](code-changes/assets/2026-12-23-payload-studio/old-plugins.log) 9/9 通过，采用[隔离构建](code-changes/assets/2026-12-23-payload-studio/build.log)。
- [Edge 离线测试](code-changes/assets/2026-12-23-payload-studio/verify.cjs.log)覆盖[原始 34 件 STEP](../output/RGV背负机构设计器/样例/LiftTurn.step)、追加到 68 件、坏文件保留原案、重分组、保存重开、修改与复制自建件和窄屏。[演示](code-changes/assets/2026-12-23-payload-studio/turn.png)采用升降 0 至 64 mm、回转 ±90° 的自制试件。[插件接口](code-changes/assets/2026-12-23-payload-studio/verify-plugin.mjs.log)验证联动、限位、各车独立、无效数据冻结和拒绝案例。[临时回环服务联调](code-changes/assets/2026-12-23-payload-studio/verify-twin.cjs.log)确认导出文件能被发现，在[摩擦线](code-changes/assets/2026-12-23-payload-studio/line.png)和[齿轮线](code-changes/assets/2026-12-23-payload-studio/gearline.png)手动预览。双头车插件误选到齿轮车时拦截。离线包解压后 18 个文件逐一校验一致。
- 未决及下一步。没有现场 STEP，需用实际装配核对分件、比例、安装原点、轴向、行程和模型性能。不会自动恢复 CAD 配合或拆开单一网格，暂未实现闭环求解、机械干涉检查、承载与现场数据核验。下一步按实际机构确认要保留的运动组及是否接入工程区。

## 2026-12-23 侧挂式 RGV 三级传动与两组独立伸缩

- 本轮用户确认总升降行程 **1000 mm**，车侧夹座固定，外柱也运动。下降时外柱、中柱、内柱逐级伸出，上升按相反顺序收回。末端框架固定在内柱。面向工作面，左、右两组分别朝外伸缩，每组两指同行，两组共用一个开合状态。保留罩壳和侧面安装，走线封闭，无外露线缆。此前单柱和 180 mm 示意行程已被替代。
- [插件](../deploy/payloads/side-lift.payload.js)与[车模](../web/src/components/track-models/sideMountedRgv.js)通过 side-mount 连接。三个齿轮各随本级行程转动，外、中、内柱长度暂取 628、596、564 mm，相对行程 320、340、340 mm。左右每组用导向套筒和推杆各外伸 0–120 mm，单指内移 22 mm。传动形式、各段尺寸与速度为演示假设。沿轨 ±190 mm 独立。仅前端仿真，保留监控与单件预览，没有向真实设备下发命令。未确认驱动和板型，继续拦截自动建图与上装误配。
- [插件绑定说明](背板负载插件开发指南.md)与[工程声明](../web/engineering/plugins/side-lift.json)。height 从低位向上计，grip 同步开合，任一必需值无效时冻结。leftReach 与 rightReach 独立可选，缺失的一侧保持当前伸出量。手动预览可点“演示一轮”，末端近景能跟随升降。工程目录通过生成器更新，核对除并行的 motion 字段外仅侧挂小车、侧挂插件参数与接口变化，保留双线样例。
- [整车低位](code-changes/assets/2026-12-23-side-lift-plugin/render.png) · [高位](code-changes/assets/2026-12-23-side-lift-plugin/high.png) · [左伸右收](code-changes/assets/2026-12-23-side-lift-plugin/left.png) · [右伸左收](code-changes/assets/2026-12-23-side-lift-plugin/right.png) · [离线交互版](code-changes/assets/2026-12-23-side-lift-plugin/侧挂式RGV.html) · [静态 GLB](code-changes/assets/2026-12-23-side-lift-plugin/侧挂式RGV.glb)。本机 5174 单件入口为 /?part=rgv-side-mounted#/parts，独立预览为 /side-lift.html。本轮静态页面入口 index-DrOFC2bG.js，保留原有资源。原预览后端缺 /api/collection，改用同工作区 [隔离构建](code-changes/assets/2026-12-23-side-lift-plugin/backend.log) web/.build-tmp/side-car/preview-host/RgvCollector.exe，RGV_HOME 仍指向 .local/rgv-preview，未换原程序及通讯配置。网页 30010、TCP 30000 与前端 5174 均只监听本机。
- [车模及插件](code-changes/assets/2026-12-23-side-lift-plugin/parts.log) 16/16，[工程检查](code-changes/assets/2026-12-23-side-lift-plugin/engineering.log) 18/18，[部件库和离线 Edge](code-changes/assets/2026-12-23-side-lift-plugin/browser-report.json) 23/23，[本机动作](code-changes/assets/2026-12-23-side-lift-plugin/local-report.json) 18/18，含双爪错位、1000 mm 近景跟随、暂停恢复、完整循环、目录刷新、手动值重载。[GLB 回读](code-changes/assets/2026-12-23-side-lift-plugin/glb-check.json)通过。[全量](code-changes/assets/2026-12-23-side-lift-plugin/all.log) 364/370。与[基线](code-changes/assets/2026-12-23-side-lift-plugin/baseline.log)相同的翻转轨 2 项、双线浮点断言 1 项仍失败，另有信息牌 PLC 3 项失败，测试直接推送设备值而当前接收逻辑等待 init。下一步核对现场传动形式、各级重叠量、分段行程、夹爪外伸距离和点表，实机净空与碰撞尚未验证。

## 2026-12-23 两级折叠导航上线本机预览，手机和平板首屏复验

- 用户确认[新版布局样稿](code-changes/assets/sidebar-layout-v2/导航布局预览.html)并要求更新、重启本机服务和检查手机、平板。已在[应用](../web/src/App.vue)、[导航](../web/src/platform/SidebarNav.vue)及[顶栏](../web/src/platform/ProjectBar.vue)接入。工程区、采集区和公共设置只在左侧，工作区和功能组可独立折叠、同级多开、记忆与直达定位。桌面可切换至 [66 像素图标栏](code-changes/assets/sidebar-live/icons.png)，支持[悬停菜单](code-changes/assets/sidebar-live/flyout.png)。保留编辑与后台采集项目的区分、监控、另开演示和单件预览。
- [前端构建](code-changes/assets/sidebar-live/responsive.log)与[后端构建](code-changes/assets/sidebar-live/backend.log)完成。更新两个静态目录时保留历史资源和 side-lift.html。已重启 web/.build-tmp/sidebar-live/preview-host/RgvCollector.exe 和 Vite preview，原 RGV_HOME 仍为 .local/rgv-preview。前端 5174、Web 30010、TCP 30000 均只监听 127.0.0.1。[本机核验](code-changes/assets/sidebar-live/service.json)两个入口均为 index-hy6fQsYZ.js，状态、项目、采集查询、单件独立页面和 WebSocket 初始化通过，原项目 legacy，PLC 关闭。没有切换采集项目、修改通讯配置、替换客户部署包或向实际设备发指令。
- [手机与平板首屏对照](code-changes/assets/sidebar-live/手机与平板首屏对照.html)含 59 张 Edge 触屏模拟截图。[视口记录](code-changes/assets/sidebar-live/screens/report.json)中，监控、地图编辑、部件库各覆盖 14 种尺寸，通用设备设计器、3D 演示各 6 种，54 组整页宽度与导航检查通过，另外检查 5 种抽屉状态。宽度不超过 860 像素时默认隐藏侧栏，点左上角打开抽屉。不超过 680 像素时编辑项目另起一行。已修复[部件库](../web/src/views/PartsLibraryView.vue)在 320 像素下分类栏超宽 11 像素的问题，并补[回归测试](../web/tests/sidebar-browser-checks.mjs)。
- [侧栏专项](code-changes/assets/sidebar-live/sidebar.json) 32/32、[隔离平台](code-changes/assets/sidebar-live/platform.json) 14/14、[页面与会话](code-changes/assets/sidebar-live/focused.log) 43/43。[全量](code-changes/assets/sidebar-live/full.log) 384/387，翻转轨两项和双线浮点断言一项在[改版前](code-changes/assets/sidebar-live/baseline.log)也失败。隔离实例使用临时数据、回环端口与模拟车。
- 未决及下一步。实机浏览器和触摸精度未验证。手机横屏监控需下滑查看车模，390 × 844 地图编辑画布从约 702 像素处开始，窄画布工具栏需要横滑。后续可优先评估折叠低频编辑操作、扩大首屏画布及实机手势。

## 切轨位置反馈方式（通用地图已接入，现场点表待核）

- 用户确认选 C。现场既有能提供连续位置或角度的切轨，也有只提供开关量的切轨，包括伺服和气缸机构。各台设备能读到哪些反馈，以该项目的点表为准。
- 建议在部件库声明可用的反馈方式，在方案内按切轨实例、按运动轴选择方式并绑定项目变量。连续反馈按实测端点标定。开关量按到位信号确认端位，中间位置若按时间估算须在画面标明，计时结束不能代替到位反馈。互斥端位同时有效、数据过期或离线时暂停相应动画并提示状态。
- 用户进一步确认开关量点位也选 C。各项目按设备自由配置原位、到位、伸出、缩回等可用信号，动作方向可选。仅有互斥的两端到位信号时，两个都无效不能单独证明正在移动或指明方向。延时画面可在确认离开一端和到达另一端之后估算中间动作。
- 现有[轨道注册表](../web/src/components/track-models/trackRegistry.js)提供动作进度接口，[只读订阅](../web/src/components/signs/signPlc.js)可读取 PLC 变量和状态位。下一步按实际点表核对端位含义与有效电平。保留监控、单件预览和自主仿真，仅用于前端展示，不下发设备指令。

## 小车 RFID 定位与可调直播延时（已接入通用地图）

- [属性注册表](../web/src/motion/registry.js)与[运行属性窗口](../web/src/motion/MotionDialog.vue)按实例、型号、字段保存反馈绑定和 0 至 60 秒延时。旧方案可不含 motion。[画面时钟](../web/src/motion/useMotion.js)、[读卡路线](../web/src/motion/route.js)、[采样与端位](../web/src/motion/timeline.js)及[场景](../web/src/motion/scene.js)支持手动、只读直播和案例回放。原有独立试运行继续保留。仅预览的型号声明属性不会放行自动建图，当前通用线路每线一车，背板绑定仍受首条可用摩擦线 RGV-01 的限制。以下保留设计依据。

- 用户提出小车定位只绑定当前 RFID，现场动画可选择直播延时。沿用已确认的稀疏卡与密集卡布置。已识别车辆且地图内卡号能唯一对应卡点时，定位仅需当前卡号。方向、速度和启停状态可辅助处理特殊情况，均不作为基础定位必填项。采集系统负责标注车辆身份和时间。
- 建议在场景中统一设置播放延时，0 秒显示最新已确认位置。延时播放时，按同一车先后两次有效换卡的时间与地图连接关系，在路径唯一且两端均已收到时沿轨插值。由卡点先后确定行驶方向，卡号数值大小无方向含义。相同卡号连续上报只更新在线状态，保留首次读到该卡的时间。无后续卡、漏卡导致路径不唯一、分岔未确定时保留最后可信位置并标注原因。仅靠卡号无法精确还原卡间停顿或折返。
- 车辆、活动轨、随车负载和场景信息牌建议取同一播放时刻，实时监控、报警通知和离线提示保持即时。明确标注画面延时与估算位置。按项目和采集会话隔离样本，断线或切换后不跨段插值。
- 依据与下一步。[TCP 服务](../src/RgvCollector/Tcp/TcpServerService.cs)按接收批次标记时间，[设备管理](../src/RgvCollector/Devices/DeviceManager.cs)按帧顺序处理，[前端小车报文缓存](../web/src/components/payloads/vehicleFrames.js)仅保留各上行模板最新一帧。实现需按车保留短时有序事件，保留同批帧顺序，同时间戳不推算速度。用现场相邻不同卡的读卡间隔和通讯抖动来选延时，待核对实际样本。独立交互示例已用模拟数据检查延时、反向、缓冲不足和卡间停车偏差，示例 4 秒并非现场设定值。

## 平台项目、工程区与采集区（已区分编辑项目和后台采集）

- 用户确认将项目管理从 3D 数字孪生提升到平台层。顶部选择当前项目，工程区负责设计方案、地图、部件、变量绑定与仿真，采集区负责设备监控、报文、历史与调试。公共设置为两区提供统一入口。
- 各项目独立维护通讯配置、协议、设备和变量点表。同一项目的各套设计方案共用这份点表，分别保存模型与变量的绑定。服务监听端口等整机设置仍由平台统一管理。
- 现状依据为[平台项目选择](../web/src/platform/projects.js)、[项目与方案](../src/RgvCollector/Api/TwinProjects.cs)、[采集会话](../src/RgvCollector/Api/ProjectCollection.cs)和[只读连接](../web/src/components/signs/signPlc.js)。编辑项目在当前标签页选择，项目与方案保存在 data/twin.db。服务区分通讯草稿、已应用配置与运行任务。直播按 projectId 和 runId 核对来源，切换或断线后重新缓冲。
- 用户已选方案 A。工程区打开 B 项目、编辑方案、前端仿真或保存 B 的通讯配置时，A 项目继续在后台采集。只有用户手动切换采集项目，后台才换用目标项目的配置。打开项目、切换标签页或刷新页面均不触发采集切换。
- 实现与验收要点：区分当前编辑项目与服务正在采集的项目，分别标明项目名。分离保存和应用配置，按项目隔离[通讯草稿](../web/src/views/PlcView.vue)、点表与[实时样本](../web/src/store.js)。即使 A、B 使用同一设备 ID 和变量名，B 仿真也不能误用 A 的现场值。用本地模拟源核对保存 B、取消切换和目标配置校验失败时 A 持续采集，手动切换成功后再核对数据归属。下一步设计旧配置与历史数据迁移，保留原项目、监控与单件预览。

## 2026-12-23 侧挂式 RGV 加罩车模与单件预览

- 用户确认[前一版加罩图](code-changes/assets/2026-12-23-side-mounted-rgv-preview/side-mount.png)中背负设备与车身的侧装关系，已要求进入 3D。下文“待用户审图”阶段结束。部件库 → 小车 → 侧挂式 RGV（`rgv-side-mounted`）是独立单件。见[整车实渲](code-changes/assets/2026-12-23-side-mounted-rgv/render.png)、[侧装近景](code-changes/assets/2026-12-23-side-mounted-rgv/mount.png)、[末端近景](code-changes/assets/2026-12-23-side-mounted-rgv/tool.png)、[离线交互版](code-changes/assets/2026-12-23-side-mounted-rgv/侧挂式RGV.html)和[不含静轨的 GLB 车模](code-changes/assets/2026-12-23-side-mounted-rgv/侧挂式RGV.glb)。
- [车模工厂](../web/src/components/track-models/sideMountedRgv.js)以轨道腹板中心为基准，+Z 沿轨，立柱通过两组夹座接在车身侧板上，末端双工位框架与立柱刚性随车。单件暂取 +X 侧，挂点 x = 114 mm。车罩长宽高 480 × 228 × 204 mm，立柱主体高 594 mm，夹座中心距 108 mm，末端框架 494 × 216 × 114 mm，以上均为外观示意。1100 mm 工字轨上沿轨往复 ±190 mm，每周期 8 秒，近景自动暂停。保留四面独立车身标识，默认留白。未演示升降和夹取。
- 工程目录只新增该预览车，驱动为 null、板型白名单为空。部件 Schema 和语义检查允许未定驱动的预览车表达这种未知适配，两种线路自动生成均拦截。双线教学样例未改变。保留监控、原车和单件预览，未接真实设备或下发指令。隔离生产构建 209 个模块，保留旧资源同步本机 5174 静态入口 index-DQUqqEqP.js，未改发布包。
- [部件及标识](code-changes/assets/2026-12-23-side-mounted-rgv/parts.log) 48/48，[工程校验](code-changes/assets/2026-12-23-side-mounted-rgv/engineering.log) 16/16，[隔离 Edge 与离线](code-changes/assets/2026-12-23-side-mounted-rgv/browser-report.json) 23/23，[本机直达与沿轨演示](code-changes/assets/2026-12-23-side-mounted-rgv/local-report.json) 7/7，[GLB 读回](code-changes/assets/2026-12-23-side-mounted-rgv/glb-check.json)尺寸和网格数一致。全量 Node [改动前](code-changes/assets/2026-12-23-side-mounted-rgv/baseline.log) 348/351，[改动后](code-changes/assets/2026-12-23-side-mounted-rgv/all.log) 353/356，三项原有失败为翻转轨旧流程两项、双线路程浮点严格相等一项。下一步请用户核对 3D 外观、实际安装侧和尺寸，补充升降及取放机制后再继续。驱动、板型、现场净空和机械安全均未核验。

## 2026-12-23 所有车头正反面的独立车身标识

- 用户确认每个车头的正反面均可自主设计。同一车头两侧在相同高度与纵向位置留出 132 × 44 mm 示意区域，朝外正读。双头和倒吊车各四面，窄型单头、齿轮车各两面。原有车灯、操作屏、按键和背板保留，未配置时车身留白。普通车在侧罩高 73 mm 处居中，倒吊式在走行罩高 83 mm 处居中，均为各自车模局部坐标。见[正反面](code-changes/assets/2026-12-23-body-marks/sides.png)、[齿轮车](code-changes/assets/2026-12-23-body-marks/gear.png)与[倒吊车](code-changes/assets/2026-12-23-body-marks/hoist.png)。
- [使用说明](车身标识使用说明.md) · [设计器](code-changes/assets/2026-12-23-body-marks/designer.png) · [模板](examples/车身标识示例.json) · [项目示例](code-changes/assets/2026-12-23-body-marks/双面标识示例.project.json)。静态 Logo、文字和色块可分层拖动、调整大小和精确位置、复制、导入导出。内置摩擦线、齿轮线、工厂近景和部件库四种车按浏览器和场景独立保存。地图编辑中标识归入可选 signs.bodyMarks，随地图、方案版本和项目文件保存，试运行时按车号挂载。车号文字按所填内容复制，不自动递增。保留原信息牌、监控、单件预览和负载插件。
- 实现见 web/src/components/signs/BodyMarkDesigner.vue、bodyMarks.js 和 track-models/bodyMarkMount.js。图片在前端缩放、转 PNG 并随文档去重，同份文档的相同图文共享纹理。工程目录由 web/engineering 导出，四种车增加 display.bodyMarks，识图不自动生成客户标识。核对生成差异仅部件 Schema 和部件目录，工程检查 [15/15](code-changes/assets/2026-12-23-body-marks/engineering.log)，车身专项 [10/10](code-changes/assets/2026-12-23-body-marks/body.log)，隔离 Edge 联调 [25/25](code-changes/assets/2026-12-23-body-marks/report.json) 含 [390 像素窄屏](code-changes/assets/2026-12-23-body-marks/narrow.png)、齿轮线 22 面复制、方案保存后关闭重开及项目导出。全量 [348/351](code-changes/assets/2026-12-23-body-marks/final-all.log)，与[修改前](code-changes/assets/2026-12-23-body-marks/before.log)相同的两项翻转轨旧流程、双线路程浮点严格相等断言仍失败。
- [独立试用包](../release/RgvCollector-BodyMarks-win-x64.zip)采用[隔离生产构建](code-changes/assets/2026-12-23-body-marks/build.log)与匹配的项目管理后端。[解压启动验证](code-changes/assets/2026-12-23-body-marks/package-check.json)确认网页 30110、TCP 30100 只监听本机，与背板负载试用包使用相同端口。未替换现用网页、服务或配置，未向真实设备下发指令。下一步请用实际客户商标和公司全称核对比例及可读性，若用于实际贴装还需实测位置和可用尺寸。

## 2026-12-23 数字孪生项目与独立设计方案

- 用户确认选择 A，每个项目可有多套独立设计方案。项目和方案保存在采集服务所在电脑，访问同一服务即可共享，保留文件导入导出。[操作说明](数字孪生项目与方案.md)及[单线与双线对比示例](examples/单线与双线对比示例.project.json)。内置演示、监控和部件单件预览均保留。行车只做前端仿真，本次未向实际设备下发指令。
- 「3D 数字孪生 → [项目管理](code-changes/assets/2026-12-23-twin-projects/projects.png)」对应 #/projects。ProjectsView.vue 管理项目资料、方案复制、历史、导入导出和删除确认。[编辑器](code-changes/assets/2026-12-23-twin-projects/editor.png)通过 twin/editorSession.js、designDocument.js 和 DesignBar.vue 保存地图、线路与车辆、工位附件、车身标识、信息牌、负载绑定及仿真速度。切换方案清空撤销栈。临时图保留原浏览器存档，可恢复后存为方案。复制取最近保存版，另存为包括当前已应用修改。手动保存追加版本，载入历史后保存会生成新版本。
- 后端 Api/TwinProjects.cs 使用独立 data/twin.db 和 /api/twin 接口。版本号冲突拒绝覆盖并保留浏览器草稿，整项目导入由同一事务写入。rgv-project 与 rgv-design 文件 format 为 1，项目文件仅导出各方案最新保存内容。保留地图 v1/v2 导入。插件文件、通讯配置和采集数据不随项目导出。地图插件仍受首条可运行摩擦线路 RGV-01 限制，其他线路车辆及板型沿用现有编辑和仿真能力。
- 本轮隔离构建 208 模块，[后端](code-changes/assets/2026-12-23-twin-projects/backend.log)无警告或错误。[项目 Edge](code-changes/assets/2026-12-23-twin-projects/report.json) 18/18，[双工作区](code-changes/assets/2026-12-23-twin-projects/platform.json) 14/14。脚本 web/tests/platform-browser.mjs 传入前端构建目录，加 --projects 运行项目专项。已核对单线复制改双线后原图不变、不同速度、负载选择、本地存档迁移、文件往返、另一客户端抢先保存、失败回滚、历史恢复和[窄屏](code-changes/assets/2026-12-23-twin-projects/mobile.png)。[定向 Node](code-changes/assets/2026-12-23-twin-projects/targeted.log) 78/78，[工程规范](code-changes/assets/2026-12-23-twin-projects/engineering.log) 14/14。并行工作区[全量](code-changes/assets/2026-12-23-twin-projects/all.log) 346/349，与[基线](code-changes/assets/2026-12-23-twin-projects/baseline.log)相同的翻转轨旧流程两项和双线路程浮点严格相等一项仍失败。
- [Windows x64 独立试用包](../release/RgvCollector-Twin-Projects-win-x64.zip)网页 30120、TCP 30121 均仅监听回环。[解压启动与重启检查](code-changes/assets/2026-12-23-twin-projects/package-check.json)确认完整保留两套设计与历史。未替换在用服务、配置或源目录 wwwroot。试用包使用本轮验证快照，不包含之后并行开发的变更。未新增项目级用户权限，未做跨实体电脑联网验证。下一步在获准的内网服务核对访问范围、异机编辑和插件引用，并按版本增长安排数据库备份。

## 2026-12-23 全项目 AI 工程约束 v1 与原生项目生成

- 用户要求今后每件部件均提供参数、连接、适配与显示规则，逐步实现按图生成整套工程。[全项目规范](ai-engineering/README.md)已写入 [AGENTS.md](../AGENTS.md) 的开发流程。[识图规则包](examples/RGV-AI-v1-识图规则包.zip)包含目录、两份 Schema、识图指令和正反例。机器目录 rgv.parts/v1 与通用识图输入 rgv.project/v1 独立版本化，输入不等于项目管理导入文件。
- [目录生成器](../web/engineering/catalog.mjs)读取现有工厂参数、板型、端口、互锁与安装范围。当前 [26 项规则](ai-engineering/parts.json)覆盖可建图的 11 种轨道组合、2 款车和 4 种附件，另有 8 件只用于预览或专用演示、1 个随仓库交付的独立负载插件。插件用单独 JSON 声明，目录导出不执行插件。独立齿轮线演示的端头机构未放开到通用地图。npm run build 前检查目录覆盖和导出同步，变更先运行 engineering:export，再审查差异并运行 engineering:check。
- [CAD 适配器](../web/engineering/cad.mjs)复用 RGV-CAD-1 解析器。按图重建[双线识图结果](ai-engineering/examples/two-lines.input.json)，再按端口对组装、回读并对比 DXF 各端面。生成[原生项目](ai-engineering/examples/two-lines.project.json)、[地图](ai-engineering/examples/two-lines.map.json)和[报告](ai-engineering/examples/two-lines.report.json)。项目按图号中的项目编号命名，版次为方案名，使用平台默认 420 mm/s 仿真速度。不填客户、现场、负载绑定或 PLC 变量。资料不足、未知适配、冲突或线路未覆盖时返回 review。保留监控、单件预览、旧模板和在用服务，仅前端仿真，未发布或下发设备指令。
- [专项](code-changes/assets/ai-engineering-v1/check.log) 14/14，[隔离构建](code-changes/assets/ai-engineering-v1/build-summary.log) 208 个模块。[Edge 回环模拟](code-changes/assets/ai-engineering-v1/browser-verify.json) 6/6，已检查[项目导入确认窗口](code-changes/assets/ai-engineering-v1/project.png)、地图往返、[静态预览](code-changes/assets/ai-engineering-v1/preview.png)及[试运行](code-changes/assets/ai-engineering-v1/run.png)。7 段、2 车、3 张 RFID、4 块信息牌，闭环 13200 mm、往返轨全长 6000 mm。未提交项目到数据库。DXF、输入 JSON 重放与四份样例逐文件一致，待确认不写文件，已有文件拒绝覆盖。[同期全量含旧交图案例](code-changes/assets/ai-engineering-v1/regression-summary.log) 348/353，未通过的为翻转轨旧流程两项、齿轮车折返点浮点严格相等、导航预期未含项目管理、RGV-01 旧样例车牌布局尺寸差异各一项，未改这些断言或旧样例。
- 未决及下一步。当前直接识图范围受 RGV-CAD-1 限制，普通图片及非标准图纸需提取并核对输入。用获准的现场 DXF 验证漏标、图层和端口方向，按实图扩展协议与反例。机械碰撞、净空、公差、承载、联锁及真实节拍仍需现场复核。

## 2026-12-23 齿轮线覆盖原单模线，新增侧啮合单车头

- 用户指定「双车闭环」入口改称「摩擦线」，只用「齿轮线」覆盖原单模线。本轮未改双车闭环的地图、车模或行车逻辑。[双车原场景](code-changes/assets/2026-12-23-gear-line/02-demo-builtin.png)保留。原 `#/demo?scene=single`、`#/singleline`、信息牌及载荷的 single 标识继续使用。保留监控和单件预览，仅做前端仿真，没有向设备发送指令。
- [整线](code-changes/assets/2026-12-23-gear-line/line.png)沿用 11 车、10 工位、轨距 250 mm、420 mm/s、载车横移 1 秒和空载复位 0.25 秒。gearLineTrack.js 只替换内置场景的可见轨道。两根 7240 mm 长轨各端留 1 mm 接缝，470 mm 活动轨保持原停车中心。上下排都朝世界 −Z 开口，每排长轨 603 销，端轨 39 销，左右活动轨销排各向长轨偏 3 mm，对接前后保持 12 mm 销距。本次未扩大地图编辑器的板型适配范围。
- 用户确认水平驱动齿轮从侧面啮合圆销。rgvPinRackVehicle.js 复用窄型单车头车身和挂点，独立装配齿轮、承载轮及侧导轮。齿轮转角取沿轨绝对位移，车身不掉头，倒行反转，横移停转。[啮合近景](code-changes/assets/2026-12-23-gear-line/line-detail.png)跟随 01 车，剖视时隐藏车壳、支承件和上盖。部件库「小车」保留原车并新增[窄型单车头 RGV · 齿轮版](code-changes/assets/2026-12-23-gear-line/vehicle.png)，可[慢速往复与暂停](code-changes/assets/2026-12-23-gear-line/mesh.png)。
- 验证依据见[专项 47/47](code-changes/assets/2026-12-23-gear-line/gear-tests.log)与[本机 5174 浏览器 19/19](code-changes/assets/2026-12-23-gear-line/browser-verify.json)。gear-line.test.mjs 逐销检查四段、两排和接缝，按每 0.1 mm 抽样一个节距的模型齿面，11 辆车均经过两端横移。校验及[构建 208 个模块](code-changes/assets/2026-12-23-gear-line/build.log)通过，保留旧资源同步到源目录 wwwroot，验收入口 index-CaZ9rEU8.js，未更新发布包。并行开发中[改动前 273/275](code-changes/assets/2026-12-23-gear-line/baseline.log)，[全量 333/337](code-changes/assets/2026-12-23-gear-line/all.log)。两项翻转轨旧流程断言持续失败，另有地图直轨往返浮点严格相等及孪生导航未计入新增项目管理各一项，未修改这些断言。
- 未决与下一步。沿用销径 7 mm、节距 12 mm、槽宽 16 mm 示意值。暂选上排、10 齿、齿厚 10 mm、轨心高 57 mm、齿轮中心高 96 mm。下排保留同侧开口。接缝、齿形、支承与导向轮安装均需按实车或图纸复核。模型取样只说明当前示意几何，未校核真实传动、受力、公差或安全净空。

## 2026-12-23 信息牌按设备绑定、条件变色和报警弹出

- 按用户要求，共用模板时独立设置设备变量，正常绿、警告黄、故障红，报警时自动弹牌。以本条替代下文「共用模板也共享绑定」的旧用法。保留轨道固定、车辆跟随、监控和单件预览。详见[操作说明](PLC通讯配置与变量管理.md#在-3d-信息牌里绑定变量)和[仿真模板](examples/signs/小车行程-三色报警演示.json)。行程 30% 和 70% 仅为演示阈值。
- web/src/components/signs 中的 signBindings.js、signDocument.js、signRules.js、SignDesigner.vue 和 SignLayer.vue 实现。模板共用布局、变量槽和控件规则，每块牌按控件 ID 保存自己的变量、状态位和数值格式，弹出策略按牌设置。旧版控件中的 PLC 引用按原牌迁移。单模板导出不含设备绑定。设计器共用点表，[按同名变量换设备](code-changes/assets/2026-12-23-sign-alarms/swap.png)遇缺点、缺位整次取消。只读订阅与背板负载共用。
- [控件条件](code-changes/assets/2026-12-23-sign-alarms/designer.png)需手动启用。普通控件初始 1 警告、2 故障，状态灯和已选位初始 1 故障，可调整。故障优先，无数据不触发。限时牌默认警告和故障均弹出，可选仅故障或关闭。报警持续显示，恢复后回到原计时策略，手动收起后同级持续报警不重弹、升级可重弹。常驻牌可选画面外提示。仅在当前打开的 3D 场景生效。
- [Edge 回环联调](code-changes/assets/2026-12-23-sign-alarms/rules-browser.log)用独立临时 Home、模拟 S7 和 Modbus 设备，验证 9.6 mm/s [正常绿](code-changes/assets/2026-12-23-sign-alarms/normal.png)、19.2 mm/s 黄色和 72 mm/s 红色[同时显示](code-changes/assets/2026-12-23-sign-alarms/two.png)，覆盖收起、升级、停采恢复、刷新、切换复制模板、[齿轮线仿真报警](code-changes/assets/2026-12-23-sign-alarms/single.png)、[地图 JSON 与轨道状态位](code-changes/assets/2026-12-23-sign-alarms/map.png)和[390 像素宽](code-changes/assets/2026-12-23-sign-alarms/narrow-390.png)。测试脚本只更改临时模拟器点表，浏览器只读，无未捕获异常。
- [完整构建](code-changes/assets/2026-12-23-sign-alarms/preview-vite.log)通过 200 模块，按当时工作区快照同步源目录 wwwroot，入口 index-DemrEL_Y.js，保留旧资源。5174 已验证[示例导入和离线保存](code-changes/assets/2026-12-23-sign-alarms/preview-browser.log)。其他构建更新到 index-CaZ9rEU8.js 后，[再验](code-changes/assets/2026-12-23-sign-alarms/recheck-browser.log)通过。[相关测试](code-changes/assets/2026-12-23-sign-alarms/rules-targeted.log) 36/36。并行修改中的工作区[全量回归](code-changes/assets/2026-12-23-sign-alarms/rules-full.log) 327/331，未通过的是翻转轨旧流程和文案两项、双线路程浮点严格相等一项、导航新增 projects 后旧页面列表一项。未更改这些业务和断言。
- 未决及下一步。本机 30010 拒绝连接，5174 点表代理返回 500，[离线](code-changes/assets/2026-12-23-sign-alarms/offline.png)可手填设备 ID 和变量名。未接现场设备或下发指令，未启用实际采集服务或修改配置、发布包。待实际服务和点表就绪，先用单台设备核对单位、位号、正常码、阈值和弹出等级，再批量套用。
- 后续本机复验已排除上述 500。用当前源码编译并从 `.local/rgv-preview` 独立启动后端，网页 30010 和 TCP 30000 均只监听 127.0.0.1。经 5174 访问 /api/plc/config 和 /api/twin/projects 均返回 200，/ws 收到初始化消息。预览数据独立保存，PLC 采集关闭，设备源为空。现场点表及报警映射仍待核对。

## 2026-12-23 RGV-CAD-1 设计交图与地图导入

- 用户澄清后续让设计人员按 CAD 样板出图，程序直接读 CAD 生成地图和配置。已交付[设计交图包](examples/RGV-CAD-1-设计交图包.zip)、[出图规范](../output/pdf/RGV-CAD-1-设计出图规范.pdf)、[单线 DXF](examples/rgv-cad-v1/DEMO-01_R01.dxf)、[双线 DXF](examples/rgv-cad-v1/DEMO-02_R01.dxf)、[离线自检建图](examples/rgv-cad-v1/CAD轨道建图工具.html)和[用法](examples/rgv-cad-v1/使用说明.md)。原 RGV-01 图片与尺寸表方案保留。标准 CAD 流程无需视觉模型。
- 本次选定的首版输入为 1:1 毫米、模型空间、文本 DXF，专用图层的 LINE 及块插入点、属性为依据。先覆盖同高水平双直轨两端单条横移摩擦闭环及独立销齿直轨往返，每线一车，可分段、同图多线。上述为导入范围。DWG 需另存为 DXF。图框和尺寸不参与计算。未覆盖其他机构、坡度、非水平线型、实体干涉或机械安全校验。
- 地图编辑顶部「导入 CAD」按需加载 web/src/components/map-editor/cad。预览、导出[配置清单](examples/rgv-cad-v1/DEMO-02_R01.config.json)与[地图 v2](examples/rgv-cad-v1/DEMO-02_R01.map.json)，显式生成或整图替换，可一次撤销。保留线路和驱动匹配、工位、RFID 编号与侧别、切轨常驻牌和车牌。只做前端仿真，保留监控和单件预览，不生成 PLC 指令。未覆盖现用服务或发布包。
- [复现说明](examples/rgv-cad-v1/src/README.md)。两份 2010 格式 DXF 均经 ezdxf 重读、审计、渲染。另改图、平移、存为 2018 后实测中心距 625、右活动轨 580、P 距左端 1550、总长 7180 mm、车号 CAR-78、版次 R08。没有在设计部门的 CAD 软件实机往返。[Node 专项](code-changes/assets/rgv-cad-v1/node.log) 7/7，[隔离构建 Edge](code-changes/assets/rgv-cad-v1/browser-verify.json)与[本机静态产物复测](code-changes/assets/rgv-cad-v1-local/browser-verify.json)各 15/15，已看[导入预览](code-changes/assets/rgv-cad-v1/01-import.png)和[实际 3D](code-changes/assets/rgv-cad-v1/03-preview.png)。双线共 7 件、2 车、3 张 RFID、4 块信息牌，两线里程分别推进。工作区并行开发时全量 Node 326/330，余翻转轨旧流程两项、双线浮点严格相等一项、导航新增 projects 一项。下一步用设计方实际软件另存的首张图核对图层、块和属性往返，再按现场部件决定新线型。

## 2026-12-23 工字直轨坡度与坡顶楔形补缝

- 用户决定坡度以度数表示，取消竖向圆弧和额外过渡点，只填坡轨高端与水平直轨之间的楔形空隙。见 [12° 接头补缝前后](code-changes/assets/2026-12-23-straight-slope/wedge-comparison.png)、[斜视特写](code-changes/assets/2026-12-23-straight-slope/wedge-detail.png)。特写用原模型独立打光放大，左右视角相同。
- [单件预览](code-changes/assets/2026-12-23-straight-slope/01-parts.png)与[地图编辑](code-changes/assets/2026-12-23-straight-slope/02-editor.png)的普通工字直轨使用 `slopeDeg`，默认和旧图均为 0°，入口到出口正值上坡、负值下坡。按实际轨长计里程，高差为轨长乘坡角正弦。调坡默认固定入口，仅出口连接时固定出口，保留闭环冲突检查。端口、工位、T 点和整图附件随坡度定位，车身按前后轮采样，端头横移保留标高。齿轮齿条直轨仍为水平。
- `slopeJoint.js` 读取已配对端口，只在同一线路、俯视同轴的工字坡轨高端与水平工字直轨之间补一次。用原截面直连上下翼缘、腹板及六条槽线，翼缘覆盖端部倒圆。坡脚截面已交叠，无额外补块。`DemoView.vue` 在整图预览和试运行时将补件挂在水平轨上，随该轨拾取和释放。两段轨长、坡度、端口、存档和走行线均不因补件改变。
- 验证依据为[可导入地图](code-changes/assets/2026-12-23-straight-slope/slope-loop.json)、[整图预览](code-changes/assets/2026-12-23-straight-slope/03-preview.png)、[坡顶试运行](code-changes/assets/2026-12-23-straight-slope/06-crest.png)和[驶入平轨](code-changes/assets/2026-12-23-straight-slope/06b-after.png)。两根 1500 mm、12° 坡轨的闭环预览和试运行均为 7740 mm。生产构建通过，187 个模块，已同步源目录 wwwroot，5174 返回带补缝的 DemoView。离线接口下 [Edge 检查](code-changes/assets/2026-12-23-straight-slope/edge-final.txt) 19/19，无控制台错误或未捕获异常。[坡度与补缝专项](code-changes/assets/2026-12-23-straight-slope/targeted.txt) 9/9。[同期全量](code-changes/assets/2026-12-23-straight-slope/all-final.txt) 305/308，余下翻转轨流程和文案两项、齿轮车折返点浮点数严格相等一项，均未改动。
- 未决和下一步。仅前端仿真，保留监控和单件预览，未向设备发指令。角度输入范围和示例 12° 只用于建模，连接仍受已有端口匹配判据限制。实车允许坡度、真实补件尺寸与轮轨净空需结合现场图纸和实测复核。

## 2026-12-23 侧挂设备小车加罩预览（待用户审图）

- 用户根据现场照片明确，绿框内为未装外壳的走行小车，需补上外壳。该车的背负设备固定在车身侧面，排除车顶和车底安装。图中立柱向下延伸到作业机构，挂载面按车身侧面表达。
- 本轮按照片在本地绘制了[整车斜视效果图](code-changes/assets/2026-12-23-side-mounted-rgv-preview/side-mount.png)和[现场加罩合成图](code-changes/assets/2026-12-23-side-mounted-rgv-preview/on-site.png)。浅灰白罩壳、蓝色灯窗、开孔、侧面支座和被遮挡的结构均为外观提案，比例未实测。两张图均已打开核对。未建模，未修改应用、监控或单件预览，未连接设备。
- 下一步先由用户核对侧装位置和加罩效果，收到修正或确认后再按用户决定推进建模。实际安装侧相对行进方向、支座细节及尺寸仍待核实。

## 2026-12-22 按轨道板继承安装面和范围，修复端头切轨只有半段可安装

- 用户提供端头单条切轨截图并确认两类轨道板。摩擦轨道板各机构沿用工字直轨的安装条件，RFID 和二维码贴中间腹板，Mark 插在上翼缘，传感器支架固定于侧边。以面向实体轨终点区分左右，安装基准点可沿全长移动。齿轮齿条板沿用自己的安装面和附件中心边距。两种板型由 `railPlates.js` 集中定义，地图和部件库复用，二维表单、导入、三维安装带和校验按所选板型取值。
- 原因和实现。端头小车从同端进出，两次 235 mm 行程在实体轨上重合。保留原行车路径、停车、横移和端口，安装单独取 1 号位沿局部 −Z 到 +Z 的一根完整活动轨。默认 0–470 mm，中点 235 mm，附件随轨运动。旧图仍读取 `transfer`、原里程和侧别，原先折返投影的点位可能显示在另一端或另一面，请按新起点复核。普通平移切轨按 A、B 两条对齐线定位，旧 `cross-a-b` 和 `cross-b-a` 点位按原半段归到对应直通线。双轨仍分别取主轨和副轨，弯轨内外侧高亮在切点连续。
- 验证。Edge 本机模拟接口下[板型与全长检查](code-changes/assets/2026-12-22-rail-plate/browser-verify.json) 19/19、[直轨](code-changes/assets/2026-12-22-rail-plate/straight/browser-verify.json) 21/21、[批量安装](code-changes/assets/2026-12-22-rail-plate/batch/browser-verify.json) 39/39 通过。核对[整段高亮](code-changes/assets/2026-12-22-rail-plate/02-full-rail.png)、[跨中点拖动后两端布卡](code-changes/assets/2026-12-22-rail-plate/03-both-halves.png)、[普通平移](code-changes/assets/2026-12-22-rail-plate/05-translation.png)、[弯轨](code-changes/assets/2026-12-22-rail-plate/06-curve.png)及[齿条板留边](code-changes/assets/2026-12-22-rail-plate/07-rack.png)。隔离生产构建 187 模块通过，[隔离复测](code-changes/assets/2026-12-22-rail-plate/isolated/browser-verify.json) 19/19，5174 预览资源已包含全长安装逻辑。Node 附件、部件库、双轨、斜轨等专项 90/90，全量 284/287，剩余两项为翻转轨旧送出与回座断言，一项为双线示例里程浮点严格相等断言。
- 仅前端仿真，保留监控和单件预览。摩擦板按名义轨长定位，未扣除附件外形和示意接缝。现场端部净空、弯轨贴合及分岔敞开区支承条件仍需按图纸核对，未向设备发送指令。

## 2026-12-23 背板负载插件 v1 与小车只读数据绑定

- 用户确认开发者可独立编写负载外观和动画，投放模型文件后由程序自动识别，用户自行绑定小车通讯变量。首版选用单文件 ES 模块，见[开发和试用指南](背板负载插件开发指南.md)及[三轴取放台示例](../deploy/payloads/xyz-stage.payload.js)。服务运行目录的 payloads 与 wwwroot 平级。新版后端 Api/PayloadPlugins.cs 仅列出和读取匹配的普通文件。运行场景自动发现，刷新目录增删改无需重编。插件同源执行，无安全沙箱，只能安装经过审核的文件。
- web/src/components/payloads 提供版本检查、实例创建、局部更新、释放和变量配置。摩擦线双车与齿轮线 11 车可按车独立选择插件。地图试运行沿用现有面板条件，支持首条可运行线路的摩擦车 RGV-01。选择和映射按场景、车和插件 ID 存于当前浏览器，不写入地图。倒吊安装板和自定义地图其他车位尚未接入。示例按模拟车量程缩放，单位、方向、真实行程和净空待实测。
- 一个实例绑定一台小车的一个上行模板或一台 PLC 的点表，可选状态位，也可用本地手动值。与信息牌共用只读推送。必需字段缺失、报文错误、数据过期或断线时冻结插件动作，恢复后再推进。小车行驶仍为仿真，未连接现场设备或下发指令。保留设备监控、单件预览和原内置载荷。
- [Windows x64 独立试用包](../release/RgvCollector-Payload-v1-preview-win-x64.zip)使用隔离生产构建。解压后通过 start.bat 启动，临时文件写入包内可写目录，避免本机 D 盘 Temp 权限问题。[解压启动检查](code-changes/assets/2026-12-23-payload-plugins/package-check.json)核对仅回环网页 30110、TCP 30100、首页资源及插件文件。未替换现用服务、配置或源目录 wwwroot。
- [插件单测](code-changes/assets/2026-12-23-payload-plugins/plugins.log) 9/9，[Edge 联调](code-changes/assets/2026-12-23-payload-plugins/report.json) 18/18。已验证运行中投放、替换和移除、错误文件隔离、[上行绑定](code-changes/assets/2026-12-23-payload-plugins/bindings.png)、[双车分读模拟车和回环 Modbus](code-changes/assets/2026-12-23-payload-plugins/dual.png)、断线恢复、刷新保存、齿轮线 11 号车、[390 像素宽](code-changes/assets/2026-12-23-payload-plugins/narrow.png)、地图示例和监控预览。[工作区全量回归](code-changes/assets/2026-12-23-payload-plugins/all.log) 280/284，余下翻转轨旧流程两项、双线路程浮点严格相等一项、信息牌绑定存储位置断言一项。工作区有并行修改，完整回归与已打包的网页快照分开记录。下一步按实际点表复核轴零点、采样周期和无效值策略，再扩展其他挂载面。

## 2026-12-23 地图 3D 安装 RFID 批量添加、编号显示与多选移动

- 按用户要求，保留摩擦轨道板的 30 × 20 × 0.8 mm RFID 卡。卡面突出编号，安装画布和整图静态预览按 14 px 显示带引线的编号。编号随卡片和相机更新，点击预览中的编号可回到对应轨段的单件编辑。画布拥挤时优先显示选中项并提示放大，长编号悬停能看全文。整图可以隐藏编号。见 [2C000104 近景](code-changes/assets/2026-12-22-rfid-install/07-close.png)与[整图预览](code-changes/assets/2026-12-22-rfid-install/06-preview.png)。
- 选中轨段后点「3D 安装附件 → 批量添加 RFID」。支持[自动生成](code-changes/assets/2026-12-22-rfid-install/02-plan.png)、[按张数逐张填写](code-changes/assets/2026-12-22-rfid-install/05-custom.png)、粘贴清单和 TXT、CSV、JSON 文件。十六进制与末尾十进制可选，2C000109 的下一张分别为 2C00010A 和 2C000110。保留前导零，使用 BigInt 避免长编号丢失精度。3D 导入按清单顺序取编号与备注，按所选路径、侧别、起始里程和等间距重排。2D 原有导入仍能保留文件里程。单批上限暂定 1000 张，文件限 1 MB。空号、重号、越界及板型校验失败时整批不加入。
- 加入草稿后默认选中新批次。按 Ctrl 点卡片、编号或右侧列表可切换选中，拖动任一已选项或输入毫米数即可[整组移动](code-changes/assets/2026-12-22-rfid-install/04-multiselect.png)。按各自路径的共同可移范围限制位移，间距不变。齿轮齿条板按 68 mm 贴片留出两端各 34 mm，同安装面重叠时保留原位。单段直轨按局部坐标安装，整图保留实际坡度。应用后整次操作可一次撤销。保留监控、单件预览及其他附件功能。
- 验证依据。隔离生产构建通过，167 个模块，已同步到源目录 wwwroot，5174 可加载本次安装组件。Edge 本机模拟接口下，运行 web/tests/map-editor-install-browser.mjs 加 --rfid 参数的[专项检查](code-changes/assets/2026-12-22-rfid-install/browser-verify.json)通过 39/39，包含 32 张整组移动、Ctrl 选择不连续卡片、缩放、起终点、取消、撤销重做、清单导入和[齿轮齿条板预览](code-changes/assets/2026-12-22-rfid-install/09-rack.png)。[原单件安装回归](code-changes/assets/2026-12-22-rfid-install/single/browser-verify.json)通过 21/21，两组均无前端异常和控制台错误。Node 附件、RFID、部件库和页面拆分相关测试 69/69。同期工作区全量 275/278，余下翻转轨阶段及文案两项和信息牌 PLC 字段往返一项，未改动这三处断言。
- 未决及下一步。只做前端仿真，未向设备下发指令。浏览器实测两类直轨，未做千张极限压力测试。摩擦板沿用安装基准点界限，间距小于卡长时提示，现场间距、端部净空和多段弯轨密集点位仍需结合实际清单复核。

## 2026-12-23 本地验证　RGV-01 交图规范与 AI 协作案例

- 用户希望设计前期定义交图、识图和生成工程的约束，授权制定首版并要求提供文件案例。首个示例由本次设计选定，适用于同高水平、双直轨、两端单条切轨、单车摩擦板线路。八项整数毫米标注和 P 取货、A 卸货是该模板的约定，不能推广为全项目现场规则。独立线路板型、驱动匹配、其他机构的现场结论仍以各自最新记录为准。
- [客户交图包](examples/RGV-01-客户交图包.zip)含[交图规范和案例](../output/pdf/RGV-01-轨道布局交图规范与案例.pdf)、离线填图页及标准 PNG。[内部建图包](examples/RGV-01-内部建图包.zip)另含[AI 识图约束](examples/rgv-layout-v1/AI识图约束.md)、Schema、识图与缺标样例、地图工程、工具和[用法](examples/rgv-layout-v1/使用说明.md)。客户可直接导出尺寸表，也可交俯视图给视觉模型。内部版校验回传 JSON，按端口计算位姿、回读检查闭环和工位、自动生成切轨常驻牌与小车点击牌。仅生成现有地图与信息牌，不生成 PLC 绑定或写入设备。
- [示例源码与复现](examples/rgv-layout-v1/src/README.md)。示例及相关地图、信息牌专项合计 21/21 通过。隔离 Edge 核对两版样图一致、修改中心距与右活动轨长后再生成、缺标和矛盾阻断。隔离构建实际导入[样例地图](examples/rgv-layout-v1/DEMO-01_L01_R01.map.json)，连接 4 对、空闲 0、走行路线覆盖 4/4、长 13200 mm，已看[3D 预览](examples/rgv-layout-v1/3D预览.png)、启动单车试运行并核对地图和信息牌完整往返。保留现有监控、部件单件预览及在用 wwwroot。未发布，未接真机。
- 未决与下一步。当前离线工具只接收识图结果或尺寸表，未在应用内接入图片识别。下一步用获准的客户真实图纸验证模型读数、漏标追问、端头机构区分及多图版次冲突，再决定扩展分岔、多线路等模板。几何闭合不表示净空、机械适配或安全通过。

## 2026-12-23 RGV Platform 双工作区与报文持续记录

- 用户选择方案 B，希望监控、记录小车报文的同时制作 3D 孪生。当前为同一平台、两个前端工作区、一次构建。默认进「报文采集与监控」，保留监控墙、单车 3D、单件预览等原有能力，虚拟小车归通信调试。「3D 数字孪生」提供 3D 演示、地图编辑、部件库。车模和轨道继续复用原有工厂。顶部可切换，也可点「另开监控页 / 另开孪生页」并排使用。原有书签和单模线别名保留。
- 入口见 `web/src/platform/navigation.js`、`collector/workspace.js`、`twin/workspace.js` 与 `App.vue`。页面按需加载。切换时保留当前标签页各自的最近入口、所选小车与单模线场景。地图、信息牌和撤销/重做栈在 `mapDocumentStore.js` 中随文档保留，刷新或跨标签页仍需手动存档。切走释放原页面及渲染器，未保留仿真进度。
- `collector/session.js` 在监控工作区内维持网页订阅和状态轮询，离开后释放当前标签的订阅和实时快照，返回重新取数。普通仿真和部件库无需监控连接。单独配置的 PLC 信息牌可按需只读订阅。采集服务 `DeviceManager.cs` 在推送前按配置写入解析历史、将原始帧交给 `RawFileService`，保持服务运行即可独立记录。监控页面显示历史记录开关并链接服务配置，不保证磁盘写入成功。未调整实际服务、端口、保留策略或部署包，未向真实设备发指令。
- 验证见[浏览器报告](code-changes/assets/2026-12-23-platform/report.json)、[监控](code-changes/assets/2026-12-23-platform/monitor.png)、[地图](code-changes/assets/2026-12-23-platform/map.png)及[孪生](code-changes/assets/2026-12-23-platform/demo.png)。`web/tests/platform-browser.mjs` 用独立 Home、回环端口、3 辆内置虚拟车以及本轮生产产物通过 14/14 项。网页没有采集订阅时编辑地图，历史和原始文件各从 504 增至 582 条，核对了同帧 HEX 及解析字段。双标签、选车恢复、监控墙、地图撤销重做、11 种监控宽度和旧入口通过。构建 155 个模块，写入 `src/RgvCollector/wwwroot`，5174 为本地前端预览。
- [定向 Node 测试](code-changes/assets/2026-12-23-platform/platform-targeted.log) 45/45 通过，[全量](code-changes/assets/2026-12-23-platform/platform-final-all.log) 264/266，余下两个既有翻转轨用例仍期待已取消的送出/回座。未作真实车辆联调。下一步如需现场验收，核对实际采集服务的历史保留量、原始文件容量和双标签使用。独立部署及真实位置驱动车辆尚未实施。

## 2026-12-23 信息牌复用通讯配置中的 PLC 变量

- 12 月 23 日 00:54 本机复查。5174 的入口已更新为 index-RZgmMZW-.js，包含 PLC 变量选择。30010 拒绝连接，5174 代理的 /api/plc/config 和 /api/plc 返回 500。release/RgvCollector-PLC-20261222-win-x64 包内前端仍无此入口。信息牌与通讯编辑器专项 18/18，全量 273/275，仅余 flip-track-view.test.mjs 第 89、136 行旧流程预期。下一步先确认采集服务和实际点表，用一个设备核对监控与牌面，再按部署需要更新发布包。此次仅复查，未启用采集或改动配置。
- 用户要求直接复用已有变量管理。双车、单模线、地图编辑的信息牌现支持在「控件属性 → 数据源」选仿真字段或 PLC 变量。动态文本、数值、状态灯、进度条、枚举文本均可按通讯设备、变量名和可选状态位绑定，详见[操作说明](PLC通讯配置与变量管理.md#在-3d-信息牌里绑定变量)。不同牌共用模板时也共享绑定，独立配置应先复制。仅保存引用和控件样式，保留原仿真字段、定时与常驻策略。
- SignSource.vue 按需读取 GET /api/plc/config。signPlc.js 在可见牌面和设计预览间共享 /ws，读取 init、device 和 plc-removed，不启动监控工作区的其他任务。按点接受已连接且质量 Good 的有效样本，三秒无设备快照按过期处理。断线、停采、删除、异常显示「—」，不回退到仿真值。退出场景后释放订阅。行车及机械动作保持前端仿真，保留监控和部件库预览。
- 本机回环模拟器与独立临时采集服务通过 Edge 联调。[设计器](code-changes/assets/2026-12-23-sign-plc/designer.png)的 S7 和 Modbus 同名变量分别显示 23、21，进度 72%，状态位与枚举正常。暂停[双车仿真](code-changes/assets/2026-12-23-sign-plc/running.png)后修改模拟设备的采样倍率，速度从 9.6 更新到 19.2 mm/s，[停采](code-changes/assets/2026-12-23-sign-plc/stopped.png)后失效，恢复后回到 9.6。已验证刷新恢复、隐藏场景断开、[单模线](code-changes/assets/2026-12-23-sign-plc/single-bind.png)、[地图 JSON 与预览](code-changes/assets/2026-12-23-sign-plc/map-bind.png)和[窄屏布局](code-changes/assets/2026-12-23-sign-plc/narrow-ui.png)。页面无未捕获异常。未连接现场真机，未修改在用配置。
- 信息牌与通讯编辑器专项 18/18 通过。Vite 构建 152 模块通过，已将验证版本同步至源目录 wwwroot 供 5174 预览，入口 index-D-3zVsNE.js，保留原静态资源，未更新发布包。并行开发中的全量前端测试本次 251/257，余下 6 项涉及翻转轨 2 项、提升轨参数 2 项、附件导引投影 1 项、T 支线坐标 1 项，未修改其他轨道行为或断言。
- 验收时 5174 的后端代理目标 30010 仍未启动。已在 5174 验证[离线提示](code-changes/assets/2026-12-23-sign-plc/offline.png)、手填引用、刷新保留和切回仿真。下一步待实际采集服务和点表就绪后核对设备 ID、变量名、状态位、单位和读数。后续构建以当时工作区源码为准。

## 2026-12-22 同图多线路与旋转切轨的适配范围

- 用户确认同一张地图可以有多条独立运行的线路，摩擦板线路和齿轮齿条板线路可以同图共存。每条线路及其分支、切轨只使用一种板型。小车分摩擦驱动和齿轮齿条驱动两类，只能在匹配的线路上行驶。
- 用户最新确认，现有旋转切轨 A（左转分岔，`rotation-left`）和 B（右转分岔，`rotation-right`）均仅适配摩擦板，齿轮齿条板线路不能选用这两款切轨。限制适用于两款整件，与单件的直行 A 口、分支 B 口无关。用户说明 B 型的台阶结构不适合驱动齿轮通过，A 型的具体原因尚未说明。
- 源码核对结果与部件库截图的型号对应一致。`trackRegistry.js` 目前给两款都指定摩擦板，`rotationTrack.js` 仍用左转件镜像生成右转件。下一步在板型兼容性校验中覆盖两款切轨，确保齿轮齿条板线路在编辑和导入时均排除这两款。其余切轨变种仍需逐项确认。
- 两类轨道都有安装附件组，包含 RFID、二维码、Mark 和光电。`railPlates.js` 已分板型定义安装规则，摩擦板 Mark 顶装，销齿轨 Mark 侧槽安装，销齿轨二维码安装规则尚未接入。
- 设计建议为每条线路保存独立编号和板型，轨段与小车归属线路，在同一线路内进行端口吸附、自动闭合与寻路。车辆驱动类型与单头、双头、倒吊等结构分别记录。此次仅更新设计依据，未改业务代码。

## 2026-12-22 两段伸缩式双轨切轨（部件库单件已实现）

- 用户口述并确认了三阶段动作。新款与原双轨平移切轨用途相同，采用两段传动是为了减小收回时的横向占用宽度，同时保证主轨能伸到机台。
- 收回时主轨对准主干道，副轨靠近主轨。第一段由伺服带两轨同步横移，间距保持不变，直到副轨对准主干道。第二段副轨停在主干道位置，气缸只将主轨继续推向机台，拉大两轨中心距，直到主轨对接机台。
- 用户补充确认回程顺序灵活。可以先收气缸再由伺服收轨，也可以先由伺服收轨再收气缸，还可以两者同时收回。三种方式最终都恢复到主轨对准主干道、主副轨靠拢的状态。
- 部件库「轨道 → 两段伸缩式双轨切轨」对应 `track-telescopic-transfer`。`telescopicTransferTrack.js` 复用 `dualTransferTrack.js` 的工字轨和横移架，气缸行程仅叠加在蓝色主轨上，停车 Mark 跟随主轨。橙色副轨只随伺服横移。只展示两根轨道和 Mark，隐藏传动件和支撑。不改变普通双轨、地图、监控或单件预览，不向设备发指令。
- [离线交互预览](code-changes/assets/2026-12-22-telescopic-transfer/preview.html)可分步横移、扩距、收回，也可选择回程方式后演示一轮，支持中途暂停和继续。默认先收气缸。先收伺服时，主副轨保持展开间距一起回移，随后气缸单独收回主轨。见[伸出三阶段](code-changes/assets/2026-12-22-telescopic-transfer/positions.png)和[三种回程对比动图](code-changes/assets/2026-12-22-telescopic-transfer/return-modes.gif)。
- 轨长沿用普通双轨的示意值 600 mm。为演示收窄，暂将 400 mm 总行程分成伺服 200 mm、气缸 200 mm。收回时中心距等于伺服行程，完全伸出时等于两段行程之和。每段 1.1 秒，段间停留 0.5 秒，整轮在机台位置停留 1 秒。下一步按现场实测值校正中心距、两段行程和节拍，未核验载车净空。
- 定向 Node 57/57，包含逐帧主副轨位置、Mark、不同长度的两段行程、三种回程和暂停检查。[Edge 部件库及离线预览验证](code-changes/assets/2026-12-22-telescopic-transfer/verified/browser-report.json) 25/25，包含窄屏和切回普通双轨。隔离 Vite 构建通过，未覆盖共享 wwwroot。最终全量 Node 264/266，仅 `flip-track-view.test.mjs` 第 89、136 行仍预期翻转轨旧送出与回座流程。

## 2026-12-22 部件库新增上下双排销齿直轨

- 用户照片和最新说明确认，车载驱动齿轮水平旋转，同一根轨道上、下两面都要有圆柱销，两面均能供车行驶。以此取代仅上面一排的初步理解。
- 部件库「轨道 → 齿轮齿条直轨」对应 track-pin-rack。pinRackTrack.js 创建中间铝型材、上下两套夹板、背板、销排和沉孔螺钉。提供上排近景、下排近景和重置视角。只展示轨道，未接入工字轨地图、车模、设备或调度。白色侧条仅按照片示意。
- 示意轨长 480 mm，上下各 40 根竖直销，直径 7 mm，节距 12 mm，端部留半节距，夹板间距 16 mm。两排开口暂按同侧，沿轨对齐。下一步先确认下排的开口方向，再按实测校正截面、销径、节距与齿轮间隙。还未验证真实齿形和传动。
- 部件库与伺服三向切轨测试 37/37 通过，已逐销检查两个高度的侧向开口及销间空隙。全量 Node 235/237，剩余两项为翻转轨旧流程断言。隔离生产构建通过，Edge 已验证完整部件库与[离线交互预览](code-changes/assets/2026-12-22-pin-rack/pin-rack.html)的上下近景、复位和切回工字直轨，未覆盖运行服务的 wwwroot。[全景](code-changes/assets/2026-12-22-pin-rack/full.png) · [上排](code-changes/assets/2026-12-22-pin-rack/detail.png) · [下排](code-changes/assets/2026-12-22-pin-rack/lower.png)

## 2026-12-22 信息牌前三阶段和通讯变量接入核对

- 用户选 B 自由布局方案。双车闭环、单模线和地图编辑均有「信息牌设计」，轨段与附件按安装位置显示，车牌随车。轨道默认常驻，车辆默认点击显示 30 秒，可改 60 秒或自定义时长，重复点击重计时。模板支持文字、动态文本、数值、状态灯、进度条、枚举文本和分隔线。内置场景按浏览器分别保存，地图的 `signs` 随 JSON、存档和撤销重做保留。旧地图无需增加空字段。保留设备监控和单件预览。
- 通讯侧的「变量管理」在「通讯配置」各设备下。2026-12-22 23:47 至 23:52 核对时，5174 本机预览能加载网页，但通讯配置页报 500，/api/plc/config 和 /api/plc 都返回 500，代理目标 127.0.0.1:30010 拒绝连接。此结果仅描述检查时的本机服务。没有更改在用配置、部署版本或启动现场采集。
- 用 RgvCollector-PLC-20261222-win-x64 后端、独立临时目录和本机模拟器复测。分别搭配包内前端、5174 当时使用的前端及工作区拆分后的隔离构建，Edge 均能看到两台设备共四个正常变量、采样时间刷新和跳转监控。[S7 点表](code-changes/assets/2026-12-22-signs-plc-check/variables.png) MW100、MW104 单次读 6 字节，显示 23 和 9.6 mm/s，[Modbus 点表](code-changes/assets/2026-12-22-signs-plc-check/modbus.png) M100、M104 单次读 5 个寄存器，显示 21 和 72。[设备监控](code-changes/assets/2026-12-22-signs-plc-check/monitor.png)读数一致。tests/plc-integration.mjs 的管理、正常及停用场景均通过，包含坏点、断线、恢复和过期保护。模拟结果不能证明现场 PLC 已连通。
- 三版[信息牌设计器](code-changes/assets/2026-12-22-signs-plc-check/signs.png)均仅有仿真字段和仅保存的预留标识。DemoView 和 SingleModeLineView 的 resolveSign 仍取本地仿真值。工作区拆分后的 App.vue 离开监控时会关闭当前标签的实时订阅。下一步可按设备 ID 与变量名复用现有只读快照，为绑定了变量的牌面单独订阅，验证无效、断线、过期和重连显示。现场点表及读数仍待确认。
- 本次 Node 信息牌 8/8、通讯编辑器 4/4，隔离 Vite 构建 141 模块通过。另用隔离浏览器验证了[附件常驻牌](code-changes/assets/2026-12-22-signs-plc-check/attachment.png)、[760 像素宽设计器](code-changes/assets/2026-12-22-signs-plc-check/narrow.png)和旧地图往返，页面异常为 0。该组仅验收前端仿真。

## 2026-12-22 倒吊式升降天车去除车身标识

- 按用户最新决定，去掉两侧灯窗旁的文字、机罩车号和 Logo，取代上次按现场照片保留标识的外观。部件库说明及离线预览标题也去掉车号。保留蓝灯、竖向绿灯、吊板指示灯、白色皮带、安装板及升降动作。
- 部件库 Node 回归 33/33，生产构建 136 模块通过。Edge 部件库天车专项 14/14、离线预览 8/8 通过。已核对[新版截图](code-changes/assets/2026-12-22-suspended-rgv/suspended-rgv.png)和[离线预览](code-changes/assets/2026-12-22-suspended-rgv/倒吊式升降天车.html)，原链接也指向相同内容。尺寸和行程仍按原示意，后续待实测后校正箱体接口与净空。

## 2026-12-22 漫反射传感器收窄

- 用户反馈传感器太宽，希望更接近其提供的窄型西克外观。共享 `trackAttachments.js` 将壳宽由 16 mm 改为 **12 mm**、厚度由 12 mm 改为 **9 mm**，壳体长度仍 28.5 mm，含接头名义总长仍 39.5 mm。以上为根据外观反馈选用的展示尺寸，具体型号和实物规格未确认，不表示精确复刻某款产品。
- 光学窗、顶盖、侧面细节、标牌和指示灯按新壳宽调整；孔距从 9 mm 收至 6 mm，并缩小孔圈与螺钉，托板外侧随壳体收紧。仍锁在轨道侧边，发射与接收面向上；光学轴横向位置保持 ±80 mm，前表面高度保持，未缩放整个附件组。RFID 30×20 mm、二维码和 Mark 保持此前决定。
- 验证：部件库、地图附件、单段 3D 安装及页面拆分 **49/49 通过**，包含 12×28.5×9 mm 实测几何、左右朝上、支架/翼缘不遮光，以及两类车模光路命中。`npm.cmd run build` 成功，Vite **136 modules**，产物写入源目录 `wwwroot`，主文件 `assets/index-BJrM_m7G.js`、`assets/index-1Ln6KyPd.css`，主包体积提示仍为非阻断。
- 已在内部浏览器 5174 部件库确认窄型单件及轨道安装示意正常显示；截图 `code-changes/assets/2026-12-22-attachment-upward-qr/sensor-narrow.jpg` 与 `sensor-narrow-mounted.jpg`。下一步由用户检查外形比例，现场型号、安装净空和实际检测效果仍待确认，仅前端仿真。

## 2026-12-22 地图编辑内的单段轨道 3D 附件安装

- 用户明确工字轨上方装 Mark，中间腹板贴 RFID，传感器本体与支架都固定在轨道侧边，左右可选。左右以面向所选路径终点为准。当前共享传感器以侧板固定在下翼缘外侧，支架折向轨旁，光学面朝上。新地图传感器使用 `rail-side`，显式 `rail-underside` 的旧底装件保留，可在 3D 中单独改为侧装。按本次验收时的共享部件库，RFID 薄卡 30 × 20 × 0.8 mm，Mark 码片插入上翼缘纵槽，沿轨 30 + 1 + 30 mm。卡片厚度、支架尺寸和安装净空仍为示意。
- 在地图编辑新建或选中轨段后，点右侧顶部「3D 安装附件」、分类「3D 添加」或已装的二维图标。按需载入 `AttachmentEditor3D.vue` 与 `attachmentStage.js`，只显示这一段。支持上方、左侧、右侧、全景、看近景，沿高亮带点击放置或拖动，编辑编号、路径和里程，切换侧别、删除与取消。编辑草稿不改地图，应用时只提交一次，回到原图可整次撤销。保留二维拼接、点位概览、拖动调整里程和 RFID 批量导入，包含共享部件库现有二维码选项。
- `trackAttachmentPlacement.js` 与 `DemoView.vue` 共用路径采样与挂载。横移跳点不计里程，活动段附件跟随轨道，左弯轨抵消根节点镜像。二维图标仅做一次坐标变换，缩小时用引线错开侧装件与空闲端口。没有改变设备监控、单件预览入口及真实设备控制。
- 验证通过。新增 `web/tests/map-editor-install-3d.test.mjs` 5/5，含所有已注册模型的端点、中间点、侧向和运动挂载检查。地图附件、RFID、部件库及页面拆分联合回归 58/58。全量 Node 226/228，剩余 2 项是 `flip-track-view.test.mjs` 第 89、136 行仍按旧送出与回座阶段断言。隔离 Vite 生产构建 135 模块通过，有主包体积提示。已核对 5174 本地预览可加载安装组件。使用 `web/tests/map-editor-install-browser.mjs` 对源目录 wwwroot 进行隔离 Edge 回归，21/21，前端异常和控制台错误均为 0，覆盖直轨实际点击放置、拖动、侧别、撤销重做、取消、校验、整图预览、保存恢复、JSON 导入导出与窄屏。见[检查报告](code-changes/assets/2026-12-22-attachment-install/browser-verify.json)和[传感器右侧安装近景](code-changes/assets/2026-12-22-attachment-install/04a-sensor-close.png)。
- 边界与下一步。只做前端仿真，未联动真实设备。按注册路径里程定位，尚未核验现场支架尺寸、感应距离、轮组间隙和附件互相干涉。下一步按现场图纸复核，尤其是弯道贴合和切轨活动范围。浏览器直接点装验收以工字直轨为主，其余轨型的数值回归不能代替逐件目视验收。

## 2026-12-22 定位贴尺寸、二维码附件与传感器向上检测

- 用户最新决定：RFID 改为 **沿轨长 30 mm × 高 20 mm**，继续竖贴工字轨中间腹板。新增独立「二维码定位贴」，与 RFID 共用腹板安装区域、沿轨吸附路径、左右侧、编号/里程与辅助小车定位用途，供使用不同识别方式的小车选择。二维码外形暂沿用 30×20 mm；两类贴片厚 0.8 mm、胶层 0.15 mm 仍为展示假定。本条取代早期 RFID 150×60 mm 或 150×90 mm 记录。
- 部件库「安装附件」现在有 RFID、二维码、Mark、传感器四件。`trackAttachments.js` 共用定位贴几何，二维码使用已锁定版本的 `qrcode-generator@2.0.4` 按附件编号生成黑白 DataTexture，保持正方形码面与四模块白色静区，支持 UTF-8 编号；纹理在切换和卸载时释放。二维码安装图元、3D 高亮、近景、地图校验、保存和 JSON 往返均接入 `qrcode` 种类，旧图缺少此数组仍可读。RFID 与二维码各有批量导入入口，共用 TXT/CSV/JSON 解析、起始里程/间距及单次撤销，二维码也接受含 `qrcode` 数组的 JSON。
- 用户指出原传感器只照到支架，明确必须锁在轨道侧边、向上照到车头和车板。现将光学面的局部 +Z 转至轨道 +Y，左右及旧图底装均保持朝上；安装板锁在下翼缘外侧边，折弯托板从下方支承，本体在轨侧下部，避开车头通过空间。光学轴位于轨道中心两侧 ±80 mm，超出翼缘边缘 26 mm，仍落在现有双头及窄型单头车的车板投影内。按用户新参考图增加金属螺纹接头，代替此前示意线缆，保留蓝壳、红窗、双透镜、调节件和安装孔；具体现场型号、感应距离、支架尺寸仍未确认。
- 验证：全部 `map-editor*.test.mjs`、部件库和页面拆分合计 **152/152 通过**。新增检查覆盖 RFID 实测 30×20 mm、二维码与 RFID 相同安装面和导引、编号码面/静区、地图 JSON 与批量撤销；传感器覆盖左右侧、旧图安装、轨道旋转及两种车体经过位置，发射与接收透镜中心和四周采样光线首先命中小车，未命中支架或翼缘。这是现有前端几何验证，未做现场光电检测或设备安全联锁验证。
- 已成功生产构建，Vite **135 modules**，产物更新 `src/RgvCollector/wwwroot`，最终主文件 `assets/index-BjVIwfrl.js`、`assets/index-CbBu_rhg.css`，主 JS 存在非阻断体积提示。使用内部浏览器打开并在最终构建后刷新 `http://127.0.0.1:5174/#/parts`，确认附件分类四件、RFID 新尺寸文字、二维码单件/腹板安装，以及传感器朝上单件/侧锁安装均正常显示。检查截图在 `docs/code-changes/assets/2026-12-22-attachment-upward-qr/`。未使用用户电脑的 Edge。
- 下一步由用户继续审查附件外形和比例。完整地图拖拽手感及现场安装、定位识别效果尚未验收；小车实际扫码/读 RFID 的协议及现场安全判定未接入，当前仅前端仿真。Mark 的 30/1/30 mm 结构及监控、单件预览继续保留。

## 2026-12-22 倒吊式升降天车与白色皮带吊板

- 依据用户口述和现场照片绿框（010 号车），车身常态倒挂于高架工字轨，升降电机收放白色皮带，吊板保持水平。当前只做车身和一块平板安装板，后续箱体作为独立负载固定在板底。绿框外的蓝箱、设备及交互动作留待后续。
- 「部件库 → 小车 → 倒吊式升降天车」对应 rgv-suspended。suspendedRgv.js 复用双头车轮组和内框，单独装配白色走行罩、蓝色灯窗、浅灰色机罩、竖向绿灯、010 车号及黑色吊板端部指示灯。电机、两根轴和卷筒收在机罩内。板底中心 suspended-payload-mount 保持正向，未来箱体以自身顶面中心挂载、向下延伸。默认斜仰视，可下放、收起、暂停、继续和中途反向。仅前端演示，未接入行走调度或真实控制，原车模、监控和单件预览保留。
- 照片只能判断相对比例。演示暂按四点悬吊、白带宽 6 mm、黑色安装板长 450 × 宽 228 × 厚 22 mm、升降行程 240 mm、初始下放 144 mm、完整单程 3 秒。820 mm 直轨仅供取景。内部传动、铭牌细节、灯位、背面、孔位和尺寸均为示意，下一步结合侧面或底面照片及实测值校正，再核对箱体接口与运动净空。
- 验证通过前端生产构建（135 模块，主包体积提示），wwwroot 已更新。本地 5174 预览可见新版。部件库、页面拆分、单模线及滚转专项 56/56，完整 Node 回归 229/231，剩余 2 项为 flip-track-view.test.mjs 旧送出/回座流程断言。几何检查覆盖四带端点、出带槽、夹座收起间隙和挂点全行程。真实 Edge 的天车单件专项 14/14、离线 HTML 专项 8/8，无未捕获异常或控制台错误。截图、报告及离线预览见 [天车验证目录](code-changes/assets/2026-12-22-suspended-rgv/)。

## 2026-12-22 RgvCollector 通讯配置、变量管理与只读监控

- 用户确认 Windows 部署，复用原 VisionMaster 通讯库，首批支持西门子 S7、Modbus TCP，要求 M100 和 M104 一起读。原库未修改，项目内 `lib/VisionMaster/VM.Communication.dll` 与 E 盘 Release 构建产物已核对一致。新协议实现 `IDeviceProtocol` 即可由项目程序集扫描注册，可选提供表单描述和离线读段预览。
- 侧栏「通讯配置」支持多设备、编辑点表、批量粘贴、倍率偏移、状态位、逐点合并开关、实时质量及跳转对应设备监控。预览由 DLL 的 PollBatchPlanner 使用内存连接执行，页面编辑和预览不建连。整表校验和版本检查通过后原子保存至运行目录 `config/plc.json`，变更的连接重载，其他连接保持。新部署默认停用。仅有效变量映射到监控与 3D 遥测，断线或过期撤回状态。前端仿真、单件预览继续保留，没有 PLC 写入功能。
- 依据为本机回环模拟器和 Windows x64 发布包实测。Modbus 示例配置 FC03、M0 零基偏移 0，M100、M104 两个 UInt16 每轮一条请求，起点 100、数量 5，分别解码 21、72。S7 的 MW100、MW104 每轮读 6 字节。另验证 FC01 位区偏移、跨区分段、独立读、恒值、坏点、超时重连、配置冲突、局部重载、删除及关闭。浏览器验收示例、Excel 粘贴、合并预览、保存、双设备同时在线与监控跳转，缩放后的速度显示 9.6 mm/s。
- Release 编译无警告和错误，Vite 构建通过，主包大小有提示。通讯编辑器测试 4/4 通过。全量前端 231 项通过 229 项，剩余两项为既有 `flip-track-view.test.mjs` 对旧送出及回座阶段的预期。交付目录 `release/RgvCollector-PLC-20261222-win-x64`，未替换在用服务。
- 未决与下一步见 [通讯配置说明](PLC通讯配置与变量管理.md)。现场 M 区功能码、基址、连续可读范围、字序和实际点表待核对，普通新建连接默认不推断 M 映射。尚未连接现场真机，后续按设备手册逐台核对只读采样与 3D 绑定。

## 2026-12-22 顶升双皮带同步轮减半、带体减薄

- 用户看过上一版近景后要求轮径减半、带体再薄一些。以本条为准，八个同步轮直径由 0.144 改为 0.072，带厚由 0.020 暂调为 0.014，均为场景单位。单带宽 0.16、组内中心距 0.32、净隙 0.16、轴心 X ±0.41 和升降行程保持不变。
- `payloadRegistry.js` 同步缩小齿槽、轮面开孔、轮毂、驱动轴和电机，减薄导向梁及防滑条。下带距台面仍为 0.032，轮速和环带周期按新半径计算。仅前端仿真，保留监控和单件预览，未向设备发送指令。
- [同角度对比图](code-changes/assets/2026-12-22-belt-width/pulley-comparison.png)及[离线交互预览](code-changes/assets/2026-12-22-belt-width/preview.html)已更新，旧版保存在同目录 before-resize/。验证通过，Node 定向测试 37/37，含轮面开孔与整圈 240 步净空检查。Edge 部件库模拟数据检查 5/5，离线预览 10/10，隔离生产构建 135 个模块通过，主包仍有体积提示。共享预览 5174 端口已提供新版轮组。
- 带厚和配套支架、电机比例为演示取值，未做现场机械校核。下一步结合近景反馈或实测尺寸校准。

## 2026-12-22 顶升双皮带加宽、组内扩距与同步轮包覆

- 用户确认单带由 0.10 加宽 60% 至 0.16，随后明确同组两条带整体分开，保留加宽后的带宽。两组中心仍为 Z ±0.68，组内中心距暂取 0.32，四条带中心为 −0.84、−0.52、0.52、0.84，带面净隙 0.16。这里均为场景单位，取代旧版间距及此前误标的米、毫米口径。
- `payloadRegistry.js` 的带体用两段直线和两端半圆挤出成环。同步轮直径暂取 0.144、有效宽 0.16、带厚 0.02，轴心 X ±0.41，两侧增加齿形端面、轮毂和轴头，导向梁缩短以露出轮廓。两组各用一台外置电机和一根共用轴。绿色细线沿环带延伸，防滑条沿上带、轮端和下带循环。升降范围与操作接口不变。
- `partModels.js` 仅对这一项按载荷高度与顶升行程取景，保留车体与直轨。离线交互预览见 [顶升双皮带](code-changes/assets/2026-12-22-belt-width/preview.html)，可选同步轮近景、斜视和俯视。实际部件库截图及报告见同目录 `after/`。
- 验证通过。部件库与双皮带定向 Node 35/35，含 240 步整圈轨迹、带厚与间距检查。Edge 部件库定向 5/5，离线预览 10/10，隔离 Vite 生产构建 134 个模块通过，主包有体积提示。核对时业务 wwwroot 的主 JS 与本次构建一致。仅前端仿真，未启动设备或发送指令。
- 轮径、齿形、组内间距和电机安装为展示假设，未做真实齿合与现场机械校核。下一步按侧视和俯视反馈核对比例，有实测尺寸后再校准。

## 2026-12-22 安装附件模型修正与上机检查构建

- 依据用户最新两张图片及口述修正共享附件模型，本条取代早期附件几何尺寸描述：RFID 为贴在工字轨中间腹板侧面的薄卡；Mark 插在上翼缘纵向槽缝中，沿轨方向为 30 mm 台阶 + 1 mm 净缝 + 30 mm 台阶，总长 61 mm；传感器按西克漫反射光电的外形细化，包含蓝壳、红色光学窗、双透镜、两个安装通孔、调节件、指示灯、线缆及板式支架。
- 共享几何位于 `web/src/components/track-models/trackAttachments.js`。RFID 暂按 150×60×0.8 mm、胶层 0.15 mm；Mark 厚 1 mm、外露高 12 mm、插入 3 mm；传感器暂参考 WTB4 外形尺寸，壳体 16×28.5×12 mm。只有 Mark 的 30/1/30 mm 为用户明确规格，其余尺寸、具体传感器型号和支架尺寸仍待现场确认。传感器默认侧装 `rail-side`，保留旧地图 `rail-underside` 兼容。
- 部件库「安装附件」保留三个单件模型，新增「查看安装位置 / 只看附件」切换；安装示意按需加入 220 mm 参照轨道并重新取景，释放时包含隐藏轨道和标签纹理。传感器单件默认从光学面取景。地图和部件库共用这些几何。
- 本轮验证：部件库、地图附件及页面拆分定向 Node 回归 **39/39 通过**，覆盖附件实际几何、安装位置、左右朝向、参照切换与资源释放；浏览器检查脚本通过语法检查，未运行浏览器交互或目视验收。目录覆盖测试改为逐项核对现有共享注册表，兼容工作区已加入的双轨平移模型。
- 用户要求构建供上机检查，已执行 `npm.cmd run build` 成功，Vite **126 modules**，产物更新 `src/RgvCollector/wwwroot`：`assets/index-D_Fy3KWz.js`、`assets/index-DZW7LeND.css`。存在主 JS 包大于 1500 kB 的非阻断体积提示。已启动该生产产物的本地预览 `http://127.0.0.1:5174/#/parts`（启动 PID 30464），首页、JS 与 CSS 均 HTTP 200。未启动或重启后端；检查时 30010 未监听，预览日志的 API/WS 连接失败不属于模型构建失败。
- 下一步由用户进入「部件库 → 安装附件」检查三种外形及安装示意；地图吸附拖动验收仍暂缓，不能把本次构建与 Node 结果当作浏览器或现场验收。

## 2026-12-22 伺服三向切轨（部件库单件动作演示）

- 用户确认第一版草图的三轨排布和弯曲方向，要求按现有部件库只演示动作，去掉下方的电机等机构。部件库「轨道 → 伺服三向切轨」只画三根工字轨，隐藏该单件的远处地面投影，不画转盘、支座、驱动件、小车或外部固定轨。保留原有切轨和单件预览。未接地图、监控、调度或真实设备。
- `servoThreeWayTrack.js` 复用 `curveTrack.js` 的工字轨扫掠截面，橙、青、蓝色带区分左弧轨、直轨、右弧轨。共同父节点绕直轨中点的 Y 轴整体转动。尺寸暂沿用草图的 960 mm、R300 和 115 mm 切线直段，未确认为实测值。
- `partModels.js` 默认 0°，支持 −90° 左转、0° 回中、+90° 右转。左右互切时先回中短停。「演示一轮」从中位按左、直、右、直执行，手动选择可中断。90° 用时 1.1 秒，停留 0.5 秒，均为演示参数。见[离线交互预览](code-changes/assets/2026-12-22-servo-three-way/preview.html)和[部件库三工位截图](code-changes/assets/2026-12-22-servo-three-way/three-positions.png)。
- 三向切轨、部件库、双轨平移、页面拆分定向 Node 50/50。Edge 关闭热更新后[定向检查 17/17](code-changes/assets/2026-12-22-servo-three-way/browser-report.json)，含跨侧回中、整轮、离线预览和模型切换，无控制台错误或未捕获异常。早期一次缩至 760×900 后立即截图出现空画布和 WebGL 帧缓冲警告。等视口稳定后复测，取样前后两次截图均可见三轨，未再出现该警告。隔离 Vite 构建 137 个模块通过，主 JS 有体积提示。全量 Node 234/236，剩余为既有 flip-track-view.test.mjs 第 89、136 行的旧送出回座预期。本次未覆盖共享 wwwroot 或重启服务。
- 下一步根据用户看过单件动作后的反馈调整。现场尺寸、转速和车辆状态待确认，当前只展示轨道转动。

## 2026-12-22 伺服三向切轨（第一版渲染草图）

- 据用户口述和手绘示意，另有一种切轨由下方伺服电机驱动旋转。常态为中位 0° 对接直轨，−90° 对接左轨，+90° 对接右轨。从左轨切至右轨时先回中对接直轨，再转至右位。角度按用户给出的伺服正负号记录。
- 用户进一步明确，左、右轨均为弧形轨。左弧轨、中间直轨、右弧轨装在同一套旋转机构上，由下方伺服电机带动整个机构转动。三根轨道同步转过相同角度，彼此的相对位置保持不变。此前把两条弧轨理解为固定支路的推测作废。
- 用户确认旋转轴心在中间直轨正中心。已按此绘制[中位透视图](code-changes/assets/2026-12-22-servo-three-way/servo-assembly.png)、[三工位俯视图](code-changes/assets/2026-12-22-servo-three-way/servo-positions.png)和[电机轴线正视图](code-changes/assets/2026-12-22-servo-three-way/servo-front.png)。只生成独立草图，未改应用、监控、单件预览或设备控制。
- 暂按俯视图上方为公共来轨，0° 位两弧轨左右镜像，靠近直轨的两端朝下，另外两端分别朝左、右。沿用 railProfile.js 的工字轨截面，直轨暂取 960 mm，两弧轨暂用 R300 四分之一圆加 115 mm 切线直段，圆形支座、底部驱动外形与彩色识别线仅作示意。
- 已核对三种姿态共用同一旋转中心，按图示方向旋转后选中轨道的入口中心及切向重合。未画外部固定轨，未验证现场接口及旋转净空。下一步先请用户确认中位时两条弧轨的朝向与排布，再核对实物尺寸及切换时小车位置。

## 2026-12-22 双轨平移切轨已接入部件库与地图，移除全部支撑

- 用户描述的动作顺序为 1 号位主轨接通主干道，小车驶入主轨并在 Mark 处停稳，随后切轨载车横移至 2 号位。到位后主轨对接内侧机台，副轨接通主干道，供其他小车直行。
- 用户最新要求取代此前的支撑示意。双轨平移切轨（`dual-transfer`）复用工字直轨，只保留蓝色主轨、橙色副轨及随主轨移动的停车 Mark。已去掉导向梁、导向条、横梁、轨座与滑块。两轨用同一分组等距横移，部件库与地图 3D 取景包含完整行程。[单件往返动图](code-changes/assets/2026-12-22-dual-transfer/motion.gif)与[两个位置对比](code-changes/assets/2026-12-22-dual-transfer/two-positions.png)。
- [地图编辑](code-changes/assets/2026-12-22-dual-transfer/editor.png)可从 2 号位主轨前端或后端延伸支轨。两个主干道端口及两个支轨端口固定，预览切换位置不改保存数据。单根轨长默认 600 mm，中心距与行程默认 400 mm，均为可调演示值，Mark 默认居中。机台后续作业和回程条件不在本次范围。下一步有实测数据时再校正尺寸及停车点。[示例地图](code-changes/assets/2026-12-22-dual-transfer/dual-transfer-map.json)。
- 双轨专项 8/8，隔离 Edge 页面检查 15/15，另逐帧核对 1→2→1 号位往返。全量前端测试 231/233，仍有两项翻转轨旧送出和回座流程断言失败。生产构建通过，主包有体积提示，已更新源目录 wwwroot，核对 5174 预览加载新模型。保留监控及单件预览，仅前端仿真，未向设备发指令。

## 2026-12-22 部件库新增安装附件分类与单件预览

- 用户最新决定：暂缓地图附件拖动的网页操作验收，先在部件库新增名为「安装附件」的分类，分别查看 RFID、Mark、传感器的当前 3D 模型，再讨论外形修正。
- `catalog.js` 新增 `attachment` 分类及 RFID 卡片、Mark 片、传感器（含支架）三张卡片，目录共 18 个模型；复用部件库原有单件舞台、旋转、缩放、取景与释放流程，附件预览单独展示本体，传感器同时显示支架和感应端。
- 新增共享工厂 `components/track-models/trackAttachments.js`，由地图 3D 和部件库共同调用。原地图中的颜色、尺寸、局部安装高度、左右侧及几何结构保持原样，以便用户检查同一套现有模型。当前尺寸均为演示示意：RFID 150×90 mm、厚 6 mm；Mark 130×80 mm、厚 5 mm；传感器本体 90×70×90 mm，支架横向 230 mm、折返 80 mm，杆半径 7 mm；这些不是已确认的现场规格。
- 验证：部件库、地图附件、页面拆分 Node 回归 **36/36 通过**，覆盖 18 件全部构建/释放、附件尺寸及支架/本体/感应端组成；浏览器脚本分类/计数同步到新目录并通过语法检查，本次未执行浏览器交互验收。Vite 生产构建 **111 modules** 通过，前端产物已更新 `src/RgvCollector/wwwroot`；5174 本地开发预览已重新启动。未更改设备控制或后端。
- 未决与下一步：由用户先在「部件库 → 安装附件」逐件审查外形、朝向和比例，再根据反馈修正共享模型；地图附件添加、拖动、撤销/重做的浏览器验收仍未完成，不能以本次 Node 检查替代。

## 2026-12-22 服务资源只读展示

- 用户提出查看当前服务系统信息，包括内存占用；在现有「服务配置」页的「运行信息」下新增「系统资源」卡片，不增加侧栏入口，不影响设备监控与部件库单件预览。
- /api/status 增加只读资源快照：服务进程工作集/私有内存/托管内存/GC 堆、按上次状态采样区间计算的进程 CPU、线程/句柄数、主机总内存/可用内存、处理器数、运行时/系统/架构/PID，以及程序所在磁盘总量/已用/可用。Windows 主机内存使用 GlobalMemoryStatusEx；其它平台回退为 .NET 运行时可用量估算并在界面标明来源。页面沿用全局 5 秒 /api/status 刷新。
- 验证：Debug 与 Release dotnet build RgvCollector.sln --no-restore 均 0 警告/错误；新增资源契约与页面测试 2/2；隔离 Vite 构建 110 modules 通过。完整 Node 测试 194 项中 192 通过，2 项为既有 flip-track-view.test.mjs:89-144 仍期待旧送出/回座阶段，与当前原位翻转实现语义不符。
- 边界：前端生产构建已写入 src/RgvCollector/wwwroot，后端 Release DLL 仅构建未替换正在运行的服务，因此当前服务进程尚未提供新资源字段；需要通过常规服务更新/重启流程加载后端改动。资源数据是服务进程/主机的只读观测，不含温度、GPU 或详细磁盘分区监控。

## 2026-12-22 地图编辑闭环改长与打开端口

- 用户选择 B：已装配直轨在闭环中改长时，允许显式保留一个已连接端、打开另一端，再由用户重新闭合；不静默把长度差分摊给其它轨道。
- `trackRegistry.js` 新增 `updateStraightLengthWithOpenPort`：仅支持无 T 支线的普通直轨；校验轨长范围、RFID/Mark/光电点位及现存连接；锚定所选端并让另一端成为空闲口。`MapEditor2D.vue` 仅在常规改长因闭环多路径约束被拒时显示“保留此端并改长”选择，仍经单次历史提交，可撤销。
- 轨长缩短后空出的缺口可用现有“一键闭合”补出精确短段，测试验证路线恢复可运行。轨长增加时会使另一端越过原配对端；系统明确提示先调整邻近轨段再闭合，自动闭合可能会缩回本次改长，不应报告为成功闭环。
- 验证：全部 `map-editor*.test.mjs` **106/106** 通过；隔离项目内临时目录后生产构建 **110 modules** 通过。首次构建的 esbuild 临时文件 Access denied 通过改用隔离 `TEMP/TMP` 目录解决。
- 下一步：浏览器确认闭环冲突时按钮出现、选择端后长度与缺口反馈正确，以及撤销能完整恢复闭环。

## 2026-12-22 RFID 批量导入与地图编辑入口收口

- 用户确认：RFID 是一串编号，应支持批量导入；「提升切轨演示」不属于地图编辑，应从地图编辑页面移除，提升轨模块与部件库演示保留。
- `web/src/components/map-editor/MapMarkerFields.vue` 的 RFID 区新增「批量导入」：可粘贴换行、空格、中英文逗号、分号、顿号分隔的编号串，也可选择 TXT / CSV / JSON 文件。先预览数量与前 5 条，再一次性追加到当前轨道点位；提交沿用地图编辑器单次历史操作，支持整批撤销。
- `web/src/components/map-editor/mapEditorRfidImport.js` 保留前导零、HEX 和超长 RFID 原文；JSON 支持字符串数组或对象数组，CSV 支持 `id,offset,pathId,label` 及单列编号清单。只有编号时可按起始里程与间距生成初始位置，仍可逐项编辑；重复编号、未知路径、非法/空白里程、越界、坏 CSV、非安全 JSON 数字均整批拒绝，不污染已有点位。无表头带引号 CSV 也可导入，闭引号后非法字符会明确报错。
- `DemoView.vue` 和 `MapEditor2D.vue` 已移除地图编辑中的「提升切轨演示」及「打开独立升降演示」入口、覆盖层、事件接线和死状态；提升轨模块拼装、属性参数、部件库目录与 `LiftTrackDemo.vue` 保留。地图编辑页面仍是左模块库 / 中地图画布 / 右轨道属性三栏。
- 验证：浏览器 `http://127.0.0.1:5177/#/mapeditor` 实测 3 条 `000001 / 000002 / E200000000000003` 预览并追加成功，前导零和长编号保留；重复导入整批拦截；一次撤销清除整批；地图编辑属性区 RFID/Mark/光电预留可见；地图编辑中两个提升演示入口均不存在。RFID 专项 **9/9**，地图编辑/页面/部件库联合回归 **42/42**，完整 Node 回归 **187 项中 185 通过**。
- 完整回归剩余 2 项仍为既有 `flip-track-view.test.mjs:89-144` 口径：旧测试期待已取消的 `RELEASE → DRIVE → RETURN → ATTACH` 送出/回座阶段；当前翻转轨实现按最新单轨原位翻转语义只走 `START_FLIP → RETURN_FLIP`。不属于本轮 RFID 或地图编辑改动。
- 依据/未决项：批量导入的起始里程和间距是前端布点初值，CSV/JSON 中的显式里程按所选路径中心线校验；真实 RFID 编码约定、现场安装里程与读卡器方向尚未确认。当前点位只保存地图元数据，不接真实 RFID 硬件或调度。
- 下一步：用户可直接在地图编辑器选中轨道，试用 RFID 批量导入及逐项校正；若现场清单有固定列名或定位基准，再按实际样表调整导入映射。监控和部件库单件预览继续保留。
- 生产构建：`npm.cmd run build` 成功，Vite **109 modules**，产物已写入 `src/RgvCollector/wwwroot`；仅前端仿真，未向真实设备下发指令。


## 2026-12-22 工字轨安装附件吸附编辑

- 用户确认：工字轨作为附件的安装基线；RFID 吸附轨道腹板（`rail-web`），Mark 片吸附上翼缘（`rail-top`），传感器吸附轨道下方（`rail-underside`），传感器附件由支架与传感器本体组成。附件数量不设限制；当前只保存前端地图数据，不联动真实设备。
- `AGENTS.md` 分工现改为主模型负责方案、实现、测试与验收，不再要求指定子模型或 Local 执行端。
- 新增 `web/src/components/map-editor/mapEditorAttachments.js`：将附件路径位置映射到轨道世界坐标，并支持任意旋转轨道的中心线投影、offset 累计和横向安装基线偏移。附件归属原轨道实例，沿轨 `pathId + offset` 兼容原地图 JSON；安装基线按附件种类显式保存，光电保留 side 字段。
- 地图编辑器选中轨道后显示腹板/上翼缘/下方三种彩色吸附导引；RFID 卡片、Mark 片以及“支架 + 传感器”图形显示于画布，可拖动至最近有效路径并实时预览，松开后单次进入地图撤销历史。属性面板仍保留精确里程输入和 RFID 批量导入；新增附件默认放在路径中点，可逐项拖到现场目标位置。附件不作为带端口的拓扑模块。
- `DemoView.vue` 的 3D 轨道实例组会读取附件数据：RFID 卡片位于腹板侧面、Mark 片贴近上翼缘、传感器由轨底附近的支架连接到传感器本体；附件作为轨道组子节点随轨道变换。高度由 `RAIL_PROFILE` 推导，几何仅为可视化示意。
- 数据校验拒绝与附件种类不匹配的显式 anchor；旧地图未含 anchor 仍可读写兼容。新增 `map-editor-attachments.test.mjs`，覆盖安装基线 JSON 往返、旋转路径投影、平移模块路径投影和 anchor 拒绝。
- 验证：地图编辑相关定向 Node 回归 **75/75 通过**；隔离 Vite build **110 modules** 通过，产物仅写 `web/.build-tmp/attachment-build`，未写业务 `wwwroot`。完整 Node 回归 **191 项中 189 通过**；2 项失败是已有 `flip-track-view.test.mjs` 对旧送出/回座流程的期待，与附件改动无关（源码现为原位翻转/逆序回转）。
- 待补：未在浏览器实测附件拖动手感、撤销/重做及导入导出；当前附件路径在弯轨按注册中心线分段定位，切轨 jump 不计入沿轨 offset。后续需在浏览器核对各种轨道与侧向安装效果。

## 2026-12-22 单模线端头切轨中点换线修复

- 用户反馈：单模线车辆驶到端头活动轨末端后才横移，车体与平行长轨出现穿模；期望车辆进入活动轨后在中点停稳，再开始载车横移。
- 几何依据：端头切轨默认活动轨长 470 mm、轨距 250 mm。原路径把 470 mm 全长走完后才生成 jump，车辆中心位于活动轨外端；现改为“端口 → 活动轨中点（局部 z=0）→ jump → 目标轨中点 → 端口”，车辆横移时位于活动轨中部，车长 230.4 mm 不再越过活动轨末端。
- 当前默认单模线演示路线长度由 **16360 mm** 调整为 **15420 mm**（每个端头切轨只计入两段 235 mm 半长直行）；右端 jump 世界坐标为 `(7945,106) → (7945,356)`，左端为 `(235,356) → (235,106)`。
- 变更源码：`web/src/components/track-models/trackRegistry.js` 的 `end-transfer.paths`；同步更新 `web/tests/single-mode-line.test.mjs` 的路径、跳点和路线长度断言。
- 验证：单模线专项测试 **8/8**；共享地图、3D 页面拆分、部件库相关回归 **113/113**；完整 Node 前端回归 **168 项中 166 通过**，剩余 2 项为已知翻转轨旧测试仍期待已取消的送出/回座流程（`web/tests/flip-track-view.test.mjs:89-144`）。
- 边界与下一步：本次只修正前端仿真路径和车体停留位置，未做现场机械净空、制动、锁止或 PLC 联锁验证；浏览器目视应重点确认车辆在两端活动轨中部停稳、车体不越出活动轨，再观察横移动画。

## 2026-12-22 顶升双皮带载荷模型视觉优化

- 仅调整 `web/src/components/track-models/payloadRegistry.js` 的展示几何与材质层次，未改载荷尺寸参数、动作 ID、升降范围、皮带位置或共享车模接口。
- 结构变化：平台面改为较深的承载色并增加横向加强筋/分区线；绿色高亮导向件改为低饱和金属色，只保留端辊标记、剪叉销轴和状态点作为绿色识别；每组两条带增加低亮度连续带面中线；每组新增一根短联轴杆和两只联轴端盖，表达一台电机带动同组双带；剪叉增加中心铰轴。
- 目的：降低整块灰色平台的视觉占比，避免四条绿色边缘被误认为平行铁轨，同时让输送带、剪叉和共用驱动关系更容易从截图中读出。
- 验证：部件库、提升轨和单模线定向回归 **50/50** 通过；完整前端回归仍为 **168 项中 166 通过**，剩余 2 项是已知翻转轨历史测试口径，不属于本轮改动。

## 2026-12-22 三轴设备与顶升双皮带结构细节补充

- 依据用户反馈，继续细化 `web/src/components/track-models/payloadRegistry.js` 中的三轴设备与顶升双皮带展示几何。
- 三轴设备新增机架型材边框、立柱槽口和角码、Z 导轨滑块与限位座、横梁端板和丝杠节距环、X 滑座承载块、Y 轴槽口及末端夹具安装层次。既有动作组、轴行程和挂载接口保持原值。
- 顶升双皮带新增底架边缘细节、剪叉臂加强板/轴套、执行器底座和警示标记、平台底部横梁与紧固件、输送端安装座和压板、减速箱细节。既有带面中心、剪叉范围、升降动作及皮带方向保持原值。
- 验证：`node --test web/tests/parts-library.test.mjs` **25/25** 通过；隔离临时目录的 Vite build **110 modules** 通过。真实 Edge 部件库回归已确认三轴动作和顶升双皮带升降/正反转动作均通过；整套浏览器脚本随后在无关的旋转切轨等待处超时，报告 **62 项通过、1 项未通过**，另有既存翻转轨卡片检查失败记录，故全套浏览器验收未完成。
- 当前只改前端展示模型，未改变设备动作或接入真实设备；模型新增细节仍是示意几何，缺少现场图纸、紧固件规格与实际净空数据。

## 2026-12-22 地图编辑器从空白建图、属性编辑与点位预留

- 用户反馈原地图编辑器一进入就是默认成品，无法从 0 到 1 建图，选中轨道后属性不够明显，且需要为 RFID、Mark、光电预留轨道点位属性。
- 当前编辑文档首次进入为空数组；内置双车 3D 演示继续独立使用示例闭环，不受编辑图影响。地图编辑顶部提供“新建空白地图”和“加载示例闭环”，两者都进入历史栈，可用 Ctrl+Z 撤销；跨「地图编辑 / 3D 预览 / 试运行当前拼装」保留当前编辑图。
- 首件轨道可在空画布放置；选中模块后属性栏置顶显示名称、模块类型、世界 X/Z、旋转、端口状态、长度和工位等属性。修改已连接模块的位姿会整体带动相连模块并校验端口配对；每个空闲端口提供直接接入入口，可继续拼接直轨、端头切轨和弯轨。
- 新增 `MapMarkerFields.vue`：轨道可保存 RFID、Mark、光电三类预留点位。点位包含 `id/pathId/offset/label`，offset 是从所选路径入口起沿中心线的累计里程（mm），弯轨按中心线折线弧长，横移 jump 不计里程；支持添加/修改/删除、保存、撤销、JSON 导入导出。解析严格拒绝非有限值、重复 ID、未知路径、超出范围和未知点位类型；旧地图无 markers 时保持兼容。
- 验证：地图编辑相关测试 **125 项中 125 通过**（含空图文档、属性编辑、点位预留、地图拼装和相关部件回归）；隔离 Vite 构建 **109 modules** 通过；实际本地浏览器已确认首次空图、首件直轨、属性栏、空闲端口状态和 RFID/Mark/光电预留可见。
- 边界：点位目前只保存前端地图元数据，不接真实 RFID、Mark、光电硬件或调度；端口拼接仍需现场确认实际轨道接口、净空和机械锁止。

## 2026-12-22 地图编辑器三栏布局与两张演示图逐件重建

- 用户确认地图编辑器布局应为：**左侧模块库 / 中间地图画布 / 右侧选中模块属性**。桌面布局现为 `224px / minmax(0,1fr) / 288px`，两侧独立滚动；窄屏改为画布上方、工具与属性下方的响应式布局。
- 模块库新增“新放置参数”和“接入端口”：下一件模块可在吸附前设置 length/pitch/opening 等参数，并从模块定义的端口列表明确选择入口；预览、端口吸附和自由放置共用同一份 placementConfig，默认自动选入口行为保留。普通直轨可编辑长度上限由 6000 mm 提至 **10000 mm**，覆盖单模线 7240 mm；短于 200 mm 的双车回程短段仍由两端口真实缺口拟合生成，不放宽普通手输下限。
- 已用编辑器底层同一套 `placeModuleAtPortWithFit` 端口吸附逻辑，从首件开始逐件重建两张地图，未把预设数组直接塞入编辑状态：
  - **单模线**：上行长轨 7240 → 右端端头切轨 → 下行长轨 7240 → 左端端头切轨；4 件、4 对连接、0 空闲端口、路线 15420 mm。
  - **双车闭环**：首件后按显式端口逐件接入 R1、弯轨、T1、回程、R2 和支线；19 件、21 对连接、0 空闲端口，79 mm 短段由真实缺口自动拟合。
- 可复现步骤与端口链保存在 `web/tests/fixtures/map-reconstruction-steps.mjs`；专项测试 `web/tests/map-editor-reconstruction.test.mjs` 会比较逐件重建结果与当前演示几何、连接关系、路线长度和 JSON 往返，不依赖预设地图快照。
- 验证：本轮地图、两张图重建、部件库、单模线和页面拆分专项 **130/130**；隔离 Vite 构建 **110 modules** 通过；浏览器实测确认三栏边界、7240 mm 首轨参数、属性编辑和端头切轨显式入口。

2026-12-19 建立。已通读[原始交接](../RGV-3D演示开发交接.md)并核对当前源码。现场机制以用户最新确认为准，模型实现以当前源码为准。有差异时分别记录。

## 从这里继续

**2026-12-22 页面拆分**：侧栏以「3D 演示」承载「双车闭环 / 单模线」场景切换；原「地图编辑」入口恢复为独立「地图编辑」页，承担 2D 编辑、静态 3D 预览、当前拼装试运行及提升切轨入口。地图内容仍由共享 `mapDocumentStore.js` 保存；离开顶层页会卸载页面组件，地图数据保留，但编辑器本地撤销/重做历史随组件销毁而重置。旧 `#/singleline` 转到 `#/demo?scene=single`，后者是兼容路由状态，不是额外侧栏项。双场景在演示页首次访问时按需创建，之后用 `v-show` 保留实例，未选场景的仿真/渲染暂停。静态源码契约测试不等同真实浏览器验收；隔离 Edge/Vite 浏览器回归已通过（直接单模线路由、顶部切换、隐藏仿真暂停、地图编辑入口和旧路由兼容；0 异常、0 console error），截图与 JSON 证据见 `docs/code-changes/assets/2026-12-22-demo-split/`。前端生产构建通过（Vite 106 modules）。全量 Node 测试 167 项中 165 通过；另 2 项为既有翻转轨测试与当前单轨动作实现不一致（测试仍期待已取消的送出/回座阶段），不属于本次页面拆分，见 `web/tests/flip-track-view.test.mjs:89-144`。

**2026-12-22 服务端口固定（用户确认）**：采集服务默认 **TCP 30000 / Web 30010**；端口被占用时只在控制台/日志报错，**不再随机切换端口，也不写回配置**。Web 占用时进程以退出码 1 结束并输出“Web 监听启动失败…不会自动切换端口”；TCP 占用时仅 TCP 监听失败（`/api/status` 的 `tcp.listening=false`，Web 仍可访问）。修改端口只能在 Web「服务配置」页保存后重启，或启动前编辑 `config/service.json`；后台仍为“内网免登录”，未新增认证。当前运行实例（`RGV_HOME=src/RgvCollector`，PID 13744）监听 `30000/30010`，`fallbackFrom=0`；`dist/RgvCollector` 已同步新程序/页面及 `30000/30010` 配置，虚拟车 `reportPort` 全部改为 `30000`。验证：Release 构建 0 警告 0 错误；隔离实例三类场景（默认值、Web 占用、TCP 占用）通过；端口往返读写正常；Edge headless 服务配置页截图已确认显示 `TCP 30000` / Web `30010`。详见 [固定默认端口变更记录](code-changes/2026-12-22-固定默认端口30000与30010.md) 与证据目录 `docs/code-changes/assets/2026-12-22-port-defaults-30000-30010/`（`port-verification-result.json`、`service-view.png`）。

已有设备监控中的单车、固定弯轨、平移和旋转切轨单件预览；「3D 演示」页已完成双车 972.2 mm 闭环，并升级为「编辑地图 / 3D 预览 / 运行演示」三模式 + 统一轨道模块注册表（`web/src/components/track-models/trackRegistry.js`），支持 2D 端口吸附拼接、弯轨 A/B 形态、拉线自动闭合、直轨拖拽调长、撤销重做、本地存档与 JSON 导入导出。地图编辑已具备「一键闭合 / 点选两个端口」、自动斜接补段与略超长直轨自动缩短（见末尾 2026-12-21 返修记录）。**直轨中段 T 形接驳支线已由 t5/t6 接入共享注册表、2D 编辑器与原 3D 预览/运行，并由 t7 完成隔离前端联调验收（Node 82/82、Edge 50/50、31 张截图；见末尾 t7 记录）**；旧直行主环仍优先，只有主环不通时才回退 T 路线，该回退仅为拓扑与演示动画，不代表 T 点机械通行或实际调度已获验证。**简版提升切轨已由 t9 接入共享模块库、2D 编辑、3D 静态预览/运行与专属独立升降演示（Node 114/114、Edge 56/56、22 张截图；见末尾 t9 记录）；造型只有一根承载型材托一段工字活动切轨，只有直接上升/下降，空轨或载车均可，仅前端演示，不代表真实升降、调度或现场安全联锁。** **独立「单模线」已由 t14 接入：新增端头单条切轨 `end-transfer`、单模线预设与独立 3D 页面，保留默认双车闭环；t1 已按用户确认把 11 辆在线演示车全部切换为已交付窄型单车头（单轴、车体 230.4×180 mm、内置货保持隐藏），仿真车长/最小中心距/端头守卫距离同步为 230.4/290.4/350.7 mm，并复跑 Node 135/135、真实 Edge 26/26、15 张截图（见末尾 t1 记录）；工位与 1/2 号位映射、时间指标口径仍待确认，不代表现场节拍。** **「翻转轨」独立导航（`#/flip`）已按用户最新纠正改为单根固定工字轨方案（2026-12-22 `rgv-flip-single-rail` / t1）：仅一根 1720 mm 固定工字轨，小车（含原车/原货）绕轨纵向 Z 轴做 ±180° 圆周翻转，车头恒 +Z；180° 后倒挂，车轮贴合同轨上翼缘下表面，再沿同轨轨底侧 −Z 送出/回座并逆序回转；此前 t12/t15/t2 的“活动托轨 + 固定上下轨/上下层”描述已被取代。未加入共享注册表/地图编辑/默认路线，Node 136/136、真实 Edge 应用 109/109、原型 127/127（见末尾最新记录），仍为单辆运动学演示，不是正式调度或工程验证。** 后续再按需补充 RFID 卡点（`rfids`）、RFID / Mark 位置锚点及视觉/包络复核。

**T1 现场方式已于 2026-12-19 确认：载车平移（B）。** 仿真动作是：小车先上活动轨并停稳，车与货保持相对位置并锁定，随后随活动轨一起横移，对接到位后再驶离。

**双线中心距已于 2026-12-19 确认：放大演示版 T1 中心距（A）。** 保留 R300 弯轨和统一截面尺寸不变，按后续确定的 R1/支线实际接口重新计算并放大演示版 T1 的横移行程，不再强行受限于原单件预览的 400 mm。

**设计授权已于 2026-12-19 确认：** 无现场约束供参考，由主导方负责完整设计 3D demo 方案以展示可行性，再交由执行端（`local/10亿Token`）实现。因此以下仿真假设由设计方直接拍板并标注为仿真假设：
- **R1 手性**：支持镜像右手分岔版（主线向东直行，支线向南右转分岔）。
- **R2 合流**：支持从 A/B 口反向汇入公共口（与分岔共用三区域升降互锁逻辑，切换中禁止驶入）。
- **T1 中心距**：已由 `rcv-executor` 复算确认，R1 右手分岔接一件完整 R300 镜像固定弯后回到向东（`+X`）平行线的中心距为 **972.2 mm**（`452.2 + 300 + 220`）。演示版 T1 的 `PITCH` 与横移行程取 **972.2 mm**，保证整线严格闭合且不缩放截面。

后续需按此重画上下桥线路和回程，定义上桥、锁定、横移、对接、下桥状态，并校核车货整体包络、停车余量和横移空间。现有活动轨动画只表明轨道能移动，不代表载车横移已经验证。

**2026-12-22 长度参数统一（用户确认策略 B）**：直轨、平移切轨、端头单条切轨、翻转轨均按“直轨基体 + 运动变种”处理，长度允许自定义；统一默认最小长度为 **200 mm**。模型库现已提供直轨/翻转轨长度输入；翻转轨默认按双头 RGV 车身 460.8 mm + 前后各 30 mm 为 **520.8 mm**。用户确认翻转轨仅负责演示原位 ±180° 翻转动作，取消轨下送出/回座演示。`translationTrack.js` 导出 `MIN_TRACK_LENGTH=200` 并拒绝非有限值/小于 200 的长度；`trackRegistry.js` 将 translation 与 end-transfer 的 `length.min` 统一为 200，端头切轨补齐 `editable` 与 mm 单位；`flipTrack.js` 的 `FLIP_GEOMETRY.minRailLengthMm=200`，`flipLayout/createFlipTrack` 支持 `railLengthMm`，短轨默认自动收敛 exitDistance，显式越界仍拒绝。部件库页面的长度提交改为显式成功校验后重建（不依赖长度 watcher），模型状态直接显示工厂 `getStatus().detail`，控件旁显示模块允许范围；目录的直轨旧默认创建文案已移除，平移活动桥开口标注为默认 600 mm。新增/更新长度契约测试：关联测试 **30/30** 通过，部件库回归 **25/25**、flip/lift/rgv 回归 **35/35**，隔离 Vite 构建 **102 modules** 通过；真实浏览器联调因本代理 `consent_required` 未完成，需在有浏览器权限的验收环境补测。仅前端仿真，未改变后端或向真实设备发送指令。
**2026-12-22 离线 Edge 长度实测**：基于 `web/tests/parts-library-length-browser.mjs` 启动项目内置 Vite 与本机 Edge headless，使用空数据 HTTP/WebSocket 桩，未连接真实服务。六种轨道（straight、translation、rot90、lift、end-transfer、flip）均验证长度输入、默认读数、定制值保留小数、单次重建、重复同值不重建、非法值恢复、动作后状态读数；四种弯/旋转分岔（curve-left/right、rotation-left/right）验证不显示长度输入；切换验证 straight 默认 1200、flip 默认 520.8 不串值；普通直轨无运动按钮；翻转轨验证原位 -180° 后复位且车位置 Z=0；WebGL 画布非空。结果 **68/68 通过**，截图和 JSON 证据目录：`docs/code-changes/assets/2026-12-22-parts-length-browser-1797917998764/`（`01-track-straight-custom-length.png`、`02-track-flip-default-length.png`、`length-browser-report.json`）。控制台无 error/异常；仅有 Edge 软件 WebGL fallback 与 ReadPixels GPU stall warning，不影响断言。测试脚本为独立新增文件，未覆盖旧证据，未运行生产构建。

接下来依次处理 R1 左右手、R2 反向合流和停车长度。约 8 m × 5 m 仅为草案估计。

**分工**　GPT-6.3 Astra（`gg/gpt-6.3-astra`）负责确认机制、定义接口、派工和验收。执行端为 Local 的 `10亿Token`（`local/10亿Token`），按任务返回依据、变更、验证和未决项。续接时另查实际派工状态。

## 源码与保留项

## 2026-12-22 地图编辑只读评审补充

- 只读评审报告：`docs/code-changes/2026-12-22-地图编辑只读评审.md`。
- 已确认的 P1 风险：`trackRegistry.js:3163-3197` 的 `parseMap` 未拒绝重复模块 ID；`trackRegistry.js:3175-3194` 对非法 `y/rot` 及部分 `station.offset` 使用 `Number(...) || 0` 静默归零。建议导入时拒绝重复/空 ID，并对 x/y/z/rot/station.offset 统一做显式 finite-number 校验。
- 已确认的 P2 风险：`DemoView.vue:1083-1097`、`1123-1134` 在非编辑模式直接赋值 `editMap.value`，导入/恢复默认绕过 MapEditor2D 撤销栈；建议统一提交到共享 history reducer。
- 证据边界：地图几何/T 支线既有指定测试 74/74 通过，完整 Node 回归 152/152 通过；部件库 Node 17/17、隔离构建 104 modules 通过，但真实 Edge 的 `track-rotation-left` A→B 仍超时（前置 63 项、无 JS 异常），不能标为浏览器全验收通过。

| 入口 | 接手要点 |
|---|---|
| [App.vue](../web/src/App.vue#L168-L181) | `navs`、`comps`、`currentComponent` 动态切页。拟在设备监控之后加独立页，保留原监控。只做前端仿真，不向真实设备发指令。 |
| [AgvScene.vue 截面](../web/src/components/AgvScene.vue#L193-L215) | 沿用 `RAIL_PROFILE`。Y 向上，水平面 X/Z。布局用 mm，进入场景时除以 180 一次。下翼缘上表面为 `0.0775 + 0.115 / 2 = 0.135` 场景单位。 |
| [车轨组合](../web/src/components/AgvScene.vue#L424-L645) | `buildModel()` 将直轨、槽线和车都加到 `vehicle`。拆分静轨和车体，避免直轨随车走。两车独立管理灯、轮组、位姿和货物。 |
| [固定弯轨](../web/src/components/AgvScene.vue#L648-L665) | `buildCurveTrack()` 直接挂到 `scene`。局部端点已减去 `CURVE_CENTER`，拼轨用端面与切向。 |
| [单件预览](../web/src/components/AgvScene.vue#L886-L950) | `getTrackModel` 按类型缓存，`setPreviewMode` 会复位。整线每台切轨单独调用工厂，独立管理 `{ group, setProgress }`。 |

保留薄顶板、刚性外壳和平台。主车头朝局部 +Z，唯一操作面板和 USB 在主头 +X 侧，副头朝 −Z，保留 RGB 灯。轮组在工字轨两侧的下翼缘上表面行走。内部轮组可转向约 45°，外部车头不摆动。通行空间避免增设支架、气缸本体或横梁。

## 拼轨参数表

下表为现有几何推导的局部端面，单位 mm。坐标为 `(x,z)`，高度采用共同行走面。尚未经整线验证。设备 A/B 口与卸货站 A/B 分开编号。

| 部件 | 端面和参考行驶方向 | 计算依据 |
|---|---|---|
| 固定 90° 弯 | `(233,−287)` 沿 +Z 进入，`(−287,233)` 沿 −X 离开 | R300，两端各 220 直段，翼缘宽 108。居中偏移 `(300+54−220)/2=67`，两个坐标都减 67。 |
| [T1 平移轨](../web/src/components/track-models/translationTrack.js#L36-L61) | A 线 x=−200，B 线 x=+200。沿 Z 通行，外端 z=±690，固定段内端 z=±500，活动段端面 z=±498 | 总长 1380，中心距 400，开口 1000，四段固定轨各 190。唯一 `moving-rail` 长 996，每端缝 2。`x=400(t−0.5)`，0 对 A，1 对 B。 |
| [标准旋转切轨](../web/src/components/track-models/rotationTrack.js#L90-L114) | 公共口 `(0,204)` 沿 −Z 进入，A 口 `(0,−501)` 沿 −Z 直出，B 口 `(−452.2,−300)` 沿 −X 左出 | `OUTLET=705−204`，`sideEnd=506.2−108/2`。端口组中心与外端面有偏移。 |

几何、中心线、端口和单位切向使用同一安装变换。校核端面、设计接缝、切线连续和行走面高度。绕 Y 轴旋转保持左右手，镜像须同步处理导向轮廓和路径。按实际入口标注左右。

### 旋转切轨的已确认动作

[三区域升降实现](../web/src/components/track-models/rotationTrack.js#L115-L135)保持固定轨静止。下表为导向顶面相对行走面的高度，单位 mm。下降埋入 1 mm 为建模取值。

| 进度 | ① A-guide 直板 | ② B-guide 弧板 | ③ common-guide 青绿色固定块 | 仿真通行 |
|---|---:|---:|---:|---|
| 0 | +30 | −1 | +30 | ①＋③ 直行 |
| 0.5 | +14.5 | +14.5 | +30 | 切换中禁止进入 |
| 1 | −1 | +30 | +30 | ②＋③ 转弯 |

①与②共用 `t`，高度分别为 `30−31t` 和 `31t−1`。同时起步、反向升降、同时到位。③直边与弧边分别参与两条路线。整个 `0<t<1` 期间禁止驶入。不要恢复先降后升、双细导向条或整轨旋转。

## 路线草案与几何冲突

- V1 原为空轨先移假设，已被 2026-12-19 的载车横移确认取代，需按载车模式重画上下桥线路和回程。原方案记录：外环顺时针；01 在 P 取货，经 R1 直行、T1 上位到 A 卸货，再经 R2 返回 P；02 初始在回程等待段，从 P 经 R1 分支、T1 下位到 B 卸货，再经 R2 汇入回程。
- 两个反向 90° R300 弯只计圆弧已横移 600，超过 T1 中心距 400。两件完整固定弯直接相接时，中间另含两段 220，横移为 1040。若其中一个为切轨，按该切轨端面重算。可重排支路、采用经确认的过渡轨或调整演示版行程，不能缩放整件接轨。
- 朝东行驶向南分岔需要右手 R1。R2 由支路驶向公共口的能力待现场确认。核算 T1 到卸货位、卸货位到 R2 的净长，确保卸货时车尾清桥，等待时车头不侵入合流区。按整车含货包络核算。

## 运动与验收顺序

1. 俯视图标出端面、方向、中心线、停车线和占用区。约定北为 −Z、东为 +X。按右上、左上、左下、右下排列，顺时针分别为东→南、北→东、西→北、南→西。逆时针分别为北→西、西→南、南→东、东→北。检查 0°、90°、180°、270° 和 45° 安装。
2. 先搭独立页，单车跑全环和支线。按距离采样，跨段保留余程，反向时反序并取反切向。[现有车模轮组](../web/src/components/AgvScene.vue#L578-L609)位于 z=±0.66，模型纵向间距 237.6 mm。两点法约束弦长，后轮沿已走分支求解。车身取两点连线，轮组按局部切线相对车身转向，跨 ±180° 取短路径。记录超角、脱轨或穿模位置，不能截断转角或缩车掩盖。
3. 同一仿真时钟驱动车、切轨、装卸和日志。暂停全部冻结，复位清空占用、队列和货物，退出时释放动画帧、控制器、监听与自有资源。优先全局、俯视和设备状态，再考虑跟车、倍率、特写和全屏。
4. 加入第二辆车。目标到位且下游有停车空间才放行，车尾清空才释放。按速度、制动和余量留跟车距离。两车各自完成取送货，演示一次 T1 争用和一次 R2 让行。日志记录等待、到位、通过、释放。
5. 使用 Trae 内置浏览器复核监控预览、新页反复进出、暂停和复位，检查控制台，保存俯视、切轨、过弯和让行截图。渲染、运动学与真实机械通行分别报告。

## 验证记录与运行边界

- 交接记录提到同步版曾构建发布并通过 201 个往返位置数值检查。新版旋转切轨三态和去支架后 T1 的 A→B→A 仍缺视觉复核。旧双导向条截图不能作为新版证据。
- 2026-12-19 本轮仅核对源码并整理项目记忆，未构建、发布或操作设备。尚无整车通行、碰撞或机械安全结论。
- 2026-12-19 用户确认 T1 为载车平移（B）。后续仿真必须建模上桥、锁定、横移、对接、下桥状态，并校核车货包络；不得再把空轨先移作为默认假设。
- 2026-12-19 用户确认放大演示版 T1 中心距（A），保留 R300 弯轨尺寸不变，按实际支线接口计算 T1 横移行程。
- 2026-12-19 用户授权由设计方直接拍板完整 3D demo 方案（含右手 R1、R2 反向合流、放大版 T1 中心距及闭合环线尺寸），交由 `local/10亿Token` 执行以展示 3D 可行性。
- 2026-12-19 `rcv-executor` 完成 `t1` 几何复算：R1 右手接完整 R300 固定弯后平行中心距 `D = 972.2 mm`（场景 5.4011 单位）。已拍板按 `972.2 mm` 推进独立「3D 演示」页面与整线拼装开发。
- 2026-12-19 `rcv-executor` 完成 `t2` 开发：
  - `web/src/App.vue` 新增「3D 演示」导航页（紧跟设备监控），保留原监控与单件预览。
  - 新增 `web/src/views/DemoView.vue` 及 `web/src/components/track-models/{railProfile,curveTrack,rgvVehicle,loopLayout}.js`，`rotationTrack.js` 支持右手镜像，`translationTrack.js` 支持自定义 `pitch`（整线传 `972.2 mm`）。
  - 通过 Node 几何闭环断言、600s 双车状态机仿真（无死锁/越车道）及 `npm.cmd run build`（需将 `TEMP/TMP` 指向工作区内目录如 `web/.build-tmp`，否则 esbuild 在沙箱下删 `D:\Temp` 会报 `Access is denied`）。
  - **待验证**：尚未在浏览器中目视核对实际 3D 渲染与切轨/过弯视觉效果；右侧详细状态面板与事件日志（阶段 09）待后续按需补充。
  - 2026-12-19 针对用户目视反馈修复两项问题：
    1. 过弯/旋转切轨穿模：将 `DemoView.vue` 中车辆定位从单点切线改为**前后轮组中心连线两点法**（`cx = (front.x + rear.x)/2`, `cz = (front.z + rear.z)/2`, `heading = atan2(front.x - rear.x, front.z - rear.z)`），使前后轮组中心均紧贴轨道中心线过弯，消除单点切线导致的轮组内切穿模。
    2. 画面占比过小：拉近 `CAM_HOME`（`y: 16.5, z: +17.5`）与 `CAM_TOP`（`y: 23.5`）机位，并将 `.demo-stage` 最小高度调整为 `max(540px, calc(100vh - 210px))`。
  - 2026-12-19 修复 T1 桥区附近小车跳到空白处的问题：小车刚上桥或刚下桥（`|car.s - xf| <= WHEEL_SPAN + 1`）时，两点法会把前后轮跨越横移跳变段取中点，导致车体被拉到两条轨道中间的空白处。改为在桥区邻域使用单点直轨姿态，其余区段继续使用两点法过弯。
  - 2026-12-19 缩短 3D 演示中 T1 直线切轨长度：`translationTrack.js` 支持传入 `length` 和 `opening`（单件预览仍保持 `1380 / 1000` 不变），整线演示改用 `T1_LENGTH = 860 mm`、`T1_OPENING = 600 mm`（活动轨净长 `596 mm`，略大于 RGV 车长 `460.8 mm`），与前后固定直轨无缝衔接。
  - 2026-12-19 排查并优化过弯与旋转切轨卡模感：将 `DemoView.vue` 中 `updateSwitches` 的指数趋近（`dt * 4` 导致尾部拖尾迟迟不到位，易在进岔前仍有半升起）改为 **0.85s 匀速线性切换**，确保小车进岔前活动板已完全到位。同时记录：当前两轮对沿轨道中心线过弯，若仍见局部腹板/侧罩擦边，属 R300 弯道半径与刚性车体包络的物理几何关系（后续可按需核对 `WHEEL_SPAN` 与车体侧罩间隙）。
  - 2026-12-19 在 `DemoView.vue` 右侧新增「小车实时状态」与「关键设备」面板，实时显示 RGV-01 / RGV-02 的任务路线、当前区段、载货状态、循环进度以及 R1 / T1 / R2 设备到位状态。
  - 2026-12-19 按用户反馈将状态展示改为**跟随点击目标的 3D 锚点气泡**：移除右侧固定侧栏，恢复全宽 3D 画布；点击场景中的任意 RGV 小车、旋转切轨、平移切轨、固定弯轨或直轨，即可在对应模型上方实时弹出并跟随该设备的运行状态气泡（点击空白处或 `×` 关闭）。
  - 2026-12-19 用户确认升级为**可扩展的 3D 地图编排架构**，并明确后续将新增**提升轨道（提升机）**（常态在上位与主线连通，仅检修/人工上车时降至下位并触发互锁）。第一阶段先建立统一轨道模块注册表（端口支持 `(x, y, z)` 三维坐标、内部路径与互锁接口），将现有直轨、弯轨、旋转切轨、平移切轨接入，并在 `DemoView.vue` 中实现「编辑地图 / 运行演示」模式切换与端口吸附拼接。
  - 2026-12-19 用户确认 **RFID 定位机制**：长直轨使用稀疏卡（2~3 m 一张），工位与切轨前使用密集卡（3~4 cm 一张）；小车**只上报当前 RFID 卡号**（不上报相对里程或速度），在工作点和切轨前设置停靠/工作 mark。后续将在轨道模块注册表中为各模块增加 `rfids` 卡点列表（含 `tagId`、`type: 'sparse' | 'dense'`、`mark`、`offset`），实现卡号与 3D 空间坐标的映射及平滑过渡。
  - 2026-12-19 修复轨道端口拼接反向/重叠问题：同一缺口有两个空闲端口，仅固定使用默认 `entryPort` 在另一端会导致模块背向缺口伸出。在 `trackRegistry.js` 新增 `placeModuleAtPortToFill`，枚举新模块所有端口试摆并按 `buildPortIndex` 空闲端口数最少优先（同分优先 `entryPort`），`DemoView.vue` 的 `placeFromPort` 已切换调用，实测 9 类缺口（弯轨/旋转切轨/平移切轨）均 0 重叠闭环。
  - 2026-12-19 `rcv-executor` 完成 `t1`（注册表 + 地图编排器）：
    - 新增 `web/src/components/track-models/trackRegistry.js`：统一注册 `straight` / `curve-left` / `curve-right` / `rotation-left` / `rotation-right` / `translation`，模块声明 `id/name/kind/params/ports(x,y,z,dirX,dirY,dirZ)/paths/actions/interlocks/create`；导出 `createDefaultMap`、`buildPortIndex`（0.8 mm / 反向切向吸附）、`placeModuleAtPort`、`stationWorld`、`buildRouteFromMap`（DFS 闭环 + jump/桥段）、`sampleMapRoute`、`nextRouteJump`、`serializeMap/parseMap`；注册表可直接追加提升机等新模块。
    - `DemoView.vue` 重写为双模式：编辑模式提供模块库、空闲端口绿色吸附标记、点击端口自动旋转对齐拼接、选中模块改直轨长度/平移 `pitch·length·opening`、P/A/B 工位与偏移、删除、JSON 导入导出、恢复默认闭环；运行模式默认内置双车闭环（保留双击气泡与 0.85 s 切轨），并可切换「当前拼装闭环」单车运行，横移段用 2.2 s 横移动画并联动 T1 活动桥。
    - 默认地图由 `loopLayout` 的直轨/弯轨/切轨表生成，共 19 件；Node 校验：42 端口、21 连接、0 空闲，模块路径首末点与端口坐标误差 0，闭环长 14352.6 mm（与 route01 14352.8 一致），仅经 T1 一次 `jump`（2200,0 → 2200,972.2）；P/A 工位落点与 `STATIONS` 一致，B 不在该环上故按阈值跳过。
    - 浏览器实测（Edge 159 headless + CDP，1440×1000）：WebGL 正常、无 JS 异常；内置双车/当前拼装单车均运行，直轨气泡显示「回程西段 · 有效长度 4196 mm」；编辑模式删除「北线东段」后空闲端口 2、环长 14353 mm，点击绿色端口成功拼接直轨（19 件），改轨长 1200→600 后空闲端口增至 4（连接按原位保持、端点随长度内移，属预期）；切轨/工位按钮、恢复默认与 JSON 读取均验证通过。
    - 相机默认机位从 `CAM_HOME(y16.5,z+17.5)` 调整为 `(y27,z+32)`、`CAM_TOP y36`，使 33 m × 15 m 全环在运行模式完整入镜（原机位仅见中部）；编辑模式另有「居中地图」按模块包围盒取景。
    - `npm.cmd run build` 通过（64 modules，产物 `src/RgvCollector/wwwroot`，JS 988.31 kB / CSS 95.04 kB）；构建需 `TEMP=.build-tmp TMP=.build-tmp` 相对路径，传 POSIX 绝对路径会使 esbuild 报 `Access is denied`。
- 2026-12-19 用 `impeccable` 技能做了一轮**纯前端界面优化**（只动样式/布局/文案，未改轨道机制、尺寸、遥测与状态机逻辑）：
  - 对比度：`--muted-2` 亮色 `#98a2b3`→`#6b7789`（白底 4.54:1），暗色 `#647084`→`#8492a6`（surface 5.79:1）。原值 2.58/3.65 用于 placeholder、字段提示等真实文字。
  - 修复功能缺陷：`MonitorView.vue` 空态按钮 `emit('navigate','simulator')` 指向不存在的视图（`App.vue` 的 `comps` 无该键），点击后整页空白；改为 `assistant`（网络助手含手动发送控制帧）。
  - `App.vue` 增加 hash 路由（`#/demo`、`#/history` 等，进入时校验 `VIEW_KEYS`）、`document.title` 随视图变化、导航按钮 `aria-current`；刷新后保持当前视图。顶栏改用「控制台」小标签，去掉与 `h2` 重复的页名。
  - 3D 演示：卡头去掉重复 `<h3>3D 演示</h3>`，7 个操作按钮收进 `.demo-actions`（右对齐、可换行）；`DemoView.vue` scoped CSS 原 66 处 slate/cyan 硬编码改为主题变量，删除 4 处 `:root[data-theme='dark']` 补丁与装饰性 `backdrop-filter`；画布内颜色（`CAR_TONES`、灯色、972.2 mm 标签）保持原样。
  - 3D 演示窄屏（≤860）：`.demo-stage` 必须保持 `flex:1 1 auto; min-width:0`（设 `flex:none` 会因内容全绝对定位而宽度塌成 0 → 画布空白），加 `height:380px`；载荷面板改通栏、隐藏提示行。试过 `aspect-ratio` 取景会让高度塌陷，已回退定高。
  - 报文历史：表格 `min-width` 760→560 + `table-layout:fixed` + `colgroup` 定宽，单元格 padding 收窄到 8px；窄屏新增「左右滑动可查看全部列」提示（桌面隐藏）；两张卡片的空态与加载态改为图标式。
  - 网络助手两处空态、设备监控未选设备占位卡均改图标式；无设备时不再出现第二块空洞卡片（`v-else-if="mergedDevices.length"`）。
  - 全局：暗色滚动条/`::selection`、输入光标色、页面切换 `view-in` 动画（含 `prefers-reduced-motion` 覆盖）、640 以下 `top-stats` 改为换行不裁切。
  - 验证：`npm run build` 通过（产物 `src/RgvCollector/wwwroot`，JS 1025.34 kB / CSS 约 100 kB）；构建前必须 `TEMP=TMP=.tmp-build`。**8080 当前实际服务的是 `dist/RgvCollector/wwwroot`**（PID 65400 `dotnet RgvCollector.dll`），改完需同步 `index.html` + `assets/*` 并核对入口 hash。Edge headless + CDP 截图覆盖 10 个视图 × 1440/390 × 明/暗；390 宽实测 `.history-list` clientW 282 / scrollW 560、页面无横向溢出，demo stage 255×320 WebGL 正常。`impeccable detect` 对 6 个改动文件返回 `[]`。
  - 未改动的遗留项：3D 相机不做窄屏自适应取景（属机制/构图改动，待用户确认）；暗色下画布轨道材质偏亮（色值在 JS 常量里）；窄屏报文历史筛选表单占满首屏（建议后续折叠）。
- 2026-12-20 给**命令模板 / 常用命令**加了单条复制与整库导入导出（用户选 C 方案：两者都做，共用一套序列化与校验）：
  - 新增 `web/src/lib/commandTransfer.js`（格式标识 `rgv-command-transfer`，`version: 1`）与 `web/src/components/CommandTransferModal.vue`；`AssistantView.vue` 命令卡头加「导入 / 导出」，每行尾部加复制图标。行结构改为 `.cmd-row`（外框 + 右侧复制格），避免 button 嵌套 button。
  - 导入一律重新生成 id，同名自动改「（导入）/（导入 N）」，绝不覆盖本地条目；协议方案与协议帧模板先按 id 匹配、再按名称兜底，匹配不到则 `templateId` 置空并在预览里告警。
  - 引用模板缺失的「模板型常用命令」**直接跳过、不写入**（后端会拒绝 `templateId` 为空的命令；早前版本因此出现「模板已存、命令保存失败」的部分提交），预览单列「跳过」明细；保存命令失败时回滚已写入的模板列表。
  - 落库仍走既有 `PUT /api/assistant/templates` 与 `PUT /api/assistant/commands`，后端无改动。剪贴板写不进去时（非安全上下文/权限被拒）不静默失败：把该条 JSON 直接填进导入面板并提示点「全选文本」。
  - 验证：`web/.tmp-transfer-test.mjs` 9 组断言（整库 round-trip、id 重生成、重名改名、缺协议、单条模板、单条命令按名重绑、缺引用跳过、非法输入/裸数组、非 HEX 告警）全通过；CDP 实测导入 1 模板 + 2 命令成功、缺引用命令被跳过、计数 4→5 / 5→7，测试数据已还原为 4 模板 / 5 命令；`npm run build` 通过（JS 1052.68 kB）；`impeccable detect` 对 3 个改动文件返回 `[]`。
- 2026-12-20 修**常用命令「删除」看起来没效果**：
  - 根因：`CommonCommandModal.remove()` 每次基于「点击那一刻」的 `local` 生成整表 body，连点两条时后发的 PUT 仍包含先删掉的行，服务端整表覆盖后那行又回来；请求进行中也没有任何禁用状态，点完看不到回馈。
  - 改法：新增 `busy` 闸门（同一时刻只允许一个 PUT），删除改为**先本地移除再提交**，失败整表回滚并显示后端原因；行内「修改参数 / 编辑 / 删除」在 `busy` 期间禁用。
  - 验证：CDP（Edge headless + `PUT /api/assistant/commands` 拦截）实测删除 6→5、PUT 200、toast「已删除常用命令…」，测试数据已还原为 4 模板 / 5 命令；构建 JS 1078.01 kB 并已同步 `dist/RgvCollector/wwwroot`。
  - 另核实并记录（未改代码）：设备卡片**不会自动剔除**。`Devices/DeviceManager.cs` 的 `_devices` 只在断线时置 `Online = false`，没有过期清理；`Devices/ConnectionMonitor.cs` 的 `RetainAfterClose = 5 分钟` 只清「未匹配连接记录」，不影响设备列表。离线卡片一直留到采集服务重启。
- 2026-12-20 前端加**手动剔除离线小车**并修**右键菜单定位偏移**（用户决定：只手动清理，不做自动过期）：
  - 后端新增 `DELETE /api/devices/{key}`（在线设备返回 400「设备在线，无法剔除」；不存在返回 404；成功返回 `{key, runtimeRemoved, bindingRemoved, removed}`）与 `POST /api/devices/clear-offline`（返回 `{removed:[keys]}`）；`ConfigStore.RemoveBinding` 单条删除绑定；`DeviceManager.RemoveOfflineDevices` 清离线运行态与未被在线设备占用的绑定；两者都通过 `BroadcastRemoved` 发 `{type:"device-removed", deviceKey}`。**只删运行态与绑定配置，不动历史报文和原始文件**。
  - 前端 `store.js` 新增 `removeDevice`，`App.vue` 处理 `device-removed`；`MonitorView.vue` 头部加「清理离线 (N)」按钮、设备卡片右键菜单加「剔除设备」「剔除全部离线设备」，均先 `window.confirm` 再调用；选中设备被剔除后自动清空并补选。
  - 右键菜单偏移根因：`.view-stack` 上的 `view-in` 动画原用 `animation-fill-mode: both`，结束仍保留 `transform: matrix(1,0,0,1,0,0)`，使 `position: fixed` 的 `.ctx-menu` 以该元素为包含块而非视口（实测点击 (392,166) 渲染到 (664,252)）。改 `both → backwards` 消除残留 transform，并把菜单 `<Teleport to="body">` 并按视口夹取位置（margin 8）。
  - 验证：dotnet build 0 警告 0 错误；`npm run build` 通过（JS 1084.39 kB / CSS 114.57 kB），已同步 `dist/RgvCollector` 并重启采集服务；curl 实测在线拒绝、离线删除、404、clear-offline；CDP 实测菜单与点击点坐标一致（302,96 / 869.5,167）、点空白关闭、单台剔除、批量清理、页面无报错；测试设备与虚拟车已还原（dist 仅剩绑定「现场小车」，虚拟车 1/2 均停止）。
- 未来在 `web` 下用 `npm.cmd run dev` 开发，默认 5173。[Vite 配置](../web/vite.config.js#L12-L23)将 API 和 WS 代理至 30010。`npm.cmd run build` 会清空 `src/RgvCollector/wwwroot`。当前默认服务端口为 Web 30010 / TCP 30000（2026-12-22 起），历史记录中的 8080/6000 仅作当时依据。发布先同步资源再更新入口，保留其他会话改动，不随意重启采集服务。
- 续接时按日期追加用户决定、依据、变更和验证结果，同步更新顶部的下一项决定。原交接保留作历史依据。

- 2026-12-21 优化**全屏监控墙（30 台车）大屏卡顿**（用户反馈「大屏模式下网页比较卡，是不是动画消耗太高」）：
  - 诊断：CDP 性能剖析显示主线程耗时主要是 Vue 响应式读取（`get` 26%）与全量重算，而非 WebGL 动画——全屏监控 6 卡时 rAF 仅 8.4fps、TaskDuration 5.43s/4s，关掉自动旋转仍 7.8fps；关闭动画后主线程仍被 `MonitorWall` 的 `cars` computed 吃满（30 台 × 600 帧在每次 80ms 帧 flush 时全量 `buildCarView`）。
  - 改法：
    - `web/src/store.js`：`applyLiveFrame` 用 `markRaw(frame)`，大帧对象不再被 Vue 深层代理。
    - `web/src/monitorModel.js`：`findFieldIn` 只扫最近 `FIELD_SCAN_LIMIT = 40` 帧（遥测只取最新值）。
    - `web/src/components/MonitorWall.vue`：`cars` 改为 400ms 节流快照（`shallowRef` + `toRaw(store)`，`refreshSnap()` 只做 mapping/raw/motion/stateInfo），仅当前页 6~9 台在 `pagedCars` 里做完整 `buildCarView`；`focusCar` 单独求值；`fmtAgo(ts, now)` 使用快照时间；删除 `nowTick` 1s 定时器。
    - `web/src/components/AgvScene.vue`：新增 `paused` prop；`animate()` 在 `props.paused || document.hidden || (compact && !compactVisible)` 时只保留 rAF 心跳不渲染；compact 场景用 IntersectionObserver 监听卡片是否在视口内；`onBeforeUnmount` 断开观察器。
    - `web/src/views/MonitorView.vue`：单车主 3D 场景传 `:paused="wallOpen"`，全屏监控覆盖时不再逐帧渲染。
  - 验证（Edge headless CDP，1600×1000，30 台虚拟车在线、19 台 moving，`TEMP/TMP=web\.build-tmp` 构建，产物 `assets/index-Bgw3iGwT.js` / `index-D2iGbwv5.css`，已 publish 到 `dist/RgvCollector` 并重启 8080，新 PID 31292）：baseline 164.9fps / Task 1.191s，全屏监控 6 卡自动旋转开 **152.2fps / Task 1.187s**（原 8.4fps / 5.434s），9 卡页面正常，总览 30 个、每卡 9 指标 10 状态位，焦点大图/Esc 两级退出/方向键翻页均正常，0 异常；拖拽旋转与自动旋转开关有效（自动旋转关时仍有车轮/雷达动画，属预期）。
  - 现场注意：重启采集服务后 30 台虚拟车需重新 `POST /api/virtual-cars/{id}/start`；演示循环 `.tmp-sim-loop.mjs`（node PID 35260）负责给非 moving 的车补发控制帧，保持约 19–30 台运行。

- 2026-12-21 按用户反馈调整**全屏监控墙为 9 台一屏（3×3）并提高小车渲染精度**（用户：「现在还是太大了 一个屏幕要可以显示9个 太大 小车的渲染精度就跟不上了」）：
  - `web/src/components/MonitorWall.vue`：`pageSize` 默认 6→9；网格行高改为按当前页台数 `gridTemplateRows: repeat(rows, minmax(160px, 1fr))`，行铺满视口高度，9 台（3×3）一屏不滚动；3 列时加 `dense` 类，卡片底部只保留「状态 + 4 项关键遥测」（`denseMetrics`：告警/报错 → 运动方向 → 当前 RFID → 目的地 RFID → 任务），完整 9 项指标与状态位仍在「放大查看」焦点卡里。
  - `web/src/style.css`：新增 `.mwall-grid.dense*` 紧凑样式（卡头 34px、信息区单行、`.mwall-kv` 关键遥测条）；`.mwall-stage-wrap` 改为 `flex:1` 弹性舞台（3D 占据卡片剩余高度，不再用 16/10 固定比例）；总览条改为单行横向滚动；顶栏 padding 14→10；`.mwall-card { min-height:0 }`。
  - `web/src/components/AgvScene.vue`：compact 像素比从 `min(1,dpr)` 改为超采样 `min(dpr*2, 2.5, sqrt(4M/w·h))`（`COMPACT_OVERSAMPLE=2`、`COMPACT_MAX_PIXEL_RATIO=2.5`、`COMPACT_MAX_RENDER_PIXELS=4_000_000`）；新增 `homeCamPos()`（`COMPACT_DIST_SCALE=0.76`）让短舞台里车体更大，`resetView` 复位到同一机位。
  - 验证（Edge headless CDP，30 台虚拟车在线）：1574×760 视口 9 卡一屏（卡 506×189，舞台 488×110），1920×1080 视口 9 卡一屏（卡 612×249，舞台 594×170），4/6/9 台切换均无滚动；卡内 canvas 背衬 = CSS×2（592×168 → 1184×336）；rAF 150–162fps；拖拽旋转、双击复位、放大焦点卡（9 指标 10 状态位）、分页、Esc 正常，0 异常。构建产物 `assets/index-jd274U_0.js` / `index-DLidXJsj.css`，已同步 `dist/RgvCollector/wwwroot`（8080 现服务该入口），服务未重启、30 台虚拟车仍在线。

- 2026-12-21 修**全屏监控翻页卡顿**与**退出监控后单车 3D 轨道变黑**（用户：「上下页切换卡顿」「进入全局监控 再退出 3D视图的渲染不对了 正确的是银色的型材」）：
  - 根因（CDP 复现）：`MonitorWall` 卡片 `v-for` 用 `c.device.key` 作 key，翻页时 9 个 `AgvScene` 全部销毁重建；每次翻页新建 9 个 WebGL 上下文并各自 `PMREMGenerator.fromScene(RoomEnvironment)`，浏览器提示 `Too many active WebGL contexts. Oldest context will be lost.`，最旧的（单车监控页那一个）上下文被丢弃；three.js 自动恢复上下文后 PMREM 环境贴图内容已失效，金属材质（型材轨道 metalness 0.82）失去环境反射 → 轨道发黑。翻页卡顿与黑轨是同一根因。
  - 改法：
    - `web/src/components/MonitorWall.vue`：`slots` computed 固定 `pageSize` 个槽位（当前页不足时补 `EMPTY_CAR` 占位），卡片 `v-for="(c, si) in slots" :key="'slot-' + si"` + `v-show="!!c.device.key"`，空槽 AgvScene 传 `:paused="!c.device.key"`；翻页只换 props，不重建 WebGL 上下文（隐藏槽位 `display:none`，网格行数仍按实际台数算）。`denseMetrics` 关键遥测 4 项→3 项（告警/报错、当前 RFID、目的地 RFID），避免 3 列时被截断。
    - `web/src/components/AgvScene.vue`：`renderer.domElement` 监听 `webglcontextlost`（`preventDefault()` 允许恢复）与 `webglcontextrestored`：重建 `PMREMGenerator` + `scene.environment` 并标记材质 `needsUpdate`，兜底上下文丢失；`onBeforeUnmount` 移除这两个监听。
    - `web/src/style.css`：`.mwall-kv-i` 可收缩、`em` 不收缩、`b` 超长省略（`text-overflow: ellipsis`），关键遥测不再硬裁。
  - 验证（Edge headless CDP，30 台虚拟车在线，1574×907）：翻页 3 次 `ctxLost` 0、`Too many active WebGL contexts` 警告 0、canvas 恒为 10（9 卡 + 单车）；点击「下一页」后 2 个 rAF 内完成（8–46ms），longtask 0；第 4 页 3 台正常、首页 9 台正常；焦点大图/关闭、Esc 退出正常；退出后单车轨道恢复银色（截图核对）。4/6/9 台切换 canvas 7/5/10、无上下文丢失。构建产物 `assets/index-CUzdaV-Q.js` / `index-BqAc88jQ.css`，已同步 `dist/RgvCollector/wwwroot`（服务未重启，30 台虚拟车仍在线）。

- 2026-12-21 全屏监控墙 3 列密集卡补全**全部遥测指标与状态位**（用户：「为什么这些状态没有出现在全屏监控中」，附单车监控 9 项展示属性 + 10 个小车状态位截图）：
  - 原因：此前为把 9 台（3×3）塞进一屏，3 列 `dense` 模式只显示 3 项关键遥测（告警/报错、当前 RFID、目的地 RFID），并隐藏了状态位，其余只在「放大查看」里。
  - 改法：`web/src/components/MonitorWall.vue` 去掉 `denseMetrics`/`DENSE_PRIORITY`，3 列密集模式直接渲染 `c.displayResults` 全部指标（带 `tone-*`/`has-error`/`muted` 样式），状态位 `v-if` 由 `cols !== 3 && c.statusChips.length` 改为 `c.statusChips.length`；`web/src/style.css` 密集模式 `.mwall-status` 改回纵向（gap 5）、`.mwall-kv` 允许 `flex-wrap: wrap`（字号 9.5/11px）、`.mwall-chips` 允许换行（chip 高 16px、字号 9.5px）、`.mwall-stage-wrap .agv-stage` 设 `min-height: 64px` 防塌陷。
  - 验证（Edge headless CDP，30 台虚拟车在线）：1574×907 9 卡一屏无滚动（卡 506×238、舞台 488×80、每卡 9 指标 + 10 状态位）；1894×940 9 卡一屏（卡 612×249、舞台 594×110）；0 异常 0 console error。构建产物 `assets/index-CcveasqT.js` / `index-CFCTair1.css`，已复制到 `dist/RgvCollector/wwwroot`（服务未重启，刷新即可）。

- 2026-12-21 模拟**差异化车辆遥测**演示（用户：「1 号车监控背负设备温度、2 号车监控三轴位置、3 号车监控皮带进料状态/正反转/报警」→「你把这场景模拟出来，我要看到效果」）：
  - 做法（全部走现有配置，未改代码）：新增 3 个演示协议方案 `demo_temp`（演示·1号车 背负温度，帧头 `A1`）、`demo_axis`（演示·2号车 三轴位置，`A2`）、`demo_belt`（演示·3号车 皮带状态，`A3`）；各 1 个上行模板，`lenMode=payload / lenOffset=2 / lenSize=1 / crcLen=0`，公共字段 `小车ID/小车状态(bits2)/运动方向/当前RFID/目的地RFID/速度/任务执行状态` + 专属字段：`背负温度`(u2 scale0.1 ℃)、`X/Y/Z轴位置`(i2 scale0.1 mm)、`进料状态`(u1 枚举 无料/有料)、`皮带状态`(bits1 正转/反转)、`皮带报警`(bits1 报警)、`序列号`。
  - 3 条 `DeviceBinding`：key `127.0.0.2 / 127.0.0.3 / 127.0.0.4`、`identityMode=ip`、`protocolId=demo_*`、`monitorDisplay.enabled=true` 各自 items：1 号车 `运动方向/当前RFID/任务执行状态/背负温度(number 1 位 ℃，规则 value>=80 warn、>=95 err)/温度状态(expr)`；2 号车 `运动方向/当前RFID/X轴位置/Y轴位置/Z轴位置/三轴合计(expr)`；3 号车 `运动方向/进料状态/皮带转向(expr bit)/皮带报警(expr bit，报警 err)/当前RFID`。
  - 模拟发送：`D:/Temp/rgv-demo/setup.mjs`（写入/清理演示协议与绑定，`--clean` 清除）与 `D:/Temp/rgv-demo/send.mjs`（从 127.0.0.2/3/4 三个源地址各连 TCP 6000，每 300ms 发一帧：温度 60+38·sin 在 22~98℃ 波动、三轴 ±1500/±900/±450mm 正弦、皮带按相位切换正转/反转/报警；进程 PID 23868，日志 `D:/Temp/rgv-demo/send.log`）。演示前已停掉 30 台虚拟车（`POST /api/virtual-cars/{id}/stop`），恢复用 `POST /api/virtual-cars/{id}/start`。
  - 验证（Edge headless CDP 1600×1000）：设备列表出现 3 台在线（协议名「演示·1号车 背负温度」等），单车页 1 号车显示 5 项指标（背负温度 89.0℃ 温度偏高 / 温度状态 偏高 高亮），全屏监控 3 卡分别显示各自专属指标且数值实时变化；轮询 45s 观测到 1 号车 `tone-warn`（80.6~94.5℃ 偏高）与 `tone-err`（95.3~98.0℃ 过高）、3 号车 `皮带报警` `tone-err`、`皮带转向` `tone-ok 正转` / `tone-warn 反转`；0 异常。截图 `D:/Temp/rgv-verify2/demo-single-1.png`、`demo-wall.png`、`demo-wall-2.png`、`demo-wall-err.png`、`demo-wall-belt-alarm.png`。
  - 结论：差异化能力（协议模板 + 设备绑定 + 展示属性/规则）完全由配置驱动，无需改代码；演示配置目前留在 `dist/RgvCollector/config`（protocols.json 3 个 demo 方案、devices.json 3 条 127.0.0.x 绑定），清理执行 `node D:/Temp/rgv-demo/setup.mjs --clean` 并结束发送进程。

- 2026-12-21 差异化演示改为**默认自带 + 开关 + 一键启停**（用户：「把这些当成默认自带的，加个开关，一键启动，一键停止」）：
  - 后端新增 `src/RgvCollector/Tcp/DemoScenarioBuiltins.cs`（内嵌 3 个 demo 协议方案 `demo_temp/demo_axis/demo_belt` 与 3 条绑定 `127.0.0.2/3/4` 的 JSON）与 `src/RgvCollector/Tcp/DemoScenarioService.cs`（单例）：构造时调用 `EnsureRegistered()` 把缺失的 demo 协议/绑定补进 `protocols.json`/`devices.json`（已有则保留用户修改）；`Start()/Stop()/Status()`；后台循环从 127.0.0.2/3/4 源地址连本机 `_config.Service.Tcp.Port`，每 300ms 发一帧（温度/三轴/皮带公式与旧 send.mjs 相同），并通过 WS 广播 `{type:"demo-scenario",status}`。不再需要外部 Node 发送脚本。
  - API（`src/RgvCollector/Api/ApiEndpoints.cs`）：`GET /api/demo-scenario`、`POST /api/demo-scenario/start`、`POST /api/demo-scenario/stop`；`Program.cs` 注册 `AddSingleton<DemoScenarioService>()`。
  - 前端 `web/src/views/VirtualCarView.vue` 顶部新增「差异化演示」卡片：开关（`label.switch`）、「一键启动」「一键停止」按钮、3 台演示车状态行（上报中/已停止、feature、协议、key、已发帧数）；每 1.5s 轮询 `/api/demo-scenario`。
  - 验证：`dotnet publish` → `dist/RgvCollector` 并重启 8080（停止旧 dotnet 与外部 send.mjs，`Start-Process dotnet RgvCollector.dll`）；API 实测 start 后 3 车 `online=true`、tick 递增；Edge headless CDP 实测卡片：初始运行中 → 一键停止（badge 已停止、switch 关、3 车已停止、`/api/devices` 3 车 offline）→ 开关打开（上报中、已发帧数递增）→ 一键停止 → 一键启动，全屏监控 3 卡显示各自专属指标，0 异常。另用旧版释放包 config 起隔离实例验证：启动后自动补齐 `proto_default,demo_temp,demo_axis,demo_belt` 与 3 条绑定。构建产物 `assets/index-CVDWPVtH.js` / `index-zEYjmuWH.css`。

- 2026-12-21 「虚拟小车」列表加**一键启停**（用户：「这个也加上一键启停」）：
  - 后端 `src/RgvCollector/Api/ApiEndpoints.cs` 新增 `POST /api/virtual-cars/start-all`（逐台 `StartAsync`，已运行的不重复启动，返回 `{started, already, failed:[{id,name,error}], statuses}`）与 `POST /api/virtual-cars/stop-all`（`virtualCars.StopAll()`，返回 `{ok, statuses}`）。
  - 前端 `web/src/views/VirtualCarView.vue` 的「虚拟小车」卡片头新增「一键启动」「一键停止」按钮（`allBusy` 防重复点击；全在运行时启动禁用、无运行时停止禁用），函数 `startAllCars/stopAllCars`，失败时 toast 列出第一台失败原因。
  - 验证（Edge headless CDP 1600×1000）：初始 0 台 → 一键启动后 30 台运行中（按钮状态翻转）→ 一键停止回到 0 台 → 再一键启动 30 台，0 异常。产物 `assets/index-ByUCV3QL.js` / `index-DIfHOYBN.css`，已 publish 到 `dist/RgvCollector` 并重启 8080（PID 42376）。重启后「差异化演示」开关复位为停止（状态不持久化，配置仍在）。

- 2026-12-21 修复「差异化演示」重新启动后出现「未匹配连接 3 / 未知设备（在线未匹配）127.0.0.2/3/4」（用户截图问「这个是什么情况？」）：
  - 原因：演示停止后 3 台演示车变为离线，用户在设备监控点「清理离线」（`POST /api/devices/clear-offline` / `DELETE /api/devices/{key}`）会同时删除离线设备的绑定，`devices.json` 变空；`TcpServerService` 建连时按 `_config.FindBinding(remoteIp)?.ProtocolId` 定协议，绑定丢失后回退默认 `proto_default`，A1/A2/A3 帧头匹配不了任何模板 → `unmatchedBytes == totalBytes`、protocolId 为空、unknown=true，不计为小车。`DemoScenarioService.EnsureRegistered()` 此前只在服务启动（构造函数）调用一次，`Start()` 不会补回绑定。
  - 改法：`src/RgvCollector/Tcp/DemoScenarioService.cs` 的 `Start()` 在 `if (_cts == null)` 分支、`_tick = 0` 之前调用 `EnsureRegistered();`，演示每次重新启动前自动补齐缺失的 demo 协议与 3 条绑定（`lock(_gate)` 可重入）。
  - 验证：重新 build/publish 到 `dist/RgvCollector` 并重启 8080（PID 17844）；启动后 `/api/devices/bindings` 已有 3 条；`POST /api/demo-scenario/start` 后 3 车 connected/sent 递增，`/api/devices` 显示 `127.0.0.2`（demo_temp，演示·1号车 背负温度）、`127.0.0.3`（demo_axis）、`127.0.0.4`（demo_belt）online=true，`/api/connections` 对应连接 `unmatchedBytes: 0`、`unknown: false`。
  - 备注：这是测试环境（未打包，m01313）；如演示停止状态下把 3 台车「清理离线」，再次一键启动会自动恢复绑定。
- 2026-12-21 **生产包（自包含 win-x64）**（用户：「你现在准备打包吧  我准备上工程电脑去测试了」）：
  - 发布：`dotnet publish src/RgvCollector/RgvCollector.csproj -c Release -r win-x64 --self-contained true -p:DebugType=None -p:DebugSymbols=false -o dist/RgvCollector-publish`（runtimeconfig 为 includedFrameworks 9.0.14，无 pdb）。
  - 组装 `.tmp-pkg/build-package.mjs` → `release/RgvCollector-package/RgvCollector`（357 文件，无 web.config/appsettings.Development.json/pdb/data/logs/virtual-cars.json），压缩为 `release/RgvCollector-1.0.0-win-x64-selfcontained-20261221.zip`（49,444,488 B，根 `RgvCollector\`，SHA256 `0A009ABE8278B58B3BE8925381C89959AFC99CF39F4586D1549704A9D0C80B10`）。
  - 包内 config：`service.json`（9 项默认 monitorDisplay、8080/6000、listenAddress 0.0.0.0、defaultProtocolId proto_default）、`protocols.json`（proto_default PLC-C5 56 2 模板；proto_f5 RCS 仅保留 f5up 接收，删除测试模板 tpl_5losc69；activeProfile=proto_default）、`devices.json` 空、`assistant-commands.json`、`template-drafts.json` 空；demo_* 协议与 127.0.0.2/3/4 绑定由 `DemoScenarioService.EnsureRegistered()` 运行时自动补齐。
  - 前端产物：`wwwroot/assets/index-ByUCV3QL.js`（1,117,504 B）、`index-DIfHOYBN.css`（130,681 B）及 br/gz。
  - `deploy/DEPLOY-README.txt` 更新（构建日期 2026-12-21、配置检查、新增「九、本次包相对 2026-12-19 包的变化」）；三个 bat 已在包内确认纯 ASCII + CRLF。
  - 冒烟（包复制到 `dist/_pkg-smoke`，改端口 18085/16005 后直接运行包内 `RgvCollector.exe`）：`GET /` 200 且引用新 assets；`/api/assistant/state` maxSessions=4 初始 1 个会话；`/api/protocols` 启动后自动含 proto_default、proto_f5、demo_temp、demo_axis、demo_belt；`/api/devices/bindings` 自动恢复 3 条；`/api/virtual-cars` 为 0；`POST /api/demo-scenario/start` 后 3 车 connected、`/api/devices` 3 台 online、`/api/connections` unmatched=0 unknown=false；`/api/frames` 字段解析正确（1 号车 背负温度/序列号；2 号车 X/Y/Z 轴位置；3 号车 进料状态/皮带状态/皮带报警）。停→再启正常。zip 解压 357 文件与包目录逐文件哈希一致。临时目录已清理。

- 2026-12-21 设备身份改造：底层 MAC + 逻辑设备别名（用户：「设备列表的底层判断ID应该是设备的MAC…要引入一个别名的概念」「会有这种切换」「唯一的」）：
  - 问题：身份此前每帧临时算，`DeviceManager.ProcessOneFrame` 按协议字段（小车ID/设备ID）取值、取不到回退 IP；协议不对→帧不匹配→掉线；协议换→身份字段名不同→新建另一台设备；同 IP 多台→串设备。
  - 做法：新增配置 `config/device-identities.json`（`DeviceIdentity{Key, Macs[], Ids[]}`，`src/RgvCollector/Config/DeviceIdentity.cs`），记录「逻辑设备（Key=别名）↔ 网卡 MAC 列表 ↔ 各协议身份值」。`Devices/ArpResolver.cs` 用 Windows `iphlpapi.dll SendARP` 按对端 IPv4 取 MAC（回环/跨网段返回空）。`TcpServerService.HandleClientAsync` 建连时 `conn.Mac = ArpResolver.Resolve(...)`，`_config.FindKeyByMac(conn.Mac)` 命中则 `conn.DeviceKey = macKey`、按该绑定定协议，并调用 `_devices.OnConnected` 立即置在线（不等第一帧）。
  - `DeviceManager.ProcessOneFrame`：有 DeviceKey 就沿用；否则用身份字段值经 `ConfigStore.FindKeyByAlias`（Key 或 Ids）或直接当 key；随后 `LearnAlias`、`LearnMac` 学习映射。已被其他逻辑设备占用的 MAC 不抢；同一 Key 已有另一 MAC 的在线连接时新 MAC 不自动并入，写 `DeviceSnapshot.IdentityConflict`（日志也告警），等对方断开后再来帧才并入。`ConfigStore` 增加 `Identities/FindKeyByMac/FindKeyByAlias/LearnMac/LearnAlias`；`DeviceSnapshot`/`ConnectionSnapshot` 增加 `Mac`，`DeviceSnapshot` 增加 `IdentityConflict`；新增 `GET /api/devices/identities`。
  - 前端 `MonitorView.vue`：设备卡与未匹配连接行显示 MAC，`identityConflict` 非空时设备卡显示红色「身份冲突」徽标（title 为完整提示）。产物 `assets/index-BxqvlOzM.js`、`index-DIfHOYBN.css`。
  - 验证（本机以太网 192.168.1.188 MAC B0-25-AA-6F-4D-F9、WLAN 192.168.2.165 MAC A8-59-5F-55-BB-AD，向 6000 发 proto_default 下行帧并把小车ID 改成 99/98）：首次发送 99 → 设备 key 99、mac 已记；同 MAC 重连不发帧即 online（帧数不变 4）；发 8 字节垃圾 → unmatched=8、仍算 99 且不产生 unknown；换 WLAN 同 ID → 仍是 key 99，identity.macs 变成两条；两个接口同 ID 同时在线 → `identityConflict` =「设备 99 已有另一个 MAC 在线（B0-25-…），新 MAC A8-59-… 未自动并入」，identity 不写入第二 MAC；第一个断开后再发一帧 → 合并、conflict 清空。UI 设备 pill 文本：`ID 99 · 192.168.2.165 · A8-59-5F-55-BB-AD`，`.badge.err` 计数 0（无冲突时）。
  - 测试后已清空测试 identity（`dist/RgvCollector/config/device-identities.json` = `{"identities": []}`），重启 8080（当前 PID 19324），重新启动 30 台虚拟车 + 差异化演示（/api/devices 33 台在线、connections unknown=0）。

- 2026-12-21 给**帧模板 / 字段表**加导入导出（用户问「这个不应该支持一个导入导出吗」）：
  - 设计参照常用命令的 `commandTransfer.js` 做法，纯前端序列化与解析，不改后端接口；导入只改当前页面数据，仍需点「保存并生效」才 `PUT /api/protocols` 落盘。
  - 新增 `web/src/lib/frameTemplateTransfer.js`：格式标识 `rgv-frame-template`（`kind:'library'`，整份协议方案的帧模板）与 `rgv-field-table`（`kind:'fields'`，当前模板的字段表），`version: 1`；解析兼容 envelope、裸模板数组、单个模板、`{templates}`/`{fields}` 与裸字段数组，非法输入返回错误文本；导入的帧模板一律重新生成 id、同名改「（导入）」/「（导入 N）」，不覆盖已有模板；字段表导入支持「替换」或「追加」两种方式（追加同名同样改名）。文件名 `rgv-帧模板-YYYYMMDD-HHmm.json` / `rgv-字段表-…json`。
  - 新增 `web/src/components/TemplateTransferModal.vue`：文本域 + 选择本地 .json + 全选文本，输入后 220ms 自动解析预览（条目数、将追加/替换、改名名单、告警），显示「导入只改当前页面内容」提示。
  - `web/src/views/ProtocolView.vue`：帧模板卡头加「导入模板 / 导出模板」，字段表卡头加「导入字段 / 导出字段」（无字段时导出禁用）；模板导入后自动选中第一个新模板，字段导入后可选择替换或追加。
  - 验证：`web/src/lib/frameTemplateTransfer.js` 单元检查 20 项全通过（往返、裸数组、单模板、字段 envelope/裸数组、非法 JSON/空对象、命名去重、文件名）；构建通过（JS 1,130,429 B / CSS 132,562 B，入口 `index-Cr0tR_0f.js`、`index-DjfdZDUx.css`）并同步到 `dist/RgvCollector/wwwroot`；Edge CDP 实测：导出模板 2 个（接收、新帧模板）下载 `rgv-帧模板-20261221-1026.json` 无 id 字段；非法 JSON 显示解析错误且确认按钮禁用；导入 2 个模板预览改名「接收（导入）」、确认后 toast「已导入 2 个帧模板，记得点击「保存并生效」」；字段替换 2 个、字段追加 2 个（字段A（导入）…），导出字段得到 4 个字段；未保存后服务端 `/api/protocols` 仍为原 2 模板（数据未污染）；390 宽下弹层 358 宽无横向溢出。

- 2026-12-21 修「改了绑定协议方案，实时遥测卡上的协议徽标没跟着变」（用户把 127.0.0.1 绑到 RCS 后徽标仍是 PLC-C5 56）：
  - 原因：`DeviceSnapshot.ProtocolId/ProtocolName` 来自**运行态**（最后一次解析所用协议）；绑定只记在 `BoundProtocolId`。`MonitorView.vue` / `MonitorWall.vue` 的 `protocolOf` 优先取运行态 → 运行态协议名，`boundProtocolId` 排最后，再兜底默认协议；而离线/纯绑定设备不在 `/api/devices` 里，是 `mergedDevices` 合成的 `prebound` 占位项，原来只有 `protocolId:''`，根本没带 `boundProtocolId` → 一律显示默认协议 PLC-C5 56。
  - 改法：`mergedDevices` 的 prebound 项补 `boundProtocolId: b.protocolId || ''`；两处 `protocolOf` 把绑定协议提到最前（绑定为空或协议已不存在时再退回运行态/默认）。
  - 验证：构建新产物 `assets/index-uXXTWrG6.js`（1,152,046 B）/ `index-BDd_IF7z.css`（137,695 B），同步 `dist/RgvCollector/wwwroot`（未重启服务）；Edge CDP 打开 `#/monitor` 选中 127.0.0.1，车体卡头显示「RCS · 3D 视图」、遥测卡徽标显示「RCS」，0 报错。设备下次连上时会按绑定协议 RCS 解析。

- 2026-12-21 未匹配字节计数支持手动清空 + 已连接设备改绑定协议立即生效（用户「未匹配帧数加手动清空和一键清空所有车」「已经连接会直接切换吗」）：
  - 原因：`PUT /api/devices/bindings` 之前只 `SaveBindings` + `BroadcastAllDevices()`，不改已建立连接的 `ConnectionContext.ProtocolId`，在线连接仍按旧协议解析；`ConnectionMonitor` 也没有清未匹配字节的能力。
  - `src/RgvCollector/Devices/ConnectionMonitor.cs` 新增 `ApplyBindingProtocols(ConfigStore)`（遍历未关闭连接：先按 `DeviceKey`、再按 `RemoteIp` 找绑定；绑定协议非空且与连接当前协议不同 → 改 `ProtocolId` 并把 `UnmatchedBytes` 归零；绑定协议为空视为跟随默认，跳过）与 `ClearUnmatched(string? deviceKey)`（带 key 只清该设备连接；不带 key 清全部连接，且 `DeviceKey` 为空的未知连接同时把 `TotalBytes` 归零；返回连接数和字节数）。
  - `src/RgvCollector/Api/ApiEndpoints.cs`：`PUT /api/devices/bindings` 保存后、`BroadcastAllDevices()` 前调用 `connections.ApplyBindingProtocols(configStore)`；新增 `POST /api/connections/clear-unmatched`（可选 query `deviceKey`），返回 `{ connections, bytes }`。只清计数，不删历史报文和原始文件。
  - `web/src/views/MonitorView.vue`：设备列表头部汇总行加「清空未匹配」按钮（无计数或清空中禁用，一键清所有车）；设备卡片上的「未识别 N B ×」徽标可点击，只清该设备；右键菜单加「清空未匹配计数（N B）」。`web/src/style.css` 加 `.badge-clear` / `.badge-x` 可点样式。
  - 验证：`.tmp-verify/unmatched-test.mjs` 对 6000 端口实发 demo_temp 帧和垃圾字节——127.0.0.2 连接 unmatched=9，`clear-unmatched?deviceKey=127.0.0.2` 返回 `{connections:1,bytes:9}` 后该连接 unmatched=0；`PUT bindings` 把 127.0.0.2 从 demo_temp 改成 demo_axis 后不重连 `conn.protocolId` 立即变为 demo_axis，改回即回 demo_temp；127.0.0.4 发垃圾产生未知连接 total=unmatched=6，不带 key 清空后两者都为 0。`.tmp-verify/unmatched-ui.mjs`（Edge CDP）：点徽标 toast「已清空设备「1号车 · 背负温度」的未匹配计数（7 B）」，右键菜单「清空未匹配计数（7 B）」可点并生效，390 宽下点头部按钮 toast「已清空 1 条连接的未匹配计数（7 B）」且无横向溢出，0 控制台报错。
  - 构建：JS `index--2u7k_KV.js` 1,153,780 B / CSS `index-aUl2diBB.css` 137,980 B，已同步 `dist/RgvCollector/wwwroot` 并重启服务（PID 44296）。测试后恢复绑定 4 条，无残留设备与连接记录。

- 2026-12-21 重新打包为单文件（用户问「为什么打包文件的 DLL 还是散在根目录下」）：
  - 原因：上午的生产包用的是 `dotnet publish -c Release -r win-x64 --self-contained true`，没带 `-p:PublishProfile=win-x64-singlefile`，所以得到的是普通自包含目录：`RgvCollector.exe` + 333 个 `.dll`（System.*、Microsoft.AspNetCore.*、coreclr 等）+ deps/runtimeconfig 散在 `RgvCollector\` 根下。`deploy\publish.bat` 与 `Properties\PublishProfiles\win-x64-singlefile.pubxml` 本身没问题，只是打包时没走该 profile。
  - 现在：`dotnet publish src\RgvCollector\RgvCollector.csproj -c Release -p:PublishProfile=win-x64-singlefile -o .tmp-pkg\publish`（TEMP/TMP=.build-tmp）→ 产物只有 `RgvCollector.exe`（50,199,068 B，内含运行时与原生库，启动时自解压到 TEMP）+ `wwwroot/` + 3 个 bat + `appsettings.json` + `RgvCollector.staticwebassets.endpoints.json`；无 .dll / .pdb。
  - 包：`release\RgvCollector-1.0.0-win-x64-singlefile-20261221.zip`（45,727,079 B，21 个条目，SHA256 `40204061C62811298D2E0260EAF04725E81FA7783E55D9CBF0090F9C02D66E35`）；`config\` 沿用上午已验证的 5 个文件（devices.json 空、protocols.json 仅 proto_default / proto_f5 等）；`DEPLOY-README.txt` 第九节补充本次新功能 4 条（设备身份 MAC+别名、帧模板/字段表导入导出、未匹配计数清空、绑定协议即时生效与徽标）；旧的多 DLL 包 `RgvCollector-1.0.0-win-x64-selfcontained-20261221.zip` 已删除。
  - 冒烟（解压到 `dist\_pkg-smoke`，端口改 18086/16006，TEMP 指向 `.runtime-tmp` 后直接运行单文件 exe）：`/api/status` home 正确；`GET /` 引用 `index--2u7k_KV.js` / `index-aUl2diBB.css`（最新前端）；`/api/protocols` 含 proto_default、proto_f5、demo_temp、demo_axis、demo_belt；`/api/devices/bindings` 自动 3 条 demo 绑定；`/api/virtual-cars` 0；`POST /api/demo-scenario/start` 后 3 台设备在线且 `unmatched=0/unknown=false`，`/api/frames?limit=5` 有解析数据；停演示正常；zip 解压 21 个文件与包目录逐文件哈希一致；临时目录已清理。

- 2026-12-21 地图编辑**演示线自动闭合与轨长联动**（用户反馈「不能闭环，长度稍微不对就错位」；后续要求：演示线不输入准确长度，以 RFID + Mark 为锚点，选两端或唯一目标一键闭合，允许小幅侧偏自动找齐；本轮不开发 RFID/Mark、不发布/不重启服务/不动后端或真实设备）：
  - 根因与复现：默认 19 件、21 组连接是带并联支路的网络；旧改长只改该件尺寸，中心不动时 `m1` 1196→1250 两端各移 27 mm、原连接断开。旧状态把 `freeCount===0` 等同于已闭环，但默认 `buildRouteFromMap` 的路线只取含起点 P 的 12/19 件局部环。旧 `serializeMap` 舍入使重导入后共线端口失配。删除 79 mm 的 `m7` 后，真实目标缺口是 `m14:exit↔m18:a`，全图仍有原局部环可跑，但全图端口未闭合。
  - 实现（`web/src/components/track-models/trackRegistry.js`）：保留 `JOIN_TOLERANCE=0.8`、`DIR_TOLERANCE=-0.85` 不放宽。新增 `updateInstanceParamsWithLinkage`：自身保持位姿，按端口位移刚体平移邻接分量、核对全部旧配对并拒绝不一致的闭环多路径；`placeModuleAtPortWithFit`/`fitStraightToGap` 仍作可选的同轴精确补齐。序列化提升到位置 6 位、旋转 10 位小数，参数保留实际值，导入兼容旧格式。
  - 演示主交互（`web/src/components/track-models/trackRegistry.js` 的 `analyzeAutoCloseGap/findAutoClosures/autoCloseGap` + `web/src/views/DemoView.vue`）：按两端点真实间距生成演示直轨（同轴或斜置），只需点「一键闭合」；多候选不自动选，点列表按钮或「点选两个端口」明确指定。验收固定端点误差，不靠放宽容差；补段只追加，不改原轨道/工位/模块标识。演示补段下限 1 mm、上限 6000 mm、两端相对连线偏转各≤30°，错误方向、同模块、跨层、过短/过长、竞争抢接和重复编号均拒绝且不改图。普通手动直轨仍保留 200 mm 下限；同轴精修、弯轨、切轨、工位、导入导出与运行切换保留。
  - 实测：删 `m7` 后一键生成 79 mm 同轴补段，旧连接全保留、误差 0、空闲口 0，路线仍为原局部环 14352.566 mm（12/19 件，补段不在该局部环）。删 `m7、m2` 并把 `m8` 联动改到 1700 mm 后，有 2 个候选；选斜接候选按真实轴向缺口 79 mm、侧偏 40 mm 生成 88.549421 mm 补段（最大偏转 26.854°），误差 0，行车路线 17688.899 mm、15/18 件且包含该补段；仍有 2 个空闲口，故只称“目标缺口闭合/局部环可运行”，不称全图闭合。再补剩余内环缺口 669 mm 后空闲口为 0，最终路线选较短的 12/19 件内环。
  - 验证：`web/tests/map-editor-closure.test.mjs` 共 21 项全通过（含旧 15 项精确联动/导入导出/工位/三维端口，新增 6 项一键闭合、40 mm 侧偏、歧义点选、1/5/79/650.123456/5999.875 mm 缺口、短于 1 mm、跨层、反向、超 30°、竞争抢接等）。`npm run build` 成功（Vite 6.4.6，79 modules），源目录静态产物为 `src/RgvCollector/wwwroot/assets/index-CujSA33R.css`、`index-CsOAXfkR.js`；未动 `dist`/发布包/服务。Edge headless 对隔离 Vite preview 实测真实按钮/导入导出：默认状态、删 `m7` 后点击一键闭合、导出看到 79 mm 新件、切换到当前拼装路线可运行；歧义列表不擅自选，点选 860 mm 补段后显示“目标缺口已闭合，但另有 2 个空闲端口，全图未闭合”（14/19 件、16924.766 mm、空闲 2）；导入斜接场景、点选斜接候选后界面显示 88.549 mm/最大偏转 26.854°，切运行路线标签 `环长 17689 mm · 单车`、无报错。证据见 `docs/code-changes/2026-12-21-地图编辑自动闭合与轨长联动.md` 及 `docs/code-changes/assets/2026-12-21-map-editor-closure/`（11 张截图、browser-verify.json）。
  - 未验证/边界：未在浏览器自动化中完成真实 3D 画布上两次射线点选（按钮状态、取消与提示已实测；明确端口对的闭合由单元测试与 DOM 候选点选实测），未做真实设备、后端接口集成、长时间动画/碰撞或实体尺寸核对。斜接是工字直轨演示补段，不是弯轨几何重建；>30°或竞争写序不满足时只给可操作拒绝提示，需先调整或删除轨道。后续若要“RFID + Mark 为位置锚点”，应把锚点作为拓扑与位置约束接入，不用精确尺寸输入门槛替代。

- 2026-12-21 同日返修**演示线略超长直轨自动缩短、真实画布端口直点与显示简化**（审核发现：用户已手动铺到接近缺口但多出几毫米时，原实现只报端口反向，仍逼用户手算；t1 的 21 项测试保留为基线，本次在其上扩充至 25 项）：
  - 规则（`web/src/components/track-models/trackRegistry.js`）：`AUTO_CLOSE_MAX_SHORTEN_MM=30`。仅当一端属于已铺直轨、该直轨另一端已连接（单锚定）、地面且同轴共线、端口方向互反、侧向偏差≤0.001 mm、自由端实际越过目标 0–30 mm 时，保留锚定端和朝向，中心沿自由端朝向的反方向回退越程的一半，长度减越程；无新模块，不移动旁路。超过 30 mm、缩后短于 1 mm 或原长一半、工位落出新轨范围均拒绝，原样不改图。真同向/无法由直轨缩短的反向、完全悬空重叠、跨层不缩短。若两端都是可缩短的单端已接直轨，列出两种候选让用户选，不擅自截断一端；先点端存在保护性拒绝时返回该原因。旧端口配对逐 key 校验，竞争抢接整次回滚。
  - 工位保持：直轨自由端为 `out` 缩短时工位偏移加越程一半，为 `in` 时减越程一半，使工位世界坐标不变；重导入仍保留工位 key。`findAutoClosures` 改为单次 `buildPortIndex`，逐对复用 `analyzeAutoCloseIndex`；`analyzeAutoCloseGap` 只是兼容包装。既有绝对连接判定 `JOIN_TOLERANCE=0.8`、`DIR_TOLERANCE=-0.85` 和 30° 演示补段上限不改。
  - 交互（`web/src/views/DemoView.vue`）：一键闭合/明确选两端口都可触发自动缩短；成功后只重建被缩短件，面板轨长用至多三位小数显示，导出 `params.length`、坐标、旋转仍保内部精度。端口标记新增不可见 `CircleGeometry(0.36)` 拾取面（不改视觉），真实点击空心环中心/周围也能命中。冲突建议中的旧按钮名改为实存按钮「同轴精确补齐（可选）」；闭环与局部可运行状态的分层仍按实际端口配对和路线覆盖，不以减少空闲口冒充闭环。
  - 实测几何与回归（`web/tests/map-editor-closure.test.mjs`）：删正长轨 `m2` 打开 669 mm 缺口后，从 `m17:a` 或 `m19:b-rear` 任一侧普通延伸一根 674 mm 直轨（越过 5 mm），一键闭合均只把该直轨缩到约 669 mm、无新增；锚定端与 20 组旧连接保留，正序或反序指定两端均可闭合，残差在浮点误差级，空闲口 0，路线回到 14352.566 mm、12/19 件且含被缩短件。总越程 10/30 mm 边界可缩，30.5/50/75 mm 及缩后不足半长拒绝；合成双路径“两端均略超长”给出 2 候选，分别只缩短所选端，工位偏移 70→72.5 mm 时世界坐标与范围保持，仍 2 空闲口时只报目标缺口闭合、不冒充可运行；同向、悬空重叠、跨层不触发缩短。老 21 项仍全通过，`cd web; node --test tests/map-editor-closure.test.mjs` 为 **25 tests / 25 pass / 0 fail**。
  - 浏览器验收：仅对循环地址上的隔离 Vite preview、Edge headless 原生 CDP 输入做前端验证，并非既有服务。对最终静态产物重跑成功：①删 `m2` 的 674 mm 单锚直轨一键后显示轨长 `669`、空闲口 0、状态“端口已全配对 · 可跑局部环 14353 mm（途经 12/19 件）”，当前拼装运行标签 `环长 14353 mm · 单车`；②删 `m19` 后由真实鼠标事件点画布上的绿色环心（不点候选），正序 `m2:out→m3:in`、反序 `m3:in→m2:out` 都生成 860 mm 直轨，状态 16925 mm、14/19 件、仍 2 空闲口，反序件朝向相反；③删 `m7、m2` 且 `m8→1700` 的斜接场景先列 2 个候选不改图，用户点选后斜接 88.549 mm/26.85°，面板与提示无四位以上长小数，选中的轨长框只显示 `88.549`，导出仍是 88.54942122789664，`m8=1700` 与 P/B/A 工位标识保留；当前拼装实际跑在 17688.899 mm、15/18 件且含斜接补段的局部环上，标签 `环长 17689 mm · 单车`，全程无运行时异常/错误日志。缩短件导出原始长度为 668.9999999975194 mm（面板 669 mm），属几何求解的浮点尾差，不是放宽连接容差；重导入时按已落盘坐标/精度重新索引。
  - 证据：新增返修报告 `docs/code-changes/2026-12-21-地图编辑自动缩短与画布验收.md`；13 张最终截图与 `browser-verify.json` 在 `docs/code-changes/assets/2026-12-21-map-editor-closure-repair/`。前端最终构建（Vite 6.4.6，79 modules）为 `src/RgvCollector/wwwroot/index.html`、`assets/index-YqSX6p27.css`、`assets/index-DRZwvMjX.js`；只更新源目录静态产物，未发布、未重启业务服务、未改后端/运行数据/真实设备，也未新增 RFID/Mark 实现。
  - 未验证/边界：自动化只证明该浏览器视口、这些场景下按钮/真实画布点选、JSON 导出和当前拼装运行一致；未做实体包络、碰撞、长时间动画稳定性或现场轨道核验，斜接仍是演示直轨而非重建真实道岔。30°、30 mm 与半长保护是演示线误接防护阈值，不能当作现场机械允许偏差。后续若接入 RFID/Mark，应让锚点参与拓扑/位置约束；实际投产仍需现场尺寸与通行确认。

- 2026-12-21 地图编辑升级为 **C 混合式 2D 地图编辑 + 原 3D 运行**：同轮完成前端基础编辑流程，并把固定弯轨、左右旋转切轨收成单入口 A/B 形态（Tab 切换、悬停先预览、点击才落轨）；未动后端、部署、真实设备，未重启或发布既有服务。
  - 新画布 `web/src/components/map-editor/MapEditor2D.vue`（约 6.1 万字节）嵌入 `DemoView.vue` 编辑态：左侧自动闭合/模块库/属性/地图状态/JSON，中央大 SVG 画布（X→右、Z→下），沿用注册表 `worldPaths/worldPorts/stationWorld` 与 `editMap`，俯视轨道画 casing/body/groove/center，旋转切轨与平移台画简化底形，路径 `jumps` 不画成实轨；端口/工位用固定屏幕尺寸覆盖层。支持滚轮以指针为中心缩放、拖背景平移、居中适配、点轨道选中、Delete 删除、数字输入、直轨精确补齐、工位 P/A/B/无与偏移、参数联动、一键闭合/点选两端口及候选、JSON 导入导出/复制/下载/恢复默认；左侧内容较长时画布 ResizeObserver 自适应。编辑态不渲染隐藏的 3D WebGL（`animate` 在 edit 早退），回到运行后 `nextTick` resize 并继续原 3D 双车/拼装闭环演示。
  - 模块库 `web/src/components/track-models/trackRegistry.js` 新增 `MODULE_LIBRARY`（5 项：直轨、固定弯轨 A=curve-left/B=curve-right、旋转切轨 A=rotation-left/B=rotation-right、平移切轨、单轨 90° 旋转）和 `getLibraryEntry(id)`；模板用清晰镜像方向图标、`<kbd>Tab</kbd>` 提示、形态卡 `aria-pressed`/选中态。`TRACK_MODULES` 的 7 个旧标识、旧图读写与已放置实例均不改名；A/B 只是界面变体元数据，不写入旧图。
  - 防止自动选口抵消切换：`ordinaryPlacement(def, params, targetEntry, instances, beforeIndex, forcedEntryPortId = null)` 在显式入口时只调用 `placeModuleAtPort(...entryPortId)`；`placeModuleAtPortWithFit(..., options={})` 支持 `options.entryPortId`（端口不存在则 `unknown-entry-port` 拒绝，不改图），显式入口 reason `explicit-entry`，未指定入口时仍保留原 `placeModuleAtPortToFill` 回退及原提示兼容。**t2 审核后修正**：组件改用 `variantPlacementOptions`——固定弯轨显式传 `entryPortId: def.entryPort` 保持同端口 A/B 反向；旋转切轨只固定 left/right 手性、不锁 common，在该手性内由原 ToFill 从 common/a/b 中优先选能完整复原的入口。预览几何与点击落轨**共用同一 `computePlacement(targetKey)`**。
  - 预览：仅固定弯轨/旋转切轨选中且非自动点选模式时，悬停空闲端口由 `placeModuleAtPortWithFit` 计算临时实例 id `__variant-placement-preview__`，只供 `worldPaths` 画半透明 `.me-preview`（`pointer-events:none`），不 push 到 `editMap`、不进入端口配对/拾取/序列化；离开、Tab 切换替换、落轨、Esc、卸载时清空临时预览与监听/observer。Tab 仅在该悬停放置情境且焦点不在 input/textarea/select/button/link/summary/contenteditable/ARIA 控件时以 window capture 拦截并 A↔B；Shift+Tab 永不拦截，自动闭合点选中/运行模式不拦截；Esc 在非文本输入时退出点选或清预览而不改所选形态。鼠标点形态卡后 blur 按钮，避免随后在端口上的 Tab 被按钮焦点放行；键盘激活仍保留控件原生导航。
  - 实测（隔离预览 `127.0.0.1:4317` + Edge headless 原生 CDP 输入，1600×1200，最终构建产物）：删 m14 后同端口 `m7:out` A 预览终点 `(4700,2180)`；Tab 立即切 B，预览终点 `(4700,3220)`，地图仍 18 件；点击落 m20 `curve-right`（x=4467,z=2933,rot=1.5707963268），路径点串与预览逐字符相同。重置后 B→Tab A→点击，m20 `curve-left`（x=4467,z=2467,rot同上），与 A 预览一致且 0 空闲端口、缺口闭合。缺口另一端 `m8:out` A→Tab B→点击得 m20 `curve-right`（x=4467,z=2467,rot=0），同样 0 空闲端口且路径等于预览；即两种方向都能从缺口任一端按实际向外方向拼上，是否闭合取决于方向是否朝向缺口。旋转切轨 A→Tab B 预览两条路径并与 `rotation-right` 落轨一致。
  - 回归：`cd web; node --test tests/map-editor-variants.test.mjs tests/map-editor-closure.test.mjs` 为 **32 tests / 32 pass / 0 fail**（原闭合/缩短基线 25 + 新变体 7：5 入口与旧 ID、显式入口不再被 ToFill 改口、缺口两端×4形态、未知入口拒绝、无显式时兼容、默认旧图往返与预览不落盘）。真实浏览器脚本 `docs/code-changes/assets/2026-12-21-map-editor-variants/verify-browser.mjs` 最终 **34/34 项通过、14 张截图**：含同端口双方向切换/落轨/导出、旋转切轨、输入框 Tab/Shift+Tab 与按钮原生导航且形态/预览不变、Esc 清预览可再悬停、预览点击穿透（pointerdown target=`svg.me-svg`）不放置不选中、预览时导出仍 18 件无 preview 元数据、自动闭合模式 Tab `prevented:false`/无预览/Esc 退出、旧 19 件 JSON 实际导入后与基线深比较完全一致、保留预览直接切运行时编辑组件与预览节点卸载且 3D canvas 可见、运行 Tab 原生、返回编辑重挂载。
  - 构建：`web` 下 TEMP/TMP 指向 `web/.build-tmp` 后 `npm.cmd run build` 成功（Vite 6.4.6，81 modules）；源目录静态产物 `src/RgvCollector/wwwroot/index.html`、`assets/index-BpL8x_w3.js`（1,218,588 B）、`assets/index-DKng6QII.css`（154,973 B），仅更新源目录静态产物，未同步 dist/发布包/服务。证据和报告：`docs/code-changes/2026-12-21-地图编辑2D画布与弯轨变体.md`、`docs/code-changes/assets/2026-12-21-map-editor-variants/`（`browser-verify.json`、`verify-browser.mjs`、01–14 PNG）。
  - 未验证/边界：本轮验收限于隔离预览的 Edge 视口与既有合成地图；未做真实设备、现场尺寸/机械包络、碰撞或长时间运行稳定性验证，未改后端，未发布。自动闭合点选/运行模式的浏览器验证是按钮状态与真实按键焦点/事件探针，不替代后续交互增强与整体联调；用户提供的真实轨道尺寸/现场规则仍需确认后接入。

- 2026-12-21 同日 t2 **2D 拉线铺轨、直轨拖拽调长、撤销重做、命名存档与审核修正**（在 t1 基线上扩展；仅地图编辑前端/测试/记忆/证据，未发布、未改后端、未重启业务服务或操作真实设备）：
  - 空图起步与待放件（`web/src/components/map-editor/MapEditor2D.vue`）：`parseMap` 允许空 `modules` 起点；空图在非自动点选/非拉线/非调长时自动进入待放件模式，仅显示临时 `__pending-placement-preview__` 幽灵实例，不写 `editMap`/历史/导出/存档。工具栏「＋ 待放件」可手动进入，移动鼠标跟随，裸 `R` 只对未吸附待放件绕中心旋转 90°，点击画布才追加正式实例并选中；普通直轨、弯轨、切轨、平移台、单轨 90° 旋转均可用同一路径。无待放件按 `R` 无副作用；空图撤销回到空状态会再次自动进入待放件，重做恢复首件。
  - 端口拉线（同文件）：从空闲端口按下拖动，实时画虚线/吸附环与 `.me-wire-line`；进入目标吸附范围后调用注册表纯函数 `autoCloseGap` 预览将追加或缩短的轨道，ready/invalid 明确分色；地图、端口配对、历史、导出仍为原图。松开有效目标才提交（复用自动闭合/缩短），无效组合给出原拒绝原因且不改图；`Esc` 或拖到空白取消，随后抬起不再提交；短按不放不移动仍等同普通点选端口。待放件模式下不混入拉线。
  - 直轨自由端调长：仅当前选中的、恰有一端已连一端空闲的直轨显示一个白点手柄，避免缺口处多个手柄重叠挡端口。拖动以锚定端世界位置与自由端实际向外方向计算长度，显示旧→新长度实时预览；注册表新增 `resizeStraightFreeEnd(instances, instanceId, rawLength)` 返回 resized/changed（或明确拒绝 code），同步移动中心并保持已连端/旧 links，工位随 rel offset 同步保持世界坐标；工位被顶出新轨范围、双端空闲/已闭合、非直轨、意外吸附/重叠冲突整次拒绝，不提交、不压历史、原地图不变；`Esc` 取消恢复。内置短直轨 m7（79 mm）拖短时保持原长或只增不减，不再被错误夹到 200 mm；普通新直轨仍 200–6000 mm。拉线闭合、拖动、Esc、冲突分别有独立提示。
  - 历史与键盘（`web/src/components/map-editor/mapEditorHistory.js` + 组件）：纯 reducer `createMapHistory/pushMapHistory/undoMapHistory/redoMapHistory`，上限 80、深拷贝快照、不可变、同图/无栈不变化；所有真实地图变更（放置、拉线/缩短、调长、属性、工位、删除、自动闭合、导入、恢复默认、恢复存档）记语义 label，预览/待放/Tab/R/失败冲突不入历史。工具栏撤销/重做按钮及 `Ctrl+Z`、`Ctrl+Y`（兼容 `Ctrl+Shift+Z`）；新编辑清 redo。`Esc` 优先级为拉线→调长→待放→点选→形态预览；Delete 只删已选且无临时拖拽；R 仅待放；Tab 仍仅形态预览或待放形态情境且非原生控件；焦点在 input/textarea/select/contenteditable/ARIA 控件时 R/Ctrl+Z/Esc/Tab 全部让给原生行为，按钮上 Tab/Shift+Tab 亦原生。
  - 模式切换保留历史：`DemoView.vue` 新增 `editorMounted`，第一次进入编辑才挂载 `<MapEditor2D v-if="editorMounted" v-show="mode === 'edit'" :active="mode === 'edit'">`；运行态不销毁 DOM/撤销栈，只隐藏并清临时拉线/调长/悬停/点选，保留待放/选中/历史；组件用单根 `.me-editor-root{display:contents}` 使 `v-show` 生效，非活动时键盘/Resize observer 早退，重新进入重新适配；运行中 Ctrl+Z/R/Delete 不泄漏，往返后重做仍有效。
  - 命名本地存档（`web/src/components/map-editor/mapEditorPersistence.js` + 组件）：仅在点击「保存当前」或输入框 Enter 时主动写 `localStorage['rgv.map-editor.saved-maps.v1']`；名称 `normalizeSavedMapName` 去首尾空白/折叠空白/最多40字；恢复为当前编辑图是可撤销历史动作，同时清除临时拖拽/待放/自动点选；刷新保留存档但不自动套用到启动默认图；不保存预览/待放 ghost，保留旧模块 ID 与旧图格式。损坏 JSON/异常存储/配额失败均隔离且不覆盖原数据。
  - 存档误操作保护（captain 在途审核）：同名保存先用规范化名称判定并显示内联「确认覆盖/取消」，首次新名保存不打断；删除先显示行内「确认删除/取消」。取消不改存储；确认覆盖才写、确认删除才移除，均不进入地图撤销历史。`readSavedMaps` 将损坏/重复/未知模块的原始候选保存在 `preserved`，界面只加载可用项；后续保存/覆盖/删除有效项时把 `preserved` 原样写回尾部，不静默清除用户原始数据。浏览器实测确认提示与取消/确认字节变化，见证据 25–27。
  - 审核修正（弯轨/切轨）：固定弯轨仍锁所选默认入口以保持同端口 A/B 镜像方向；旋转切轨不锁死 common，新增 `variantPlacementOptions(def,{forceExtend})` 仅保留手性，在该手性内由 `placeModuleAtPortToFill` 对 common/a/b 择优（剩余空闲口最少、可完整复原优先）。删默认 `m11` 的两端口、`m17` 的三端口、`m18` 的三端口，共 16 个“端口×手性”在真实浏览器逐一预览→点击→撤销：恰一种手性能完整复原原轨几何/0 空闲，另一手性仍呈可见悬空差异，同端口 A/B 折线不同，预览逐点=落轨。组件布局同时收紧模块库 `minmax(0,1fr)`、省略文本及 kv 防换行，消除左侧 252 px 面板横向溢出。
  - 自动化：`cd web; node --test tests/map-editor-variants.test.mjs tests/map-editor-authoring.test.mjs tests/map-editor-closure.test.mjs` → **45 tests / 45 pass / 0 fail**（闭合基线 25 + 变体 8 + 作者 12；覆盖空图、延伸/回缩/工位/冲突/短轨、拉线预览隔离、历史栈、命名存档覆盖/异常、原始未知条目保留及删 m11/m17/m18 几何复原）。前端 `npm.cmd run build` 成功（Vite 6.4.6，83 modules），源目录产物 `src/RgvCollector/wwwroot/assets/index-rXINZxsa.js`（1,252,265 B）、`index-CseUJomt.css`（159,659 B）；未发布。
  - 真实浏览器验收：隔离 loopback Vite preview（4318）+ 自有 Edge headless/CDP（9342，独立 profile，1600×1250，原生鼠标/键盘）：`docs/code-changes/assets/2026-12-21-map-editor-authoring/verify-browser.mjs` 最终 **157/157 项通过、35 张截图**，`browser-verify.json` 记录全部检查/数据。覆盖空图待放 R/放置/撤销重做、拉线实时预览/自动闭合/无效拒绝/Esc、直轨白点实时调长/工位/冲突/Esc、存档覆盖与删除取消/确认及原始数据不变、空名/配额/损坏存储、未知模块存档保留、刷新后恢复、旧默认图往返语义相等、删 m11/m17/m18 各端口双形态 16 轮预览=落轨/几何复原、输入框/按钮原生 Tab/Shift+Tab/R/Esc/Ctrl+Z、自动点选及运行模式不泄漏、编辑↔运行往返保留撤销/重做。验收后已停自有 preview/Edge（pid30384/30604），清理 `web/.build-tmp` 临时脚本/profile，未杀用户 Edge。
   - 证据与边界：报告 `docs/code-changes/2026-12-21-地图编辑2D拉线调长撤销与本地存档.md`；脚本/JSON/PNG 在 `docs/code-changes/assets/2026-12-21-map-editor-authoring/`（重点是 01–19 交互、25–27 存档确认与未知条目保留、20–24 焦点/运行、E-* 缺口复原）。未做复杂多弯自动寻路、真实设备、后端集成、现场尺寸/碰撞/长时间运行稳定性；本地存档是当前浏览器本机数据，不是后端账本或跨设备同步。

- 2026-12-21 同日 t3 **2D 编辑 / 3D 静态预览 / 运行演示三模式与整体验收**（仅地图前端、测试、记忆/证据；未发布、未改后端、未触真实设备）：
  - 新纯函数 `web/src/components/map-editor/mapEditorReadiness.js`：`describeMapReadiness({moduleCount,assembled,freePortCount,routedCount})` 区分空图、未形成闭环、有局部环但仍空闲/未覆盖全件、完整闭合；`decideRunEntry` 在可跑当前图时返回 `custom`（局部覆盖附黄色提示、完整闭合无警告），未闭环/空图回退 `builtin` 并给出原因。模板三按钮「编辑地图 / 3D 预览 / 运行演示」；预览显示状态徽标、局部/未闭环说明、空图引导与「适配视图」；运行只显示原载荷/监控/单件点击，断环/空图时显示回退内置双车的警告，不强行按无效图行车。
  - `DemoView.vue`：`buildPreviewScene` 以当前 `editMap` 建场景、`disposeCars`、`paused=true`；`setMode` 三态，预览→运行调用 `decideRunEntry`；`animate` 只在运行且未暂停时推进车辆/切轨/载荷/选中数据，预览只做镜头补间/渲染；`computeSceneFraming` 用当前模块 Box3 包围盒和 FOV/宽高比投影八角点求距离；`frameSceneView` 自动按远近调整 `controls.maxDistance`，`resize` 在预览/运行无补间时即时重取景。修复真实旧缺陷：`buildCarsCustom` 原先没把自建单车 `car` 加入 `cars`，只渲染首帧且不被逐帧更新/dispose 回收，现已在创建后 `cars.push(car)`；完整闭环运行 G08/G10 已证明车辆确实推进、暂停/继续有效。
  - 模式切换历史：`editorMounted` 首次编辑才挂载，之后 `v-show` 隐藏保留同一编辑 DOM/历史；`MapEditor2D` 单根 `.me-editor-root{display:contents}` 保证 v-show 生效；非活动时清临时拉线/调长/悬停并早退键盘/Resize，保留待放/选中/撤销栈。E11–E15 实测预览/运行往返后同一编辑器仍为删 m18 的 18 件/3 端口，Ctrl+Z/重做仍恢复 19 件。
  - 布局审核（captain）：1600×900 与 1366×768 下桌面页面固定视口高度，左栏独立纵向滚动、画布不随 JSON/属性/存档数量增高；`.me-canvas-status` 统一放到工具条下一行、宽 `calc(100% - 24px)`，≤1400px 收起 legend，≤1100px 才上下堆叠，760px 仍可访问模块库与画布。实测打开 JSON/滚动底端时手柄/画布位置不变；1600 与 1366 拖长时工具条、状态、底部提示、手柄和地图同屏无裁切/互不遮挡；Esc 取消不提交。另修真实命中问题：调长手柄层移到端口之后且透明命中 r=18→14px，避免紧邻自由端口的 hover 被手柄截获；拉线点击保护按 pointerId 保持到该次松开，Esc 后延迟松手不再误落新轨。
  - 审核补强：固定弯轨锁默认入口保持同端口 A/B 镜像差异，旋转切轨仅锁定左右手性、手性内自动选口优先可完整复原；`map-editor-variants.test.mjs` 补删 `m11`/`m17`/`m18` 后各缺口端补回、空闲口/几何/可见差异，且预览与落轨共用同一计算。
  - 自动化与构建：`cd web; node --test tests/map-editor-readiness.test.mjs tests/map-editor-variants.test.mjs tests/map-editor-authoring.test.mjs tests/map-editor-closure.test.mjs` → **52 tests / 52 pass / 0 fail**（readiness 7 + variants 8 + authoring 12 + closure 25）。`npm.cmd run build` 成功（Vite 6.4.6，84 modules），源目录产物 `src/RgvCollector/wwwroot/index.html`、`assets/index-CMcVXzLV.css`（161,543 B）、`assets/index-CykLVKCv.js`（1,258,867 B）；未发布。
  - 真实浏览器验收（隔离 Vite preview `127.0.0.1:4319` + 自有 Edge headless CDP `9343`，独立 profile，原生键鼠/CDP 截图；未用业务服务或用户 Edge）：最终 **87/87 项通过、28 张截图**，`docs/code-changes/assets/2026-12-21-map-editor-3d-preview/browser-verify.json` 与 `verify-browser.mjs`。覆盖：内置双车运行/默认图静态预览无动画且只覆盖 12/19 提醒/当前局部环运行；1600×900、1366×768 独立侧栏/固定画布/拖长提示、760px 堆叠悬停/预览、暗色；同端口 A/B Tab 预览=落轨且不写历史、拉线预览隔离/闭合/异常/Esc、调长/冲突/撤销重做；输入框/按钮/Shift+Tab/自动点选焦点保护与往返历史；断环/空图回退内置双车告警、待放 ghost 不进 3D/历史/导出；偏离原点 (+16m,+12m) 四弯闭环绿色完整闭合。独立像素差分（`analyze-preview-pixels.py`）空画布 vs 闭环：63150 变化像素（7.93%），包围框 left383/top121/right893/bottom536（画布1262×631），图元中心 (638,328.5) 相对画布中心偏移 (0.55%,2.06%)，四边余量 383/121/369/95px、不触边，证明自动适配而非停在旧中心。静态/运动帧用 `compare-frames.py` 忽略通道差≤2 的软件光栅化噪声：预览闭环静止 0 变化像素，自定义单车运行 700ms 变化 32961 像素、暂停 0、继续 18977。
  - 证据与边界：报告 `docs/code-changes/2026-12-21-地图编辑三模式与2D整体验收.md`；目录 `docs/code-changes/assets/2026-12-21-map-editor-3d-preview/` 含最终 `browser-verify.json`、`verify-browser.mjs`、两份像素分析脚本、01–28 截图、2 张无 UI 像素基线（pixel-empty-preview-canvas.png / pixel-closed-offcenter-preview-canvas.png）。验收后仅停止本轮自建 preview/Edge（pid 35012/22716 及本轮独立 profile 子进程），删除 `web/.build-tmp` 和过期 partial 文件；未杀任何用户 Edge。未验证真实后端/PLC/设备、现场尺寸/包络、长期运行稳定性或复杂自动寻路；3D 预览只读，回退/局部运行仍按当前可连通演示路线。
- 2026-12-21 同日 t4 **直轨中段 T 形接驳支线预研与独立原型（尚未集成）**：
  - 用户选择 B 方案：直轨可选中段 T 点并拖拽接到空闲端口或另一根直轨的 T 点；先只做独立准备，不改共享文件。新增 `docs/code-changes/2026-12-21-直轨中段T形接驳支线设计.md`、`web/src/components/track-models/tapBranchPrototype.js`、`web/tests/map-editor-tap-branch.test.mjs`。
  - 推荐数据模型：原直轨实例的 `id/name/params/x/y/z/rot/station` 不变，只追加可选 `taps:[{portId:'tap-N', z, side}]`；`z` 是局部 +Z 从中心起算，`side=±1` 表示从局部 ±X 侧接出。派生合成端口 `实例id:tap-N`，支线本身仍是一根普通 `straight` 实例，不新增模块 kind、不拆原直轨，默认 19 件图与既有模块表断言不变。
  - 几何口径：支线长 1–6000 mm，T 点距主轨两端/工位各 ≥100 mm、同轨 T 点间距 ≥200 mm、距其它实例端口三维 ≥30 mm、高度差 ≤0.8 mm；T 点相对主轨法线、端口端相对端口朝外方向均允许 ±30° 小偏斜（默认垂直）。
  - 路线口径：直行 `through` 永远优先，只有既有路线走不通时才回退走 T 形支线；当前为单闭环，不主动选择进支线，工位标记只标路线经过的近点。
  - 审核：复跑 `node --test tests/map-editor-tap-branch.test.mjs` 为 **12/12 通过**；既有 52 项回归此前已通过。原型覆盖预览/提交同一纯函数、拒绝不改图、单步撤销、序列化往返、路线回退；**尚未修改** `trackRegistry.js`、`MapEditor2D.vue`、`DemoView.vue`，尚未构建或发布。下一步待用户确认后，再派发注册表/编辑器/3D 运行集成任务；集成必须同步处理调长/自动缩短/拟合修复对带 T 直轨的补偿或拒绝，避免 T 端点漂移。

- 2026-12-21 用户新增**“单模线”独立地图需求**（CAD 图纸：两条平行长轨 + 左右两端各一条单条切轨）：
  - 机制已确认：左右端头均为**载车横移**。小车先进入端头短切轨，短切轨带着小车在 1 号位/2 号位之间平移，对准另一根长轨后反向驶出；两端各切换一次，形成往返闭环。端头是单侧对接的短轨平移机构，不是弯轨、旋转盘或 Y 形道岔。
  - 图纸尺寸与指标：轨道外形 **8180 mm × 510 mm**；两条长轨中心距 **250 mm**；端头模块上边缘至上轨 **106 mm**；上方长轨沿线标有工位/位置 `490、1310、2040、2890、3410、4010、4610、5210、6210、7510`，下方为另一条长轨；小车数量 **11 辆**；目标运行时间：工位之间切换 ≤4 s，回流时间 ≤54 s。
  - 范围决定：作为**一张独立地图/预设**加入，保留现有默认双车闭环；等当前其他智能体任务（T 形支线、翻转轨、简化提升轨及接入）完成后再用成果创建，不提前改动现有 `translationTrack`。现有 `translationTrack` 只是中间桥段式 4 端口模块，图里的端头需要单侧对接模式或新模块。
  - 用户确认：**11 辆小车全部同时在线参与调度**（m01598）。待确认：是否使用窄型单车头车模、工位与 1/2 号位的对应及时间指标按仿真还是现场口径验收。

- 2026-12-21 t12 **翻转 180° 上下层回流切轨独立原型**（仅自有模块/独立预览/测试/证据，未改公共注册表、MapEditor、DemoView、车模或业务构建；未操作设备）【历史记录，其“活动托轨 + 固定上下轨/上下层”实现已被 2026-12-22 `rgv-flip-single-rail` 单根固定工字轨纠正取代】：
  - 交付 `web/src/components/track-models/flipState.js`、`flipTrack.js`、独立预览 `web/flip-track.html` + `web/src/flipTrackPreview.js`、测试 `web/tests/flip-track-state.mjs` / `flip-track-browser.mjs`；报告 `docs/code-changes/2026-12-21-翻转回流切轨原型.md`，证据目录 `docs/code-changes/assets/2026-12-21-flip-track-prototype/`（11 张 1600×1000 PNG + `browser-report.json`）。
  - 动作：原双头车 + 原货 + 680 mm 活动托轨为同一 rig，绕水平 X 轴 Rx(direction·180°) 翻转 2.8 s smoothstep；正/反向只是旋转路径，X 不镜像，下层行驶恒沿世界 −Z。上/下轨中心 ±139.5 mm、层间距 279 mm，活动托轨 680 mm、上下静止型材各 520 mm、轴向间隙 14.4 mm；下层回流型材倒置与倒置车轮同面。默认 `upperReady` 等待，显式 `START_FLIP`/`RELEASE`/`DRIVE`/`RETURN`/`ATTACH`/`RETURN_CRADLE`/`RESET` 推进；翻转中/下层锁定隔离，非法动作中文警告且保持姿态；下层远端车可留在原地，空托轨可逆序回上，重新 `ATTACH` 可带同一车货逆序回上；`loaded=false` 仅隐藏货，车仍真实翻转。
  - 验证：`cd web; node --test tests/flip-track-state.mjs` 为 **8/8 通过**；`node tests/flip-track-browser.mjs` 为 **74/74 通过**、11 张截图、console error 0/未捕获异常 0；既有 `node --test tests/*.test.mjs` 为 **109/109 通过**（含新 flip 定向外的完整套件）。主导已复跑 state 8/8 与既有 109/109 并抽查上轨、下位、下层载车截图。
  - 边界：仅运动学演示，假设车货机械锁固、倒挂不坠落；未做载荷/夹紧/驱动/碰撞/安全回路验证，层距/轨长/送出距离为演示尺寸；未接入公共注册表、地图节点、路线/调度或共享 DemoView，当前仍为独立原型。后续若接入共享地图，需要先定正式上下层端口与路线语义。

- 2026-12-21 t13 **提升切轨改为直接上升/下降**（在 t11 简版基础上重写状态机，保留一根承载型材 + 工字活动切轨 + 可选在轨车；未改公共注册表/页面/业务构建）：
  - 当前有效契约为 `liftState.js` 四相位 `upper-idle`/`ascending`/`descending`/`lower-idle`，仅 `UP`/`DOWN`/`ADVANCE`/`RESET`；无 locked/cycle/装卸确认，不检查空重/停稳/车辆位置来阻止升降，不自动加车/减车。空轨与已有车快照均可直接升降，`occupant` 原样随行，只有 `RESET` 回初始空轨；静止上位可直接 DOWN、静止下位可直接 UP，运动中同向重复/提前反向拒绝且不改 revision；仅 `upper-idle` 两端与主线开放，升降中及 `lower-idle` 全部禁行。
  - `LIFT_MODULE` 仍仅从 `liftTrack.js` 导出（id/kind=`lift`，参数 length/travel，in/out/through；actions 改 UP/DOWN/RESET）；共享注册表不自动执行运行时门控，t9 必须读取 `state.entryOpen/exitOpen/throughAllowed/accessBlocked`，不能只看视觉 `stage` 或废弃 `locked:false`。模型仍无支架/托盘/驱动/灯，车与活动总成同组仅沿 Y 平移。
  - 验证：`cd web; node --test tests/lift-track.test.mjs` 为 **18/18 通过**；真实浏览器离线页 174/174、9 张新图、无 error/未捕获异常；旧 t11 报告/证据归档至证据目录 `历史-t11-旧上下线作业版/` 并标历史作废，当前报告 `docs/code-changes/提升切轨模型设计与验证.md` 已重写为 t13。主导已复跑 18/18 并抽查空轨上位、载车中位下降截图。
  - t9 仍待 t7 完成后执行，接入时必须按上述运行时门控处理。

- 2026-12-21 t7 **T 形接驳支线合流验收（仅隔离前端/测试/证据，不改 t11/t13/独立单车头，不发布、不改后端、不触真实设备）**：
  - 当前共享源码已包含 t5 正式模型与 t6 显式「T 形支线」工具：直轨可选 `taps`，派生 `id:tap-N` 合成口；空闲 T 口只供 T 工具复用/重连，不参与普通端口放置、拉线或自动闭合。2D 工具以淡蓝合法区段/菱形刻度显示候选，支持端口↔端口、端口↔T、T↔T、复用已有空 T、删除后重连、清理空 T、Esc 取消及迟到松开保护；工位压 T 与带 T 直轨的参数/调长冲突会被拒绝且不改图。新辅助 `web/src/components/map-editor/mapEditorTapInteraction.js` 及其 6 项单测、t5 的 `map-editor-tap-branch.test.mjs` 12 项和 `map-editor-tap-integration.test.mjs` 12 项均已纳入共享测试。
  - 本轮 t7 未修改产品逻辑，仅完成最终隔离验收、构建、证据与记忆。`cd web` 重跑 7 个地图测试文件（closure、variants、authoring、readiness、tap-branch、tap-interaction、tap-integration）为 **82/82 通过**；Vite 6.4.6 构建 **85 modules**，源目录静态产物 `src/RgvCollector/wwwroot/assets/index-ClX73iBq.css`（164.56 kB）与 `index-Cylfd0gc.js`（1,298.59 kB），未发布。
  - 独立真实浏览器验收脚本 `docs/code-changes/assets/2026-12-21-map-editor-t7-integration/verify-browser.mjs`（配套 `cdp.mjs`、`compare_frames.py`）在隔离预览与自有 headless Edge 中真实鼠标/键盘验证 **50/50 通过、31 张 PNG**，结果见同目录 `browser-verify.json`；无未捕获前端异常，303 条预期噪声均为未启动后端产生的 API 500/WS 握手失败，无意外 console error。验收包含 T 工具高亮、真实拖拽预览、一次提交、撤销重做、Esc 后迟到 mouseup、超角/落空拒绝、普通拉线补段与自动缩短、固定弯轨 Tab A/B、保存确认/恢复撤销重做/导出重导、工位压 T 拒绝、760×900 窄屏与暗色界面。
  - 关键实测：默认图 `m3:-400 → m5:0` 实时绿色预览与落轨中心线一致为 `3005,0 3005,972.2`（长 972.2 mm、T 偏斜 0°），松手仅一次提交新增 `m20 straight`，`m3.tap-1(z=-400,side=-1)` 与 `m5.tap-1(z=0,side=1)`；预览期间仍 19 件、无 taps、历史与导出不变。删 `m18` 夹具可先 T↔T 建 `m20` 长 972.2 mm，再连续从普通端口 `m6:out` 拖到 `m8` 新 T 点建 `m21` 长 1457.023 mm；撤销只移除第二条支线及其新 T 口。普通直轨拉线仍自动补 `m6:out↔m7:in` 705 mm，略超长 `m20` 由 674 自动缩短为 669 mm 且不新增模块；旧固定弯轨 Tab 仍由 A 左弯切到 B 右弯并落为 `curve-right`。
  - 3D/运行：纯模型与界面均保持**原直行主环优先**。默认 19 件加 T 支线后路线仍为原 12 段 14352.566 mm（不含 m20），界面/运行明确告警只跑 12/20 局部环、其余支路不参与行车，两帧像素差 4,332；断线夹具（默认删 m4/m18 后经 m5/m6 T 回退，共 18 件）路线 10 段 12810.183 mm、覆盖 10/18，3D 静态预览可见支线且不启动车辆；运行使用 custom 单车的 T 回退路线，告警 5 个空闲口/10/18/其余轨道不参与，两帧运动差 3,533 像素、暂停后 0 像素、继续后 3,510 像素。原 `buildCarsCustom` 缺 `cars.push(car)` 的旧缺陷已在 t3 修复，本轮回退动画沿用该逐帧驱动。
  - 边界：T 回退路线由注册表现有 0-1 BFS 计算，仅证明拓扑连通、单车演示路径及可暂停的 3D 动画；未验证真实 T 转辙、机械净空/承载、工位定位、避碰、调度或设备安全联锁，也不替代 t11 简化提升切轨、t13 升降契约与独立窄型单车头的各自验收。复杂多弯/多支路自动调度仍不在范围。
  - 详细报告：`docs/code-changes/2026-12-21-地图编辑T支线集成验收.md`；证据目录 `docs/code-changes/assets/2026-12-21-map-editor-t7-integration/`（脚本、JSON、31 张截图、4 组帧差）。t6 的 50/50 与 18 张专项截图仍独立保存在 `docs/code-changes/assets/2026-12-21-map-editor-tap-tool/`，不与 t7 计数混用。

- 2026-12-22 t9 **简版提升切轨接入共享地图、3D 预览/运行与独立升降演示**（按 t13/m01482 最新动作契约；未发布、未操作业务服务/监控/后端/真实设备）：
  - 造型与动作：共享模型仍是 t11/t13 的**一根承载型材紧贴托住一段工字形活动切轨**，连同已在轨的模拟车只沿 Y 平移；无支架、底座、宽托盘、立柱横梁、丝杠、电机、导靴或框架灯。只有 `UP`/`DOWN` 两个运动方向与可选 `RESET`，不检查空重/停稳，不人工装卸确认，不自动加车/减车；静止端位可反向，运动中拒绝同向重复/提前反转，不改 revision；仅 `upper-idle` 静止上位两端及主线直通，运动中与 `lower-idle` 全禁行。状态仍由 `liftState.js` 提供，t9 未改其契约。
  - 注册表：`trackRegistry.js` 在原有七个模块顺序后追加 `lift`（`MODULE_LIBRARY` 由五项变六项；T 工具仍是最后独立按钮），`liftModule()` 以 `createLiftTrack(RAIL_PROFILE,{...params,withVehicle:false})` 供地图/静态/普通运行使用；默认 19 件示例不变。`params` 仍为活动轨长 `length` 640–4000 mm（默认 1200、步长 20）与升降行程 `travel` 100–2000 mm（默认 700、步长 10），均为可调演示假设。`parseMap` 对 lift 调用 `normalizeLiftConfig`，非法参数明确拒绝；旧模块输出/解析保持兼容。普通拼装路线仍把 lift 的 `through` 当作默认上位静态直通，不会自动调用 UP/DOWN；`buildRouteFromMap` 本身不执行运行时门控，后续若让普通行车与升降同时进行，接入层必须读取 `entryOpen/exitOpen/throughAllowed/accessBlocked`。
  - 2D 编辑（`MapEditor2D.vue`）：模块库有独立“双横梁+上下箭头”沿轨图标和“升降”徽标；普通 lift 工具悬停空闲端口显示半透明直通预览与说明，点击端口按方向吸附放置（无 A/B Tab 变体）。选中已放件有专属信息卡、活动轨长/升降行程 mm 输入、无意义工位按钮隐藏；可撤销/重做、调参联动邻接刚体、保存到本地 JSON 并重开。卡片按钮 emit `open-lift-demo`，由 `DemoView.vue` 进入独立演示。
  - 专属演示（新增 `web/src/components/map-editor/LiftTrackDemo.vue`）：从 3D 演示页头部入口（取第一件 lift，否则默认参数）或 2D 选中提升切轨的卡片进入，无需闭环；参数取该实例的 length/travel。全屏专属视图，固定棚拍相机不随升降移动，右舞台仅承载型材、活动工字轨、可选真实 RGV 车三层，深色控制面板有状态/隔离提示、下降位移/轨面高度/进度、独立“上升”“下降”“复位到上位空轨”按钮、拒绝提示和动作日志。三个“演示起点”（空轨上位/载车上位/载车下位）仅重载初始快照，不是装卸或升降动作；运动期间禁用起点切换与两向按钮，复位仍可用并回空轨。主 DemoView 在专属视图打开时冻结自身 animate/resize，避免原运行车辆与独立仿真重叠；Esc/返回关闭后恢复主视图并释放自有几何、材质、渲染器与监听。`window.__liftDemo` 仅作本次隔离验证探针，生产不依赖。
  - 验证：`cd web; node --test tests/*.test.mjs` **10 个文件 114/114 通过**（含新 `lift-map-integration.test.mjs` 5 项与既有 lift 18 项、地图/T 支线回归）；Vite 6.4.6 源目录构建 **89 modules**，产出 `src/RgvCollector/wwwroot/index.html`（1,133 B）、`assets/index-Cgg4ZAok.css`（182,024 B）、`assets/index-Dghoi-vv.js`（1,334,232 B）。独立预览只监听本机，自有 headless Edge 159 + SwiftShader 真实鼠标/键盘/CDP 验收 **56/56、22 张 PNG**：空轨与载车分别从上位下降到下位、反向上升回上位，运动中拒绝反向/重复且横幅可读，复位回空轨，车在轨时始终与型材/切轨同步，固定机位全程不变；地图库顺序、端口悬停预览、放置/选中、撤销重做、行程改 450 mm 保存并传入独立演示、3D 静态预览两帧完全一致、运行使用含 lift 的当前局部闭环（14353 mm、单车、默认上位直通，原有 12/19 部分覆盖告警正常）、760×900 与 390×844 窄屏无横向溢出且按钮可点、退出清理恢复主运行。浏览器未捕获异常 0、意外 console/log error 0；4 条警告仅 SwiftShader ReadPixels 性能提示，77 条预期离线噪声来自未启动业务后端的 API 500/WS（另记，不混为产品错误）。生产构建的 Vue 内部运行时表不可探，普通运行中 lift 的运行时对象/门控由 Node 集成测试覆盖，不声称浏览器探到了其内部状态。
  - 范围与边界：仅前端运动学/界面演示，尺寸、时长、行程为演示假设，不是现场选型或控制参数；没有真实升降驱动、载荷/安全联锁、定位、调度或后端指令。普通路线/静态预览不自动播放升降，专属仿真不与主运行车辆叠加。报告 `docs/code-changes/2026-12-22-提升切轨地图与三维集成验收.md`；证据 `docs/code-changes/assets/2026-12-22-lift-integration/`（`browser-verify.json`、`browser-console.txt`、`browser-run.log`、`node-test-output.txt`、`impeccable-detect.json`、验证脚本与 22 张最终截图）。旧 t8 支架版和旧 t11 装卸作业版验收只作历史，见 `docs/code-changes/提升切轨模型设计与验证.md` 及原证据目录的历史归档说明。

- 2026-12-22 t14 **独立「单模线」地图、端头单条切轨与 11 车前端仿真（仅前端/测试/构建/证据，不发布、不改后端/真实设备）**：
  - 需求落地：按 2026-12-21 单模线记录，新建 `singleModeLineLayout.js`、`endTransferTrack.js`、`singleModeLineSimulation.js`、`SingleModeLineView.vue` 与 `single-mode-line.test.mjs`。注册表追加第 8 个标识 `end-transfer`（旧 7 个顺序/标识保留；模块库 7 项），反向路径同时反转 jump 的 bridge 方向；新增 `createSingleModeLineMap()`：两条 7240 mm 长轨中心线 Z=106/356 mm、X=470–7710 mm，左/右端头切轨中心 (235,231)/(7945,231) mm、pitch 250 mm、length 470 mm，闭环 16360 mm、4 段、两处 jump（右 m4、左 m3，bridge 均 0→1）。2D 编辑器有端头图标/提示/橙色机壳；DemoView 自定义单车运行识别 endTransfer 并按跳段驱动/回位；`App.vue` 新增导航 `#/singleline`「单模线」。默认 19 件双车图与原「3D 演示」保持可用。
  - 仿真口径：11 辆通用双轴演示车全部在线、按稳态时间相位均匀分布避免横移窗口；端头桥独占，载车横移 1.0 s（420 mm/s 示意速度）、空载回位 0.25 s，90 s 预热后从时间 0 统计完整圈；点工位向下一辆最近在线车派车，不打断横移。页面显示整圈/最大工位车头时距/最近派车响应，并明示口径待确认、最远直达约 16.7 s、当前未采用窄型单车头。
  - 验证：`cd web; node --test tests/*.test.mjs`（11 文件）**120/120 通过**（含新单模线 6 项；旧模块库数量断言同步 7/9）；Vite 6.4.6 **94 modules**，源目录产物 `src/RgvCollector/wwwroot/index.html`、`assets/index-BuL83PGn.css`（192,683 B）、`assets/index-D-TKQ3RF.js`（1,369,133 B），未发布。隔离 preview 127.0.0.1:4321 + 自有 headless Edge CDP 9345 真实键鼠/截图 **21/21、11 张 PNG**（`docs/code-changes/assets/2026-12-22-single-mode-line/`：`verify-browser.mjs`、`cdp.mjs`、`compare_frames.py`、`browser-verify.json`、01–11 截图）；未捕获异常 0、意外 console error 0，170 条预期噪声为无后端 API 500/WS 握手。
  - 实测：整圈 **40.93 s ≤54 s**、最大工位车头时距 **3.72 s ≤4 s**；工位 10 派 car-02 响应 **3.07 s**、工位 01 派 car-08 响应 **1.46 s**（均为下一辆在线车口径）；两切轨在采样中均达 progress 0↔1、1 号位待命/载车横移中/2 号位已占/空载回 1 号位，捕捉到中间态载车横移；运行两帧像素差 21,233，暂停 0 像素，继续恢复；俯视/全景截图差 46,455 像素；760×900 scrollWidth 751 无横溢并可滚动到工位/车辆列表；切回原 3D 演示与重进单模线均正常。
  - 边界/待确认：窄型单车头是否采用、工位与 1/2 号位业务映射、时间指标按仿真还是现场口径均未定；4 s 仅在相邻工位直达（最大 3.10 s）与派车后下一辆在线车到达口径下成立，任意工位最远直达约 16.7 s，不能混称“任意工位切换 ≤4 s”。端头切轨、导向框、端梁、活动桥、灯/阴影均为前端运动学示意，无真实驱动/锁止/承载/安全联锁验证。报告 `docs/code-changes/2026-12-22-单模线地图与端头切轨仿真.md`。

- 2026-12-22 t15 **翻转回流切轨接入真实应用独立导航演示**（仅前端自有模块/页面/测试/证据；未改共享注册表、MapEditor、DemoView、车模、提升轨、业务构建或后端，未发布/触设备）【历史记录，其“活动托轨 + 固定上下轨/上下层”实现已被 2026-12-22 `rgv-flip-single-rail` 单根固定工字轨纠正取代】：
  - 入口与范围：`App.vue` 只新增「翻转轨」导航/映射，真实应用 `#/flip` 渲染新 `web/src/views/FlipTrackView.vue`；复用 `flipTrack.js` / `flipState.js` / 原双头车与原货，新增 `flipView.js` 做文案、引导与人工/自动交接进度。独立页不进入默认双车、地图编辑、单模线或正式路线。
  - 动作与操作：正向 `+180°`/反向 `−180°`，载车/空载四组配置仅在上轨就绪时切换并重建；空载只隐藏原货，车仍翻转。上轨默认等待，主按钮引导「到位翻转→放车解锁→下层 −Z 送出→下层回座→收车锁定→托轨逆序带回上轨」；可自动真实 RAF 跑一轮后停、单步、暂停/继续、任意运动阶段复位。非法阶段仍可点击以显示中文拒绝警告，底层守卫不变。正向载车与反向空车两路浏览器全流程已实测；四组策略与提示守卫由 Node 覆盖。
  - 刚体/几何：680 mm 活动托轨 + 原车 + 原货（载车时）同一 rig；`Rx(direction·θ)`，2.8 s smoothstep，不镜像 X、不偏航；上下层中心 ±0.775 场景单位 = ±139.5 mm、层距 279 mm；上下固定型材各 520 mm，下型材倒置；下层行驶恒沿世界 −Z，3.27 场景单位 = 588.6 mm、1.6 s 线性。翻转中上下口隔离；下层锁定禁止送出；下层回座仅从远端停稳态开始，收车锁定须回座停稳 Z=0，下位也可直接带车逆序回转。假设车货机械锁固、倒挂不坠不滑，停稳后人工交接，非真实调度/承载/安全回路验证。
  - 本轮真实修复：`flipState.js` 持久记录实际挂接；`flipTrack.js` 加 `relockedAtLower`，使 `ATTACH` 后同一车保持在倒置托轨刚体上，不再被下一 RAF 误拆；直接带车逆序回转仍自动重挂。视图每次重建更新实例 ID，`track.dispose()` 后以新轨道替换。
  - 验证：`cd web; node --test tests/flip-track-state.mjs tests/flip-track-view.test.mjs` **16/16**；完整 `tests/*.test.mjs` **12 文件 128/128**。隔离 `vite build --outDir .build-tmp/t15-dist --emptyOutDir` 成功，Vite 6.4.6 **99 modules**，未写业务 `wwwroot`。真实 headless Edge 159 + 真 Vite 加载应用 `#/flip`、本机离线空响应桩（不连业务后端）：**64/64 检查、16 张截图、未捕获异常 0、意外 console error/warning 0**，仅 Vite debug 与 SwiftShader ReadPixels 提示。
  - 实测要点：默认 1.3 s 不自动运行；真实点击开始/暂停冻结角度、进度、模拟时间与四元数；暂停态确定性采正向载车 +90°（`q=[√½,0,0,√½]`，车至 `(0,0,+0.775)`，四轮/货物随同一刚体）及继续到下位 +180°。锁态提前 DRIVE 被拒且命令数/姿态不变，放车后下层实际负 Z 行驶，真实暂停冻结，远端 Z=−3.27 时四轮全在下层固定回流范围且离开旋转扫掠区；回座后 ATTACH 真实 `mountedToRig=true`，带车逆序 +90° 与回上轨原位通过。运行中复位归零。反向空载自动真实整轮访问 flipping/lowerReady/lowerFree/lowerExiting/lowerOut/lowerReturning/lowerFree/lowerReady/returning/upperReady，墙钟约 13.217 s（SwiftShader，不是现场节拍）；−90° 四元数 x=−√½、w=+√½，空车真实翻转、货隐藏。760×900 无横溢且可真实点击；切到设备监控后旧探针 disposed=true、canvas 移除，返回新实例全新默认态。
  - 证据/报告：`docs/code-changes/2026-12-22-翻转轨应用独立演示接入.md`；`docs/code-changes/assets/2026-12-22-flip-track-app-integration/` 含 `browser-report.json`、16 张 PNG、`node-flip-tests.txt`、`node-full-regression.txt`、`vite-isolated-build.txt`；测试 `web/tests/flip-track-view.test.mjs`、`web/tests/flip-track-app-browser.mjs`。
  - 未决/下一步：仍未接入 `trackRegistry.js`、2D 上下层端口/序列化/吸附预览、共享 DemoView 或正式调度；下层回座/带回上轨是本轮人工逆序验证，不是多车连续回流或远距离寻路。若继续共享接入，先确认上下层节点/方向、入料检测与车辆身份、机械/货物锁固和驱动使能信号、失电保持、急停/光幕、多车互锁、复位恢复及现场尺寸/载荷/净空。当前可保留独立展示，不得将演示状态机称作现场安全或调度验收。

- 2026-12-22 t2 **翻转轨运动纠正为绕轨道长度方向中心轴（纵向 Z 轴）滚转 180°**（依据用户确认；仅改翻转轨自有模块/独立页面/自有测试/报告/证据/本记忆；未改默认双车、单模线、提升轨、共享注册表/地图调度、车模、后端或真实设备，未发布）【历史记录，其“活动托轨 + 固定上下轨/上下层”实现已被 2026-12-22 `rgv-flip-single-rail` 单根固定工字轨纠正取代】：
  - 依据/纠正：用户指出旧实现方向不对——不是绕横向 X 轴把整段轨道和小车摆到下方，而是小车进入翻转轨后轨道自身绕其长度方向中心线（纵向 Z 轴）滚转 180°，车货随活动轨一起滚转，从上方运行面转到下方回流面。**上文 t12/t15 中 `Rx(direction·θ)`、`flip-rotor-about-X`、`q=[√½,0,0,√½]` 等为旧实现历史记录，已被本条取代作废**；t15 的导航/交互/测试控制面结论仍有效。
  - 源码：`web/src/components/track-models/flipState.js` 新增 `FLIP_ROLL_AXIS=(0,0,1)`（第 93–94 行），`cradleQuaternion` 改为 `setFromAxisAngle(new THREE.Vector3(0,0,1), angleDeg·π/180)`（第 100–102 行）；状态机 8 状态/7 动作、`direction·180°`、smoothstep、正反向 ±180°、翻转中上下口隔离与锁态拒绝守卫、`lowerExitDirection=[0,-1]` 均未改。`flipTrack.js` rig 名改 `flip-roll-about-Z`（第 66 行），`sync()` 仍只同步整组四元数（第 101 行）；`getMetrics()`（第 140–171 行）移除 `rigRotationX`，改返回 `rigRotationZ`、`rigRollAxis`，并新增 `vehicleForwardWorld`/`vehicleUpWorld`（车体局部 +Z/+Y 的世界向量）。`flipView.js`、`FlipTrackView.vue`（副标/说明/读数“托轨滚转角 · 绕纵向 Z 轴”+`Rz(±θ)`/图例/note/脚注）与独立原型页 `web/flip-track.html` 的 Rx/水平横轴旧文案同步改为纵向 Z 轴；自动/单步/暂停/复位/方向/空载交互与 `window.__flipTrackApp` 探针未改。
  - 运动学实测结论：`Rz(θ)` 下 +90° 车体位于纵向轴 −X 侧方 `(−0.775,0,0)`（y 回到轴线高度、Z 不变），−90° 位于 +X 侧方 `(+0.775,0,0)`；±180° 车体位于轴线正下方 `(0,−0.775,0)` 倒挂（rig 四元数 `[0,0,±1,0]`），但**车头局部 +Z 始终指向世界 +Z，车头车尾方向不反转**，180° 车顶 +Y→−Y、车宽 +X→−X 为正常旋转非镜像。活动托轨、原双头车、货物（载车时）仍为同一 rig 刚体；上层固定轨、下层倒置固定型材（静止 `Rx(π)` 仅倒装型材截面）不参与滚转，分别衔接翻转前后承载面（层半距 0.775 场景单位、层距 279 mm，下层轮心净空 0.034、固定型材 520 mm、活动托轨 680 mm 均未变）。下层 `RELEASE`→`DRIVE` 后仍沿世界 −Z 直线送出 3.27 场景单位 = 588.6 mm，保持倒挂 `Rz(π)`、车头仍 +Z（倒挂反向行驶），车轮 `spinWheels(dz/0.193)` 负向滚动与局部 +Z 滚动一致；逆序回转/带车回上轨/空托轨复位逻辑不变。
  - 测试：`web/tests/flip-track-state.mjs`（8）Rx 断言改 Rz；新增 `web/tests/flip-track-roll.test.mjs`（6，真实 THREE `createFlipTrack`，最小 canvas 桩；覆盖上轨结构、正向载货 90°/180° 车货随轨与四轮/Box3 同半径绕纵向轴、下层 −Z 送出与负向轮转、反向空载 −90°/±180°/送出、逆序回转与复位）；`web/tests/flip-track-app-browser.mjs` 与 `web/tests/flip-track-browser.mjs` 全部改 Rz/纵向轴断言并新增车头/车顶方向检查。`cd web; node --test tests/flip-track-state.mjs tests/flip-track-roll.test.mjs tests/flip-track-view.test.mjs` **22/22**；完整 `node --test tests/*.test.mjs` **134/134 通过、0 fail**（原 128 + 新增 roll 6）。隔离 Vite 6.4.6 构建 exit 0、**99 modules**、2.92 s（输出 `web/.build-tmp/flip-roll-verify`，未写 `src/RgvCollector/wwwroot`）；首次因共享 `D:\Temp` esbuild 清理 `Access is denied`，改用工作区内 TEMP/TMP 后成功，属环境问题。已清理该构建目录、esbuild 临时目录及调试临时文件 `web/tests/_tmp-debug-roll.mjs`；未触碰 `web/.build-tmp/view-home`。
  - 真实 Edge 159 headless + SwiftShader 验收：应用 `#/flip` **66/66 检查、16 张 PNG、未捕获异常 0、意外 console error/warning 0**（仅 2 条 Vite debug + 4 条 SwiftShader ReadPixels 提示），含上轨、暂停冻结、+90°、+180°、锁态 DRIVE 被拒、下层送出暂停 `−307.9 mm`、远端 `−588.6 mm`、回座、收车锁定、带车逆序 90°、回上轨、反向空载、自动整轮（真实 RAF，墙钟 12.653 s，软件渲染节奏非现场节拍）、760×900 窄屏无横溢、切页返回旧实例 disposed/新实例默认态。独立原型页 **75/75、11 张 PNG、异常 0**。应用证据 `docs/code-changes/assets/2026-12-22-flip-track-longitudinal-roll/`（`browser-report.json`、`01-upper-loaded-1366x768.png` … `16-returned-fresh-760x900.png` 及 node/build/edge 日志）；原型新证据 `docs/code-changes/assets/2026-12-22-flip-track-prototype-roll/`（旧 2026-12-21/旧 app-integration 证据仅历史）。已人工查看应用截图 01 上轨、03 的 +90° 侧方、04 的 +180° 倒挂下方、06 下层倒挂沿 −Z 送出、13 反向空载 −90°、15 窄屏，均符合纵向滚转。
  - 报告：`docs/code-changes/2026-12-22-翻转轨纵向滚转纠正.md`。
  - 未决/下一步：现场**滚转方向与扫掠净空待确认**（现正向 Rz(+π) 经 −X 侧、反向经 +X 侧，两侧是否可用、拖链/管线/护栏/邻设备是否在扫掠包络内均未确认，模型无碰撞检测）；车货机械锁固/倒挂不坠不滑/不变形仍为假设，无夹紧、驱动/制动、失电保持、限位/检测、急停/光幕/安全回路建模，不得作安全或承载验收；固定上下层轨与下层倒置型材仅几何对齐校验，真实轨缝/导向/过渡冲击需现场确认。仍未接入共享注册表/2D 上下层端口/调度，仍是独立演示。本次保持翻转轨演示自有“原双头车”，未替换窄型单车头（单模线 11 辆换窄型车头属其他任务，证据不可混用）；若翻转轨将来换车模，须重新验证车轮/车货包围盒与纵向滚转净空。下一步先请现场确认滚转方向/净空/锁固假设，再讨论共享接入与多车连续回流/真实驱动联锁验证；此前保留 `#/flip` 独立展示，不发布、不向真实设备下发指令。

- 2026-12-22 t1（rgv-singlehead-line）**单模线 11 辆演示车切换为已交付窄型单车头**（用户确认“使用单车头”；仅改单模线前端视图/布局/测试/证据/记忆，未改车模工厂、默认双车、提升轨、翻转轨、共享注册表/地图、后端/设备，未发布）：
  - 视图：`web/src/views/SingleModeLineView.vue` 改 import `createRgvSingleHeadVehicle`，11 辆循环调用 `createRgvSingleHeadVehicle(RAIL_PROFILE,{cargo:true,anisotropy,screenText:'01'…'11'})`；`setLampColor`（运行用各车 tone，切轨中 `#f59e0b`）、`spinWheels((420·dt·MM)/axleY)`、`dispose()`、`scene.remove(veh.group)`、castShadow 全部兼容沿用；内置货仍保持默认隐藏（`cargo:true` 只构建，不调用 `setCargoVisible`；旧页面同样未显示货，且内置货会遮住车头）。**朝向纠正**：旧代码把 `sample.heading`（行驶方向）直接赋 `rotation.y`；单车头只有一端主车头，端头切轨是平移不是旋转盘，若跟随 heading 会在换轨时瞬间掉头 180°。现固定 `SINGLE_HEAD_YAW = Math.PI/2`（局部 +Z 车头 → 世界 +X，整圈不旋转车身），上行顺行、下行倒行；轮转符号按 `Math.cos(sample.heading - SINGLE_HEAD_YAW) < 0 ? -spin : spin`（倒行反转），`sample.heading` 仅用于此判定。根节点加 `data-vehicle-model="rgv-single-head"`、`:data-vehicle-length-mm`，顶部 chip 与 `.single-caveat` 改为窄型单车头/车体长 230.4 mm（不含货）/单轴/端头只平移不旋转/下行倒行/60 mm 净空口径；仍保留“口径待确认”“最远工位直达约 16.7 s”与“不向真实设备下发指令”。新增只读诊断探针 `window.__singleModeLineApp`（`vehicles()/simulation()/transfers()/metrics()/camera()`，沿用 `FlipTrackView` 的 `window.__flipTrackApp` 先例），卸载时置 `disposed=true` 并 delete；不影响生产逻辑。
  - 间距对齐：`web/src/components/track-models/singleModeLineLayout.js` 的 `vehicleLengthMm` 由 460.8 改为 **230.4**（= `RGV_SINGLE_HEAD_DIMENSIONS` 实测不含货外形长；内置货足印 176.4×223.2 mm 不超顶板）；`minGapMm` 仍 **60**（净空假设，非现场实测）。仿真公式未改：`minCenterGap = carLength + minGap = 290.4 mm`（原 520.8），`guardDistance = transferLengthMm/2 + carLength/2 + 0.5 = 235 + 115.2 + 0.5 = 350.7 mm`（原 465.9）。纯仿真探针 130 s@60 fps：新旧车长得到相同稳态结果（最小中心距 1138 mm、最小车头净空 907.6 mm、整圈 40.933 s、最大时距 3.733 s、违规 0）——间距约束在稳态只是安全兜底，未触发；变步长 dt 130 s 最小中心距 1133.38 mm、无违规。速度 420 mm/s、载车横移 1.0 s、空载回位 0.25 s、预热 90 s、11 车/10 工位、端头桥独占均未改。
  - 测试：`web/tests/single-mode-line.test.mjs` 更新间距断言为 `carLength=230.4 / minGap=60 / minCenterGap=290.4 / guardDistance=350.7` 并断言净空 ≥60 mm；新增第 7 项“窄型单车头接入”：车模 `computeRgvSingleHeadLayout(RAIL_PROFILE,RGV_SINGLE_HEAD_DIMENSIONS).envelope.lengthMm === layout.vehicleLengthMm`、宽 180 < 轨距 250、货件长不超车长；读视图源码钉住使用 `createRgvSingleHeadVehicle`、不再出现 `createRgvVehicle`/`rgvVehicle.js`、11 车循环/screenText/setLampColor 两处/spinWheels/dispose/探针挂载与删除、固定 `SINGLE_HEAD_YAW` 与倒行轮转符号、不调用 `setCargoVisible`、保留 1.0/0.25/11/420。`cd web; node --test tests/*.test.mjs`（Node v24.20.0）**11 文件 135/135 通过、0 fail**（t14 120 + 新增/扩充）。未改 `rgvSingleHeadVehicle.js`/`rgvVehicle.js`。
  - 隔离构建：`vite build --outDir web/.build-tmp/single-head-t1-dist --emptyOutDir`（把 TEMP/TMP 指向工作区内 `.build-tmp/single-head-t1-tmp`，避开共享 `D:\Temp` esbuild `Access is denied`；源目录 `src/RgvCollector/wwwroot` 未触碰）成功：Vite 6.4.6 **100 modules**（原 94，+6 来自单车头车模），产物 index.html 1,133 B、assets/index-M11Hb_Dg.css 203,116 B、assets/index-D-ik27XE.js ≈1,423.31 kB。构建目录/临时目录/自有 Edge profile/日志已清理，未发布。
  - 真实浏览器：隔离 preview 127.0.0.1:4331（`vite preview --outDir .build-tmp/single-head-t1-dist --strictPort`）+ 自有 headless Edge 159（CDP 9351、独立 user-data-dir，不动用户 Edge）跑新脚本 `docs/code-changes/assets/2026-12-22-single-mode-line-single-head/verify-browser.mjs`（配套 `cdp.mjs`/`compare_frames.py`/`browser-verify.json`，15 张 PNG）：**26/26 通过、exit 0、未捕获前端异常 0、意外 console error 0**（106 条均为隔离预览无后端的 API 500/WS 预期噪声）。V03 探针核对 11 辆全部 `group.name='rgv-single-head-vehicle'`、`axleCount=1`、`axleZ=0`、`wheelBase=null`、2 个轮组、外形 230.4×180 mm、2 条灯带、`cargoBuilt=true/cargoVisible=false`、`inScene=true`、yaw=π/2，11 种灯色各异；V04 探针仿真参数 carLength 230.4 / minGap 60 / minCenterGap 290.4 / guardDistance 350.7 / carCount 11 / speed 420 / shiftSeconds 1 / resetSeconds 0.25。
  - 实测数字（浏览器仿真时间口径）：V05 11/11 在线且 car-01..11 全 running；V06 最近整圈 **40.94 s**（探针 40.9442 s，理论 40.9524 s）≤54 s，最大工位车头时距 **3.72 s**（3.72294 s）≤4 s；V09 运行画布两帧差 11,092 px；V10 真实滚轮 16 次 + 拖动到车头侧近景（镜头 distance 6.0，像素差 323,891），`02-single-head-closeup.png`/`02b-…-canvas.png` 显示短白车身、深色顶板 4 紧固点、灯带与三颗状态灯；V11 点全景恢复（distance 53.41）；V12 两端 DOM progress 均达 0↔1、命中中间态并截 `03-transfer-in-motion.png`（右端“载车横移中” progress≈0.126、owner car-11，左端“空载回 1 号位”）；V13 仿真时间中点边界实测载车横移 `[1.021,1.010,0.979,1.014,0.983]` 平均 **1.001 s**、空载回位 `[0.253,0.271,0.257,0.257]` 平均 **0.26 s**（±半个采样间隔，配置精确值 1.0/0.25 由探针与单测钉住），两端各 shiftsCompleted 6 / resetCompleted 6；V14 实时采样 238 次、AABB 重叠 **0**、同轨最小中心距 1554.5 mm、最小净空 1324.1 mm（≥60 mm）；V15 真实点击复位：DOM 时间 0.42 s、探针 0.493 s，整圈/响应回“—”、requestStatus 尚未发起派车请求、notice 已复位，11 车位移与初相位一致（car-09 初相位在左端切轨入口前 46 mm，复位后约 0.11 s 即开始 1.0 s 横移，Z 356→106，属正常）；V16 点工位 10 派 **car-02，响应 3.20 s**（3.2015 s，墙钟 2717 ms）；V17 点工位 01 派 **car-08，响应 1.49 s**（1.4931 s，墙钟 1077 ms），均 ≤4 s；V18 真实暂停：simTime 6.45→6.45、画布帧差 **0 px**、探针 paused=true，截 `06-paused.png`；V19 继续 7.19→8.35；V20 俯视 view=top distance 56.11 并恢复全景，截 `08-top-view.png`/`09-global-restored.png`；V21 暗色主题 11 在线；V22–V23 760×900 scrollWidth 751 无横溢、可纵向滚到工位列表；V24 切回原「3D 演示」双车正常渲染（canvas 1262×731、hash `#/demo`）、单模线卸载后探针为 null；V25 再进单模线重挂载正常（11 辆窄型单车头、探针恢复）；V26 见上。
  - 证据/报告：`docs/code-changes/assets/2026-12-22-single-mode-line-single-head/`（`verify-browser.mjs`、`cdp.mjs`、`compare_frames.py`、`browser-verify.json`、15 张 PNG：`01-global-11-single-head-cars.png`、`02-single-head-closeup.png`、`02b-single-head-closeup-canvas.png`、`03-transfer-in-motion.png`、`04-after-reset.png`、`05-after-station-requests.png`、`06-paused.png`、`07-resumed.png`、`08-top-view.png`、`09-global-restored.png`、`10-dark-1600x1000.png`、`11-narrow-760x900.png`、`12-narrow-side-panel.png`、`13-demo-regression.png`、`14-remounted-single-head.png`）；报告 `docs/code-changes/2026-12-22-单模线窄型单车头接入.md`。t14 的 `docs/code-changes/assets/2026-12-22-single-mode-line/` 保留为切换前基线（21/21、11 PNG），不混用计数。
- 2026-12-22 t2 部件库：新增独立 `#/parts` 导航及 `PartsLibraryView.vue`，目录覆盖 15 个模型（2 小车、3 载荷、9 注册轨道模块 + 单根固定工字轨 flip），单个 Three.js 舞台切换时释放旧实例，动作仅前端演示。Node 部件库 17/17 通过，隔离 Vite build exit 0（104 modules，未写 wwwroot）；Edge 脚本启动/目录/模型构建检查已通过，但旋转切轨动作等待仍需和最终入口语义对齐。t6 正在移除提升切轨蓝色承载型材，部件库需待其接口后复核。报告：`docs/code-changes/2026-12-22-部件库导航与模型演示.md`。
- 未决/边界：本次仅换前端车模并对齐仿真长度/间距，仍为前端运动学演示；`minGapMm=60` 为净空假设、未获现场实测，车长 230.4 mm 不含货（内置货保持隐藏），实际带货/加装机构后的外形与净空需现场复核。工位与 1/2 号位业务映射、时间指标按仿真还是现场口径仍待确认；4 s 仍仅适用于相邻工位直达（最大 3.10 s）与“派车后下一辆在线车到达”口径，最远工位直达约 16.7 s 不等于任意切换 ≤4 s。未做真实驱动/锁止/承载/安全联锁验证，不发布、不向真实设备下发指令。翻转轨（t15/t2）仍保留自己的原双头车，本轮未触碰。

- 2026-12-22 t1（`rgv-flip-single-rail`）**翻转轨纠正为单根固定工字轨 + 小车绕纵向轴圆周翻转**（依据用户最新纠正；仅改翻转轨自有模块/独立页面/自有测试/报告/证据/本记忆；未改默认双车、单模线、提升轨、共享注册表/调度、地图编辑、车模工厂、后端或真实设备，未发布、未写业务 `wwwroot`）：
  - 依据/取代：用户明确“翻转轨没有上下层概念，只有一根轨道；小车围绕这根轨道做圆周运动；所谓上下层只是工字形的上方和下方”。**本条明确取代上文 t12/t15/t2 的“活动托轨 + 固定上下轨/上下层”实现与描述**；旧报告/旧证据目录仅作历史保留，不再代表当前实现。当前正确说法是“工字轨上方/下方、轨顶侧/轨底侧”，不存在第二根固定轨、随车旋转的活动托轨或层间距。
  - 模型/状态：`web/src/components/track-models/flipState.js` 重写为 8 状态（`topReady`/`flipping`/`invertedReady`/`invertedFree`/`undersideExiting`/`undersideOut`/`undersideReturning`/`returning`）与 7 动作（`START_FLIP`/`RELEASE`/`DRIVE`/`RETURN`/`ATTACH`/`RETURN_FLIP`/`RESET`），删除 `RETURN_CRADLE`/`cradleQuaternion`/上下层状态；自动闭环为翻转→解锁→轨底送出→回座→收车→逆序回转，保留正反向、载车/空载（空载只隐藏货）、单步/自动、暂停/继续、任意阶段复位，禁止空车回转/未回座回转/翻转中或远端直接回转。`flipTrack.js` 重写为场景根下仅 `single-fixed-i-rail`（一根 1720 mm 固定工字轨）与唯一旋转节点 `rig`；`rig.position=(0,0.345,0)`，车始终为 `rig` 子节点（局部位置 `(0,−0.345,vehicleZ)`、局部姿态不变），翻转只改 `rig` 四元数 `Rz(direction·angle)`；`flipView.js`、`FlipTrackView.vue`、`flip-track.html`、`flipTrackPreview.js` 文案与按钮同步为单轨语义；`window.__flipTrackApp` 与 `window.flipPreview` 探针接口保留。
  - 几何/运动学：截面中心轴 `y=0.345`；下翼缘上表面（轨顶侧行走面）`0.135`、轨顶外表面 `0.67`、上翼缘下表面（轨底侧接触面）`0.555`、轨底面 `0.02`；轮半径 `0.193`、初始轮心 `0.328`、倒挂轮心 `0.362`、倒挂车体原点 `0.69`。正向 `+180°` 在 XY 平面经 +X 侧、反向 `−180°` 经 −X 侧（90° 车体原点分别 `(±0.345,0.345,0)`、车顶法向分别指向 −X/+X）；180° 时 `rigQuaternion=[0,0,±1,0]`、`vehicleUpWorld=(0,−1,0)`、`vehicleForwardWorld=(0,0,1)`，四轮轮顶 `0.555` 与上翼缘下表面贴合、车体与货物在轨下方，车头恒 +Z、不调头不镜像。轨底送出沿世界 −Z 至 `vehicleZ=−3.27`（588.6 mm，仍在本轨 Z 范围），回座沿 +Z 回 0；全程保持倒挂、车头 +Z，轮转 `ΔrotationX=dz/0.193`（−Z 负、+Z 正、往返归零）。`getMetrics()` 输出 `railCount=1`、`railLengthMm=1720`、`railFixed/railPoseUnchanged`、`railAxisY`、`rigRollAxis`、`vehiclePosition/ForwardWorld/UpWorld`、四轮世界坐标/接触面/间隙、货物位置等供验证。
  - 验证：`cd web; node --test tests/*.test.mjs` **136/136 通过、0 fail**；另定向 `flip-track-state.mjs` **9/9**、`flip-track-roll.test.mjs` **8/8**、`flip-track-view.test.mjs` **7/7**。真实 Edge `Edg/159.0.4402.72` headless + SwiftShader：独立原型 **127/127 检查、15 张 PNG**（`docs/code-changes/assets/2026-12-22-flip-track-single-rail-prototype/`），真实应用 `#/flip` **109/109 检查、17 张 PNG**（`docs/code-changes/assets/2026-12-22-flip-track-single-rail-app/`）；两份报告均 `status=passed`、未捕获异常 0、无意外 console error/warning，仅 Vite debug 与 SwiftShader `ReadPixels` 提示。应用覆盖正向载货全流程、真实点击/暂停冻结/继续、90°/180°、锁定 DRIVE 警告、−Z 送出与远端 −588.6 mm、回座/收车/逆序回转、复位、反向空载、真实 RAF 自动整轮（visited 10 个状态，墙钟约 11.96 s，软件渲染非现场节拍）、760×900 无横溢与切页释放。隔离 Vite 6.4.6 构建（TEMP/TMP 指向 `web/.build-tmp/flip-track-single-rail-temp`，`--outDir .build-tmp/flip-track-single-rail-dist`）exit 0、**100 modules**、2.97 s、3 个产物；构建前后业务 `src/RgvCollector/wwwroot` 全文件 SHA-256/大小/mtime 对比 `WWWROOT_UNCHANGED=True`，未发布；日志/摘要见应用证据目录 `vite-isolated-build.log`、`vite-isolated-build-summary.txt`。
 - 报告/边界：报告 `docs/code-changes/2026-12-22-翻转轨单根固定工字轨纠正.md`；旧 `2026-12-22-flip-track-longitudinal-roll/`、`2026-12-22-flip-track-prototype-roll/`、`2026-12-22-flip-track-app-integration/`、`2026-12-21-flip-track-prototype/` 与旧报告仅历史，不混用计数。当前仍是前端刚体运动学演示：按用户要求整体绕轴旋转，未做扫掠净空/碰撞验证（旋转中车轮/车体会经过腹板与翼缘空间）；车货机械锁固、倒挂不坠落/不滑脱为假设，无夹紧/驱动/制动/限位/安全联锁建模；现场滚转方向、横向净空、轨底导向/过渡、夹紧与安全回路待确认。未接入共享注册表/地图/调度，仍保留翻转轨自有原双头车，不发布、不向真实设备下发指令。

- 2026-12-22 后续修正 **翻转轨同步刚体语义、移除独立导航、统一端头切轨工厂并加宽双皮带间距**（仅前端模型/页面/测试/构建/记忆，未发布、未改后端或真实设备）：
  - 翻转轨：`flipTrack.js` 现将单根工字轨作为唯一旋转 rig 的子节点，与小车/货物同组绕纵向 Z 轴同步翻转；metrics 明确 `railParentIsRig=true`、`railMovesWithRig=true`、`railFixed=false`，状态机仍保留单轨有效性语义。`flipState.js`、`flipView.js`、`catalog.js`、相关独立浏览器脚本和测试均同步为“轨道与小车同组、轨顶/轨底”口径，不再把轨道描述为世界固定。`App.vue` 移除 `flip` 导航及映射，旧 `#/flip` 书签安全回退 `#/monitor`；部件库仍展示翻转轨模型。
  - 平移切轨：`endTransferTrack.js` 改为薄封装，复用 `translationTrack.js` 的同一模型工厂和横移动作，仅用 `name/length/opening` 参数表达端头单条切轨；普通 translation 与 end-transfer 的默认尺寸差异保留，动作/互锁/部件目录与测试已对齐。
  - 顶升双皮带：`payloadRegistry.js` 将两组皮带中心由 ±0.52 m 加宽至 ±0.68 m（组中心距 1.36 m），并将每组两条带对称排在组中心 ±0.12 m（组内中心距 240 mm，带面净隙 180 mm）；平台/底座覆盖同步加宽，顶升动作接口不变。
  - 验证：`cd web; node --test tests/*.test.mjs`（Node v24.20.0）**153/153 通过、0 fail**；`npm.cmd run build` 成功，Vite 6.4.6、102 modules，产物写入 `src/RgvCollector/wwwroot`，本轮未发布。定向翻转/部件/共享切轨测试亦全绿；`impeccable detect` 对本轮界面源码返回空问题列表。
  - 边界：本轮仍仅为前端运动学/模型演示；翻转扫掠净空、轨底导向、夹持/承载/驱动/安全联锁、现场尺寸均未验证；端头切轨与皮带间距为演示参数，未向真实设备下发指令。构建产物已更新源目录静态文件但未同步发布包/服务。

- 2026-12-22 双皮带组内间距与三个视图的指针锚点滚轮缩放（只改前端/测试/本记忆，未发布或连接真实设备）：
  - 模型：`web/src/components/track-models/payloadRegistry.js` 每组两带中心为组中心 ±120 mm，组内中心距 240 mm、带面宽 60 mm、净隙 180 mm；组中心仍 ±680 mm（两组中心距 1360 mm）。每条带各有两根挡边（四带共 8 根），不是 16 根；断言按实际结构修正。几何验证同时覆盖对称位置、净隙、挡边相对间距和支承覆盖。顶升/皮带动作接口未改。
  - 缩放：`DemoView.vue:1933`、`SingleModeLineView.vue:417`、`PartsLibraryView.vue:166` 设置 `OrbitControls.zoomToCursor=true`；地图编辑静态预览复用 `DemoView` 控制器。部件库原平移、距离边界、复位流程不变；双车/单模线原边界和适配入口不变。无 2D 地图编辑逻辑更改。
  - 验证：`cd web; node --test tests/demo-split.test.mjs tests/single-mode-line.test.mjs tests/parts-library.test.mjs` **38/38 通过**。部件库专用浏览器脚本先前在旧 `track-rotation-left → B` 动作超时（62/63）时中断，未运行到本次新增缩放断言；因此只确认源码/Node 契约，未声称鼠标缩放浏览器手感通过。未跑本次生产构建，也未更新发布包/服务。
  - 边界：鼠标锚点是 three.js `OrbitControls.zoomToCursor` 的前端交互行为；仍需在可用浏览器验收环境实测不同偏心位置滚轮缩放、距离边界和复位。皮带尺寸为演示几何，实际托载/净空需现场复核；没有真实机械/控制验证或设备指令。




## RFID 巡线建图离线仿真

- 操作员停车后可按现场观察选择弯向和旋转切轨分支，零读卡也可操作。左侧选择区常驻，预选沿用到对应轨段。驶入对应轨段后保留显示并锁定走向。模拟到位单独记录。
- 交付文件为 `output/读写卡方案/RFID巡线建图仿真.html`，操作流程见 `docs/RFID巡线建图操作流程.md`。Edge 专项测试 `tests/rfid-survey-preview.mjs` 已通过，覆盖零读卡停车预选、预选沿用、左右弯、两种弯轨采集方式、两个切轨出口、交管、导出、窄屏和零网络请求。
- 仅离线界面仿真，未接入平台页签、车辆、TCP 或 PLC。段末自动停车是演示设定，导出 JSON 用于复核。现场型号表、距离字段、尺寸及 PLC 到位反馈待核实。

### RFID 仿真补充三类切轨与拓扑草稿

- 左侧常驻旋转切轨 A/B、梯形切轨和伺服三向选择，零读卡可选。现场梯形机构的三个位置与端口对应未确认，仿真用 1/2/3 示意。伺服沿用部件库左/中/右角度，仍为单件预览型号，未晋升为正式地图部件。
- Q01 第一趟记录入口和一条出口，其他出口留待补采。补采用同一机构编号和公共入口，按分支合并拓扑。到位位置和人工/模拟 PLC 来源独立于计划走向。草稿仅生成示意拓扑及证据，未接入项目、PLC 或车端。
- Edge 专项覆盖旋转 A/B 全出口、梯形三个位置、伺服左中右补采、零卡、到位不一致、JSON v2 拓扑、交管、320–1440 像素布局和零网络请求。后续需核实实际梯形位置与端口、设备编号、可读 PLC 点位、真实尺寸和地图兼容性。

### RFID 双按钮巡线简版

- 新增独立简版 HTML，上一版多出口补采仿真保留。每次点前进弹窗选轨，确认开跑；停车按本趟位移生成轨段，记录 RFID 与 Mark。保持零位移不生成空段。右侧可拖动或输入段内里程，调段长后下游跟随；保留原始估算和信号时间。
- Edge 专项 tests/rfid-survey-simple.mjs 通过，覆盖零卡停车、取消、多轨型、手动与段末停车、拖动及数值编辑、连接和 v3 草稿导出。简版按行驶顺序连接，未做同一切轨的自动分支归并，未接入真实设备或正式地图。


## 2026-12-24 用户确认“预铺底图 + 人工控车读卡绑定”方向

- 用户确认放弃由巡线推算/生成轨道几何的做法，改为先在地图编辑中铺好轨道基础（含弯轨、切轨及端口连接），再由现场人员人工控车读卡，软件把 RFID/Mark 和实走分支关系绑定/覆盖到底图上。
- 轨道形状、尺寸和底图连接不因单次读卡改变；未巡到的分支保留底图已有几何并标为待实车验证。弯道位置沿底图路径与卡点里程表达，不再由直行位移外推。
- 变轨不复制绑卡：记录切轨/变轨机构实例、本次分支（或出口端口）及入口前后 UID 序列，卡位仍归属底图中的具体轨段；分支实际连通以实走读卡顺序为主要证据。
- 本阶段方向已确认但尚未实施；接入时仍须保持演示/仿真边界，未经确认不向真实车辆或切轨下发控制指令。
### 底图读卡绑卡实现与验证（全局唯一 UID 版）

- 用户在复用/唯一两个方案中最终明确采用 **UID 全局唯一**：直接沿用地图 RFID 点位 `id = UID` 和同线路编号唯一校验，不改 `trackRegistry` 点位协议。地图编辑器 `applySurveyBindings` 复用 `commitDocument` 单次入撤销栈、保留线路绑定并支持撤销/重做。
- 新增 `web/src/survey/mapBinding.mjs`：以 `mapMarkerPaths`（实体安装路径）+ `def.paths`（通行变体）投影和 `buildPortIndex` 端口连接建图；连续相同 UID 回报折叠为一次经过；底图已有 UID 自动吸附为锚点，本次序列非连续绕回同一新 UID 复用首次确定的位置；新 UID 存在多个可达分支时返回 `ambiguous` 不盲猜，人工选轨道/路径与里程后继续推算后续步骤；跨支两已知卡自动生成切轨实例、入口/出口端口与前后卡序列的分支证据。用户把已存在 UID 人工指到别的位置时判为冲突，不覆盖旧点位。
- 原子写入 `prepareMapBinding` 只向指定轨道追加新 RFID 点位（默认 `side:'right'`、`anchor` 取板型配置，备注标“读卡绑定·估算/人工确认”），不改轨道数量、参数、坐标、尺寸、端口连接、Mark 或已有 RFID 里程；有任何未确认/不可达步骤即整体拒绝。写入前执行 `validateMapMarkers`，并做 `serializeMap` / `parseMap` 回读与端口连接、非点位字段一致性检查。
- `SurveyView.vue` 工具栏新增「底图绑卡」（原双按钮巡线建图保留不动）：可选已带入读卡记录，或只读 `GET /api/rfid?after=0`（带当前 `X-Rgv-Run`）按连接拉取 `readReport`，因此车运行/读卡中也可从左导航进巡线页刷新使用；支持线路、行号区间、逐行轨道与里程人工调整、清除人工调整、导出 `rgv-map-binding-evidence` v1 JSON 证据及勾选核对后写入编辑图。分支证据当前随证据 JSON 保存并体现在写入的卡位结果中，未新增地图协议字段。
- 验证：前端全量单元测试 **537/537**（含新增 `survey-map-binding.test.mjs` 5 项），工程规范检查 **29/29**；因系统 `D:\Temp` 删除权限受限，将 `TEMP/TMP` 指向项目内 `.build-tmp/tmp` 后隔离生产构建通过（未写 `src/RgvCollector/wwwroot`、未发布服务）。新增 Edge 测试 `web/tests/survey-map-binding-browser.mjs` **13/13** 通过（只读后台快照、拒绝盲猜、选 B 支后吸附与分支证据、改里程、证据导出、原子写入、几何不变、撤销重做、390px 弹窗、零非 GET 请求/零页面错误）；原有 `survey-browser.mjs` **28/28** 回归通过。本地截图与结果在 `web/.build-tmp/map-binding/screens/`。
- 边界与下一步：自动绑定的新卡里程默认取路径有效范围中点作估算占位，必须由用户核对或在表格修正；真实读卡记录的触发延迟与车端位置误差未在现场验证。分支证据如需随方案持久化并在仿真中显示“已验证/未验证分支”，需另定地图扩展字段版本与迁移测试；本轮未向真实设备、车辆或切轨下发任何指令。
#### 本机运行服务热更新上线记录（2026-12-24）

- 用户要求更新到本机正在运行的采集服务。当前终端非管理员，直接写 `C:\RgvCollector\wwwroot` 实测返回 `0x80070005 UnauthorizedAccessException`，未绕过 ACL。为避免混入 22:02 后并行会话的改动顾虑，实际核验 `ProjectBar.vue` 最新下拉框改动在包前冒烟与全量测试通过，随后用当前工作区干净 `web` 构建（未写仓库 `src/RgvCollector/wwwroot`）。
- 通过 `RgvPack` 以本机 `1.0.5` 干净发行目录 `release/RgvCollector-1.0.5-full-win-x64` 为基线签发 `web 1.0.6` 包（42/86 文件携带，约 703.6 KB，不含后端可执行文件，签名公钥指纹 `b05bab…0d4`）。经 `https://192.168.2.165:30122` 升级中心客户端证书预检确认 `hot=true`、`maintenance=false` 后提交任务 `1ef1da93cb9d4750bf4680fc8af4a6fc`，1.8 秒成功，热更新前自动备份在 `C:\RgvCollector\.rgv-updates`。
- 上线后实测：`http://127.0.0.1:30120/api/status` 核心版本仍为 **1.0.5**，进程 PID **50960** 未变、运行时间连续、TCP **30121** 监听正常，仅 `release.rgv` 发行记录版本前进到 **1.0.6** 并指向新前端。真实服务页面 `#/survey` 打开「预铺底图读卡绑卡」弹窗成功，截图在 `.build-tmp/live-binding-dialog.png`；浏览器无异常、零非 GET 请求，未写入或保存任何真实地图/设备数据。包文件与干净暂存留在 `.build-tmp/hotfix-pkg/`（git 忽略）。注意后续若再用旧 `wwwroot` 的完整/增量包覆盖升级，会替换本次热更新前端。
### 底图 3D 预览可见性修正与 `web 1.0.7` 上线（2026-12-24）

- 用户反馈无车连接下看不到底图 3D：地图编辑「3D 预览」原先在右侧淡 ghost 按钮组里被弹簧隔开，而「巡线建图」底层仍是旧 `mountSurvey` 示例场景，弹窗遮挡时背景显示的 E01/E03 示例轨道并不是预铺底图。
- 修正：`MapEditor2D.vue` 将原 `[data-show-preview]`（文案仍为 `3D 预览`，兼容既有测试选择器）移到「巡线建图」右侧左侧固定区并改为普通实色边框按钮，点击仍进入整图 `mode='preview'` 静态 3D 预览，不需要任何车辆连接、不启动小车。新增 `web/src/survey/BaseMap3DPreview.vue` 并内嵌进「底图绑卡」弹窗默认展开：直接用 Three.js `createTrackInstance` 与 `mountTrackAttachment` 渲染 `editMap`（全部线路）及已有附件；点选表格行、改轨道或改里程会同步显示青色路径高亮、橙色卡位灯与标签，支持全局适配/定位当前行/俯视。弹窗宽度调至 1240px、标题与底部取消/写入按钮吸顶吸底（`overflow-y:auto` 内滚动时按钮始终可见），3D 高度 245px 可收起。弹窗外旧巡线背景仍是原仿真场景，不再作为绑卡底图展示依据。
- 验证：隔离生产构建通过；`survey-map-binding-browser.mjs` 扩充至 **19/19** 通过（含左侧按钮可见、无车打开整图 3D、内嵌 3D 模块数=4 且非旧示例轨道、行选中/改里程联动高亮、吸底按钮无需滚动可见、窄屏、零非 GET）；前端全量单元 **537/537**、旧 `survey-browser.mjs` 回归通过。`BaseMap3DPreview.vue` 加入源码但仍未提交 Git（其余工作区改动保留）。
- 发布：以干净 `1.0.6` 热更新暂存目录 `.build-tmp/hotfix-pkg/stage` 为基线用 `RgvPack` 签发 `web 1.0.7`（49/86 文件，任务 `1f012a8ec16c4d5fb93986bd0e8be8f5`），升级中心预检 `hot=true` 后执行成功。上线后在真实服务 `Demo / 测试线` 方案上只读实测：左侧 `3D 预览` 紧邻巡线建图（x=698），点击打开整图 3D 静态预览，「底图绑卡」内嵌 3D 渲染 `data-preview-modules=21`（覆盖主线与装配线共 21 件预铺轨道），零页面错误、零非 GET 请求，PID 仍为 50960、核心版本 1.0.5、TCP 30121 正常。截图证据在 `.build-tmp/live-demo-*.png`。

### 独立「地图绑卡」A 方案（空间起点）与 `web 1.0.8` 上线（2026-12-24）

- 按用户确认的流程与 A 方案实现：原「巡线建图」保留为学习演示（h1 改为“巡线建图（学习演示）”，前进/停车/示例 E01 原样保留，工具栏「地图绑卡」跳转独立页）；撤掉此前盖在学习场景上的旧 `SurveyView` 绑卡弹窗（`SurveyView.vue` 恢复 HEAD 后仅加跳转按钮）。左侧导航在「巡线建图」下新增 `planPage('mapbind','地图绑卡')`（`App.vue` 按 plan 页复用 `MapEditorView → DemoView`，`DemoView` 在 section==='mapbind' 时渲染独立 `MapBindingView.vue` 并给 `config-work` 自适应高度、隐藏 `card-body` 保留 MapEditor2D 挂载以提交撤销栈）。
- 进入独立页未选线路时自动弹「选择要绑卡的地图」：当前地图编辑草稿或 `/api/twin/projects` 已保存方案（选其它方案经 `canReplace` + `openDocument` 打开到当前编辑图）；确认后自动弹「绑定工作线路」只列当前地图线路。**全程不要求车辆连接**，车辆选择只出现在右侧可选数据源「后台采集回报（只读 GET）」内。默认数据源为「手动输入/粘贴 UID 序列」（无车可直接离线测试），另支持本地读卡 JSON、已带入记录。
- 3D 严格过滤：传给 `BaseMap3DPreview` 的 `items` 仅为 `lineOf(item)===selectedLineId` 的实例，切换线路以 `:key="lineId"` 重挂载并只适配该线包围盒；实例 ID 集合由测试与线上脚本精确核对。每条线路的起点、人工 `overrides`、读卡来源、区间在 `mapBindingSession.js` 中按线路独立保留于标签页会话。
- 空间起点（A 方案）：`mapBinding.mjs` 的 `proposeMapBindings` 新增可选 `startPoint` 参数，把起点作为第 1 步之前的初始位置锚点（`prev.info.uid='起点', order=0`），第 1 步不再强制绑在起点里程上；无空间起点且首卡不在底图时维持原逻辑兼容旧调用。界面用绿色旗标 + 固定像素 HTML 小浮标标出起点（点击 3D 轨道通过射线拾取反算局部里程直接设起点，或用下拉路径+里程表单设起点）；未定义起点前不运行序列匹配。特写浮标改为 HTML 覆盖层避免原固定世界尺寸 sprite 拉近遮挡画面（已在测试截图发现修正）。
- 验证：全量单元测试 **538/538**（含引擎新增空间起点用例与 `demo-split`/`parts-library` 导航契约同步），工程规范 **29/29**；`survey-map-binding-browser.mjs` 重写为独立流程 **20/20** 通过（学习页跳转、零车连接、选地图→选线路弹窗、主线/装配线实例隔离、起点门禁、无卡空间起点、3D 射线点击拾取起点、写入与撤销、切线进度保留、窄屏、零非 GET）；旧 `survey-browser.mjs` 回归通过。
- 发布：`RgvPack` 以 `.build-tmp/hotfix-pkg-3d/stage`（干净 1.0.7 网页发行目录）为基线签发 `web 1.0.8`（52/89 文件），升级中心任务 `fcedd4c29b1947c6a786f5ebfc4b8454` `hot=true` 热更新成功。在正式服务真实 `Demo / 测试线`（服务端零车辆连接）只读实测：主线 19 件 → 3D 精确 19 件，装配线 2 件 → 3D 精确 2 件，两集合重叠 0；切回主线起点 100 mm 保留，零页面错误、零非 GET 请求，PID 仍为 50960、核心版本 1.0.5、TCP 30121 正常。截图 `.build-tmp/live-v108-main.png`、`live-v108-line2.png`。未保存/覆盖用户的 `Demo` 服务端方案；源码仍未提交 Git。

### RGV 1.0.9 正式 GitHub 发布与本机完整升级（2026-12-24）

- 用户要求提交本次改动、发布版本并升级本机。按范围拆分为三个提交并推送至 `origin/main`（`https://github.com/1695887044/ZT.git`）：
  - `e5ae683`：地图绑卡独立工作界面、按线隔离 3D、空间起点与测试/文档（记忆文档只暂存相关段落，并行会话的升级中心 SOP 代码与 SOP 记忆段保留在工作区未提交）。
  - `064a177`：发布准备 `1.0.9`，纳入此前已在 1.0.4 正式 ZIP 生效但未提交的「一键部署闪退 + PowerShell 5.1 中文脚本 BOM」已验证修复（5 个部署/测试文件，避免新完整安装包回退闪退）；升级手册版本同步至 1.0.9。版本号跳过本机网页热更新占用的 1.0.5–1.0.8，保证升级器单调递增。
  - `f614670`：修复发布前干净 worktree 自检发现的仓库级源码遗漏——`.gitignore` 的 `**/data/` 在 Windows 下误忽略 `src/RgvCollector/Data/FrameRepository.cs`，导致该核心源码从未被 Git 跟踪、干净检出报类型缺失。补充 `.gitignore` 例外（仅放行该目录 `*.cs`，`frames.db*` 继续忽略）并提交该源码与防回归测试。正式标签 **`v1.0.9`** 指向 `f6146708dcd3cb90999825edd8e737d4a9fce33d` 并已推送。源码补漏后仍需构建机的第三方 `lib/VisionMaster` 外部 DLL（8 个 DLL，本就不入 Git，测试时在 worktree 用目录联接指向主目录 `lib`）与本地 NuGet 全局缓存；`.gitignore` 忽略的 `rgv-single-head-preview.html` 需先运行生成器。
- 干净标签 worktree 验证：部署脚本测试 **10/10**（含新增 FrameRepository 防忽略测试）、前端单元 **534/534**（不含并行未提交的 4 个测试）、工程规范 **29/29**。`offline-release.ps1` 签发完整 1.0.9（89/89 签名文件），`verify-full-release.ps1` 包体校验全过（ZIP 104 项、双 EXE 版本、公钥与默认监听）；独立 `preview` 子进程默认指向系统 `D:\Temp` 且基线默认 30120 端口撞本机运行服务，需设 `DOTNET_BUNDLE_EXTRACT_BASE_DIR` 并用隔离端口测试。`tests/offline-upgrade.ps1`（默认旧免安装 ZIP 夹具）隔离实测 1.0.0→1.0.9 升级、损坏包拒绝、重复升级拒绝、配置/DB/项目/负载哈希保留、回退保留新增数据、新 ZIP 首装全通过。
- GitHub Release：[v1.0.9](https://github.com/1695887044/ZT/releases/tag/v1.0.9)（非草稿、非预发布、Latest、target `f614670`），6 个标准附件（`.zip`、`.rgvupdate`、`-updater.exe` 及各自 `.sha256`），远端 digest 与大小均与本地一致，公开下载 `.zip.sha256` 核对一致。SHA-256：`.zip` `2087a9496e05356cf543b54b13094685d282e9f9748e87781e8ec28b1a5d6d5a`；`.rgvupdate` `8a3b03fc9b2effd657c00a86d20b58e65fc390f618ac2e44ec34011755aa37e2`；`-updater.exe` `d5bfe44d9a8a37a99c21cc331a7408de784725e4db01031cf67d88a40f40538f`。
- 本机完整升级记录与已知更新器缺陷（重要，下版应修）：通过 `RgvCollector.Updates` 上传正式 `.rgvupdate` 做 Windows 服务完整升级，首次在停机阶段报 `C:\RgvCollector\RgvCollector.exe` 被占用（`step=Restore`），且失败后服务留在 `Stopped`。根因是 `src/RgvUpdater/Collector.cs` 的 `Stop()` 在 Windows 服务分支只 `service.WaitForStatus(Stopped)` 后单次 `EnsureStopped()` 独占打开 exe，没有等待宿主进程真正退出（.NET Windows 宿主会先向 SCM 报 Stopped 再完成进程退出）；同时 `Update.Apply` 在 `host.Stop()` 返回后才执行 `stopped = host.Running`，`Stop()` 抛错导致 `stopped` 保持 `false`，catch 回滚分支因此跳过了 `host.Start()`。本机非管理员终端无 `sc stop` 权限也打不开 SYSTEM 的 `Local\RgvCollector.Stop.<pid>` 事件 ACL，用升级中心 `preview/start` + `apply` 成功把原服务拉起（PID 31580）；随后复用升级中心完整更新票据重试一次成功（任务 `4eb3e99b…` 首次失败，后续重试 job 成功）。下版建议修 `Collector.Stop`（等进程句柄退出 + 有界重试 exe 独占锁）与 `Update.Apply`（在调用 `Stop()` 前记录 `wasRunning`，回滚按 `wasRunning` 拉起），并注意 `.rgvupdate` 按设计不更新 `update-center/RgvUpdateService.exe`，升级中心引擎修复需通过完整 ZIP 或升级中心维护流程部署。
- 升级后核验：本机 `C:\RgvCollector` 运行核心 **1.0.9**、新 PID **47880**（原 PID 已退出）、`isWindowsService=true`、TCP **30121** 正常监听、`restartRequired=false`；`RgvCollector.exe` 与 `index.html` 哈希与正式 1.0.9 发行包完全一致，`config/service.json` 与升级前备份哈希一致；`Demo / 测试线` 仍为 V1、21 件模块、25 个 RFID 点位未变。真实服务浏览器只读验收（未写未保存）：左侧「3D 预览」打开整图静态预览，左侧导航「地图绑卡」独立页主线 3D=19 件、装配线=2 件，零页面错误、零非 GET 请求。截图 `.build-tmp/v109-live-mapbind-main.png`、`v109-live-mapbind-line2.png`。
### 2026-12-24 修复更新器停机文件锁竞态与回滚重启判断

- 用户要求修复上条记录的 `Collector.Stop` 等待/重试项，同时修复与之配套的 `Update.Apply` 回滚重启判断。改动仅限 `src/RgvUpdater/Collector.cs`、`src/RgvUpdater/Update.cs` 与测试 `tests/update-flow.ps1`、新增 `tests/updater-stop-lock.mjs`；共享源同时被 `RgvUpdateService` 引用，已编译验证通过。`RgvCollector` / `RgvWeb` 无改动。
- `Collector.cs`：构造读取 `/api/status` 时记录 `runningPid`；Windows 服务停机在 `WaitForStatus(Stopped)` 后新增 `WaitForProcessExit(runningPid, 30s)`，等待具体服务进程句柄退出；`EnsureStopped` 改为内部方法，支持注入超时（默认 15s），对 `IOException`/`UnauthorizedAccessException` 做有界退避重试（最长 200ms 步进），超时抛出带路径与等待时长的中文 IOException。`Start()` 改为幂等：SCM 已 Running 不重复 Start；免安装模式 `process` 仍存活时直接返回，交由后续 `Healthy` 统一核验。`Update.Apply` 在 `host.Stop()` **之前**记录 `stopped = host.Running`，这样即使停机中途抛错，catch 里的 `if (stopped) host.Start()` 与健康检查也会自动拉起原服务。
- 验证：`tests/updater-stop-lock.mjs` 用临时 C# 探针直接编译链接修复后的 `Collector.cs`/`Package.cs`，测试外部独占文件锁 850ms 后释放时 `Stop()` 等待约 861ms 成功、持续占用时 `EnsureStopped(650ms)` 约 670ms 有界超时并给出占用错误、释放后可顺利独占打开；与 `tests/remote-deployment.mjs` 合计 **11/11** 通过。`-Extended` 隔离升级流（实际进程 + 临时签名器）：新增“完成停机后故意锁住备份目标 `payloads/lock-holder.dat` → 升级按预期失败 → 原版本自动重启且 PID 更新、TCP 监听恢复、配置不变、锁定文件内容不变”用例 PASS；原有损坏包拒绝、失败启动自动回退重启、增量真实升级/迁移/回退/热更新 PID 保持全部 PASS。`dotnet build` `RgvUpdater.csproj` 与共享它的 `RgvUpdateService.csproj` Release 均 0 警告 0 错误。
- 本轮仅工作区代码，不新建提交、不改 GitHub Release `v1.0.9` 已发布附件/标签（已发布二进制保持不动），也未升级本机服务（仍运行正式 1.0.9，PID 47880）。该修复尚未发布/配置：后续若发布请在完整 ZIP / 升级中心维护流程中部署新的 `RgvUpdateService.exe` / `RgvUpdater.exe`（`.rgvupdate` 按设计不更新升级中心服务二进制）。
### RGV 1.0.10 发布与本机完整升级（2026-12-25）

- 用户确认先发布更新器停机锁修复版并准备放生产电脑试用。版本号保持单调递增：不能退回 1.0.x 之前（本机/升级中心发行记录已是 1.0.9，升级器要求新包版本严格大于当前版本），故发布 **`v1.0.10`**。提交：`1467162`（修复：更新器停机等待进程退出与文件锁重试，回滚可自动重启原服务，含 `Collector.cs`/`Update.cs`/`update-flow.ps1` 新增备份失败自动重启用例/`tests/updater-stop-lock.mjs`）；`710d13e`（发布：准备 1.0.10，升级手册版本同步）。标签 `v1.0.10` 指向 `710d13e2d2719851654ef6edbcb891e3501bda3e` 并已推送 `origin/main`。并行会话的未提交改动（升级中心 SOP、CODESYS 等）未混入。
- 干净 worktree（`710d13e`）自检：部署脚本 **10/10**、更新器锁测试 **1/1**、前端单元 **534/534**；`offline-release.ps1` 签发完整 1.0.10（89/89 签名文件）；`verify-full-release.ps1` 全项通过（ZIP 104 项、双 EXE 版本 1.0.10、默认监听）；`offline-upgrade.ps1 -Extended` 隔离升级/失败启动回退/增量迁移/回退/热更新保持 PID/停机后备份失败自动重启原版本全通过。SHA-256：`.zip` `d6c424a4c859bb91c27e09bc5f4492322e8e903db0ef0c1e3169a587f0693797`；`.rgvupdate` `79f525c78d855e1f95ea6dfa9e4bce5f7478ce932ade5712ecdda2e1f8b8f193`；`-updater.exe` `b7b0c6b224128931703cb4682fe7d8cd0f0d1468ddeb905570c6a0c2a9fa6305`。
- GitHub Release：[v1.0.10](https://github.com/1695887044/ZT/releases/tag/v1.0.10)（非草稿、非预发布、Latest、target `710d13e`），6 个标准附件远端 digest/大小与本地一致。
- 本机升级：通过本机升级中心一次执行 1.0.9 → 1.0.10 完整更新成功（任务 `f5462f44a2db4266a86b286e4c1b1f9e`，`step=Check`，约 3.1 秒，**未再出现 exe 占用失败**）。`RgvCollector` 新 PID **37184**，核心 **1.0.10**，`isWindowsService=true`，TCP 30121 正常，`restartRequired=false`；`RgvCollector.exe`/`index.html` 与 1.0.10 发行包哈希一致；`config/service.json` 哈希与升级前一致；`Demo / 测试线` 仍为 V1、21 模块。真实页面只读验收：`#/projects → 打开设计 → 地图绑卡`，主线 3D=19、装配线=2，零页面错误零非 GET。
- 另按需将本机 `C:\RgvCollector\update-center\RgvUpdateService.exe` 从 1.0.4 升级到 1.0.10（`.rgvupdate` 不更新升级中心自身；用带 BOM 的 PowerShell 提权脚本停 `RgvCollector.Updates`、复制 1.0.10 二进制、启动服务，验证 Running 且 HTTPS `192.168.2.165:30122` 正常 `target.version=1.0.10`）。本机 `C:\RgvCollector\RgvUpdater.exe` 仍是 1.0.9（离线工具，未替换；如需与包一致可手动从 1.0.10 发行目录复制）。升级中心原 1.0.4 文件已被覆盖，无单独备份（完整 ZIP 内即有 1.0.10 版本）。

## 2026-12-25 前端两批界面整理与逐线直播延时

- 用户说明切轨进轨卡的安装距离可能有偏差，直播画面需要按项目内的具体线路补偿。方案内按稳定线路 ID 保存 `motion.lineDelays`，单位秒，范围 0–60。未单独设置的线路沿用原有 `motion.delay`，旧文件不强制迁移。案例回放沿用原时间轴。现场读卡之间的位置仍是估算，延时不修改卡表、车辆动作或后台采集。
- 方案仿真在直播时提供线路选择、延时输入和只读提示，运行属性跟随所选部件所属线路。车、轨道、附件与负载按各线时间取样，直播有效性及 PLC 报警读取最新反馈。试运行才显示仿真速度。本机演示与单件预览隐藏工程保存。监控和单件预览保留。
- 顶栏后台采集进入运行项目通讯配置，刷新后仍保留当前标签页编辑项目。左侧通讯配置回到编辑项目。工程区合并项目与方案，兼容旧 `#/designs` 书签。读写卡独立放在采集区的现场操作下，停车与解除交管集中在吸顶安全条，用记录巡线建图移入读取记录区。
- 隔离验证通过前端单测 538 项、工程规范 29 项，以及 Edge 界面归属、项目生命周期、模拟直播、案例、导航和平台回归。双线 2.5 秒与 0.7 秒保存回读、同一采样点在不同线路独立播放、320/390 像素读写卡操作区均已验证。未向真实车辆下发指令，实际补偿秒数仍需按各线现场读卡节奏校准。
- 本机已通过升级中心从 1.0.10 热更新至网页 1.0.11（源码 38279da，任务 a221c20d02694ced83fbec415f54ea4e）。核心仍为 1.0.10，PID 37184、采集任务、采集项目与服务配置哈希均未变化，TCP 30121 在监听。88 项网页文件与签发目录逐项一致。正式页面 Edge 只读检查已覆盖项目与方案、Demo 双线直播、现场操作和监控，无脚本报错，无非 GET 操作。升级包 RgvCollector-1.0.11-web.rgvupdate 以 1.0.10 为基线，SHA-256 为 b929c94b803a2f32e49a22cb376cc54aca29e648cd1acf6eee39944e53c291a0。未包含并行开发的 PLC Web 导出器、设备配置或升级引导。

## 2026-12-25 项目属性与线路属性分开，直播延时归线路

- 用户确认项目和线体各有属性类。前端 `web/src/twin/properties.js` 定义 `ProjectProperties` 和 `LineProperties`。「项目与方案 → 项目概览 → 项目属性」管理名称、编号、客户、现场和备注。「地图编辑 → 轨道库 → 当前线路 → 设置」管理线路名称、板型和直播延时。新增线路默认 0 秒，界面可填 0 至 60 秒，步长 0.1 秒。保存设置后再保存方案，支持撤销、重做。
- 此项取代 1.0.11 的直播延时编辑方式。地图在 `map.lines[].liveDelay` 记录秒数，每个方案中的线路独立。同线车辆、切轨、附件及负载共享时间，实时报警和采集不延后。直播默认查看地图当前线，可切换查看其他线路，工具栏、左侧面板及部件运行属性中不再编辑直播延时。案例回放仍可独立调节。
- 读取旧方案时只迁移解析出的副本。优先用线路已有值（含 0），否则按线路 ID 取旧 `motion.lineDelays`，再回退到 `motion.delay`。迁移后不再保存旧逐线字典，`motion.delay` 留给案例和本地调试。旧版页面不识别新线路字段，避免用旧版回存新文件。
- 按用户要求仅改源码和验证，未提交、未部署。其他功能完成后再一起核对并提交。现场每条线的补偿值仍需结合读卡位置调校。
- 联合工作区单测 553/553、独立基线加本次改动 539/539、工程规范 29/29 通过。重新导出工程规范无差异，隔离生产构建成功。Edge 回环验证 91 项通过，覆盖项目属性保存、双线 2.5 秒和 0.7 秒、超限拦截、撤销重做、旧方案、项目导入导出、独立回放和只改延时保留全部三项绑定。未向真实设备下发指令。

## 2026-12-25 正式服务升级到 1.0.12，补齐档案选择与齿轮线导出

- 接手会话核对其最后的有效指令为先提交本地、不推送，再部署本机正式服务。发布代码截止 `947c065`（设备档案延迟刷新及齿轮线路径修复），继承 `9b1ebac`、`ba2d84e`。隔离构建与签发只取该提交，没有包含并行会话未完成或未验证的 WebVisu 交互和编辑属性改动。
- 修复点：设备档案打开后等待列表刷新时，用户已选设备或正在编辑的草稿不再被默认项覆盖；确认其他车型后可分别保存，Mac 冲突及现有只读关联保留。WebVisu 齿轮线线路不再错误携带摩擦板 `pin-rack` 参数，规划路线 15420 mm、可编排 11 辆车。齿轮线已编入真实 WebVisu 导出的独立 CPU/WebVisu 离线验收，覆盖页面信号、车辆/工位信息板和变量映射；未连接真实 PLC 写值。
- 本轮隔离验证：工程导出无差异，工程规范 29/29、前端单元 554/554 通过，隔离生产构建通过。Edge 回环设备档案回归 15 项通过（慢请求不丢当前选车与草稿、Mac 冲突、刷新后车型独立、保存独立、窄屏、只读来源、撤销/重做、零脚本错误）。保留监控与单件预览；验证未向真实设备下发指令。
- 新签发 `release/RgvCollector-1.0.12-full-win-x64.rgvupdate`，SHA-256 `67af9ed9e992d4b70e7a1f5d8d8933db6e52a5853644057091c8fff7ba17f5a7`；离线校验通过，90/90 个签名项，ZIP 105 项与干净发行一致。旧名称发布文件归档于 `.build-tmp/deploy-1012/old-generated/before-final-fix`，不作为新部署来源。
- 本机升级中心以合法客户端证书预检并确认完整更新（1.0.11 → 1.0.12，Windows 服务，需维护停机），任务 `f00b314b8353425785812090bae79f04`。03:17:38 开始，03:18:20 到 Check 并成功。自动备份和回滚点 `C:\RgvCollector\.rgv-updates\20261225031738881-347898ac`。实际停机发生 03:18:10–03:18:19，重启 PID 39524，旧 PID 37184 不再使用。
- 升级后只读比对：采集核心 1.0.12、网页 1.0.12、`release.rgv` 为同一版本，两 Windows 服务运行；TCP 0.0.0.0:30121 正常监听，在线设备 0、重启待办 false、PLC 未启用。安装程序及打包网页逐文件 SHA-256 与签名发行源 90/90 相同；7 份配置文件哈希与升级前相同、工程元数据和项目文件未变化、采集当前身份仍为「原有配置」且未启用。运行时任务令牌和显示序号随进程重建，不是配置或显式启用的变更。验收记录在 `.build-tmp/deploy-1012/post-upgrade-audit.json`。
- 后续：现场每条线直播延时和 CODESYS WebVisu 的连续编辑/动态导入通用交付尚有未决工作；并行会话 01a2a88a-11eb-7351-a939-5441799878a7 的改动不属于本次已发布提交。本次未推送到远程，未向真实设备发送控制命令。
- 正式页面使用隔离 Edge 在只读请求拦截下验收（所有非 GET 均阻止）：项目与方案、项目属性、双线直播及非零只读延时、设备监控的档案入口、现场操作入口与安全控制条可正常显示，设备离线时读取与巡线按钮禁用、无读取记录；全流程零脚本错误、零非 GET 请求，未启动实际采集或提交控制。证据 `.build-tmp/deploy-1012/live-final-receipt.log` 与 `.build-tmp/deploy-1012/post-upgrade-audit.json`。
