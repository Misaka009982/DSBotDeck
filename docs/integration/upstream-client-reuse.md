# 固定上游客户端复用对照

基线：DS-Bot `v0.4.0` / `7963e66a74f40d23daa288a76cdca72b34e39561`。只读引用原版源码，在构建内存导出少量内部组件；不复制增补工作树UI，不启用服务器本机执行协议。

规则：功能与用户要求一致时采用上游；不一致时只保留必要适配。下表记录本轮核对的已有功能，避免后续升级重新实现已经可复用的部分。

| Deck已有功能 | 上游复用位置 | 保留的差异及原因 |
| --- | --- | --- |
| 聊天消息、Markdown、代码、问答、加载状态 | `client/cells.js`、`questions.js`、`app/ui/primitives.js` | `remote/chat.js`与`chat-read.js`承接远程分页和事件；原整页Chat需要本机session-page/follow |
| 聊天消息时间 | 原`EarlierUser`、`Bubbles`、`SpeakerHead`与`messageClock/clockLabel` | 开启`clock`的已读取聊天接上用户和Bot时间，群聊沿用原名称旁时间；待发送与流式不补造最终时间，连续Bot消息仍按原块显示，语言切换同步重绘时间 |
| 输入框加号、语音、模型菜单 | `client/composer.js`、`model-menu.js` | 绑定真实远程会话与发送回执；不装配Classic Agent输入协议 |
| @与斜杠候选 | **本轮复用** `app/ui/composer-menus.js`的`ComposerMenu`；目录仍来自原`mentionRows`和`commandEntries` | 保留输入法、含空格Bot名、代码段不误触发、当前会话复核及私聊/goal要求；补活跃项id和焦点语义 |
| 待发送附件、历史普通附件 | **本轮复用** 原`ComposerAttachments`和`client/user-message.js`的`Attachments` | 文件来自本机File；图片预览用临时blob并释放；上传、纯附件、未知结果和草稿沿用已核对协议 |
| 工具单项与参数/输出 | `v0.4.5`的`ToolCardShell`、`CodeSection`、`CellErrorBoundary`、ANSI呈现 | 保留三层分组、callSeq、单行图标/类别/路径、未知状态及128Ki预算；完整edit参数显示替换差异、write显示带行号代码、apply_patch高亮补丁；失败输出和原始参数可见，复制即时核对。文件参数按需自动续页，输出仍手动分页 |
| 其他工具详情 | `v0.4.5`的`SearchToolView`、`WebSearchToolView`、`TodoToolView`、`PresentToolView`列表正文及图标/样式 | `tool-content.ts`只解释已读完整文本，元数据缺失不猜；读取结果保持代码高亮，搜索/网页有显式结构才使用原列表，其他JSON按字段/嵌套显示。未知字段不被原组件过滤掉，失败原文保留；链接复核当前页，文件记录不作为访问令牌 |
| 历史工具修改与保存差异 | `v0.4.5`的`myers-diff.js`、`DiffFileView` | 折叠未变化区域，大差异异步可取消；仅对实际前后文本计算，缺旧文本保留代码且不当新增文件；工具参数预览与成功结果证据明确区分，片段行号为相对行号 |
| 子Agent委派 | **本轮复用** `SubagentLineageBar`、`SubagentReadOnlyBar` | 使用原返回与父子导航；目录、状态来源和事件仍取增补只读DTO；原SessionTranscript依赖本机日志且数据不等价 |
| 文件树、预览、终端侧栏 | 第25轮已复用`BotPanel`、`PanelStrip`、`TreeBranch`、`FilePreview`及`readXtermTheme` | 服务器根句柄、目录自动续页、逐目录自然正/倒序、终端字节/控制序号和未知回执保留；文件已读快照在暂停时继续阅读，显式刷新，不扩展到终端或工具正文；本机workspace/terminal接口不开放 |
| 文件编辑保存 | 原版仅有文件预览，缺少等价远程编辑回执界面 | 保留WorkspaceEditor、版本比较、冲突和内存草稿；本轮保存结果改用原差异组件 |
| 工具审批、学习提案 | 已复用`ApprovalCard`、`ProposalCard` | 仅允许一次/拒绝；学习审批逐设备授权和历史时间位置保留，不借原本机审批快捷键扩大权限 |
| 连续失败与重试、协作提示 | 协作已复用原`EventLine` | 用户要求连续失败默认计数折叠；原FailureCell依赖本机轮次节点且没有等价分组，保留真实诊断记录，不猜失败代码 |
| 私聊持续目标 | 原`goal.js`面向群目标/本机Agent，语义不同 | 保留/goal进入Bot设置、显式启动与手动恢复及原目标回执；解除对steer的客户端限制，等待当前私聊空闲由服务器控制（需增补1.5.0）；不恢复置顶目标条 |
| 模型服务商与高级参数 | 设置导航及服务商列表/详情、模型列表、重试编辑器直接只读加载`v0.4.5`的`settings.js`、`providers-page.js`、`model-editor.js`、`retry-editor.js` | `ProviderSession`接官方详情/差量保存协议，回显真实值、保留未知模型字段及revision；手机配对才可用高级页，浏览器只读基础目录。断线/隐藏/未知结果锁与原目标核对继续保留。旧服务器走原ModelSettings，不猜参数 |
| Bot、群聊、服务器设置与详情 | 设置导航/搜索、通用基础/高级、Bot/群聊、定时任务、连接器/IM、能力/外观使用`v0.4.5`原组件，详情与任务容器仍使用主UI | `RemoteSettings`绑定远程生命周期和配对能力；设备页只展示当前授权，宿主专属账户/插件/隐私/API用明确说明；不开放电脑/浏览器接管。共享菜单/定时任务/外观状态归并单实例 |
| 消息发送与归档 | 上游`submitModeForKey`、增补归档端点及原`Row/Card/Switch` | 全局及Bot增补消息方式已移除，普通文字遵循上游单次Queue/Steer选择；附件暂不支持逐条steer并明确提示。默认归档放通用基础，Bot继承/覆盖归档；`ExtraSettingsLedger`保存未知时跨导航保持锁，显式读取原对象核对，旧messageMode写入拒绝 |
| 主题、语言、Bot图标 | 已复用原`ThemeCard`、词典、`createLocale`、`BotMark`/`CharacterGrid` | **本轮修复** `createDeckLocale`禁用原网页语言存储，三个Deck窗口采用本机统一选择，默认自动跟随设备语言且手动选择优先，语言列表也直接复用原LANGUAGE_OPTIONS；不修改服务器prefs或Bot回复语言 |
| 多服务器树、隧道更换、配对图像、宠物、窗口与背景设置 | 上游单Host客户端没有等价实现；图标和主题素材已复用 | 保留用户确认的多服务器身份隔离、五类本机设置、窗口尺寸冻结、全窗口背景和宠物规则 |

## 构建边界

`scripts/paint-components.mjs`集中提取候选菜单、附件栏、工具代码块和差异组件，锚点缺失或重复即拒绝构建。`paint-source.mjs`继续管理其他固定接线。复制回调、长正文不二次折叠和候选焦点是小范围内存适配，原目录源码不写回。

`scripts/ui-resolver.mjs`统一正式构建与CI回归的模块解析，返回Vite规范化路径；Windows反斜杠别名与正斜杠相对导入必须共享词典等状态模块。构建遇到同一模块的重复路径身份即失败，语言回归验证实际打包后的跨入口调用。

远程设置和文件工具组件独立固定 `v0.4.5` / `eafb1caa20a3861c831c54733ba784d9d2138def`，`scripts/provider-ui.mjs`从明确的Git对象只读加载，不复制整页源码，也不使用相邻未提交的工作树。`paintSettingsComponents/paintProviderComponents/paintToolComponents`仅适配远程能力、生命周期、增补入口与必要样式切片；请求通道、弹窗键盘栈、语言和其余共享控件回到主UI，外观/模型菜单/定时任务通过同一虚拟ID供所有入口消费。新版词条由`provider-locale.js`读取现有Deck语言状态，不新建locale服务。安装包另存该版本的许可和来源清单（`components.purpose: remote-settings`），沿用`DSBOT_PROVIDER_SOURCE`及原许可目录。

## v0.4.5 核对取舍

- 已接入：文件差异的分块/高亮与有界异步计算、命令ANSI颜色、单卡片错误隔离、思考档位滑块、模型提供方图标、创建Bot选择器的弹窗归属，以及设置切页保持内容可见。Deck显式覆盖旧基础样式残留的淡入规则，避免只替换新样式后仍闪白。
- 保留现有接线：新版删除每Bot后台任务及前后台移交属于协议变更，不能单独替换客户端；本机Markdown图片/交付图片、文件监视、外部应用打开及终端Shell选择缺少等价远程读取或控制契约。已有文件预览离线保留和显式刷新不变。
- 用量页采用新版只读呈现和模型图标；配色写入需要新版`usageModelColors`服务器字段，本轮禁用该编辑入口。未扩展远程端点。
- 高亮器继续共用主UI的现有实现；新版新增全局正文缓存不接入，避免在关闭/撤权后额外留存详情。工具样式在远程页只挂载一次。

权限拒绝时清除正文并阻止迟到回包，切换目标不串用资源。本轮未新增依赖、修改服务端业务源码或改变配对身份；仅按用户授权取回固定标签。严格类型、446项回归、Windows构建及双来源核对已由第38轮CI通过，实现为`dcac476`，详见[验收记录](../verification/remote-client.md)。第38轮安装包包含本轮工具呈现；实际Windows视觉与服务器联动仍待实机验收。
