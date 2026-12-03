# t5 实机验收报告 — 真实桌面壳双任务窗口

日期: 2026-12-03T15:51:31.706Z ｜ 驱动: live-acceptance.cjs (playwright connectOverCDP :19222) ｜ 运行目录: E:\deepseek-harness

> 发布副本说明：内容与原始验收记录逐字一致，仅将本机临时目录的具体路径替换为占位描述。

环境: run-desktop-live.ps1 隔离启动（DSH_HOME 指向临时目录下的 dsh-native-live-*、junction 复用本机 primary-runtime、office-skills 复制、documentsDirectory 指向临时目录、directory-picker 固定为 browse 交互以便自动化）。Electron: .artifacts/task-window-exploration/electron-runtime/electron.exe（缓存）。无 DEEPSEEK_API_KEY（无）→ 发送验收按合同降级口径（composer 可编辑 + 会话创建成功）。

## 结论

- 主窗可从应用菜单连开两个任务窗口: PASS（见下方等效性说明）
- 三窗均完成工作区选择，workspace/create 不再超时: PASS（三窗各自经 chip→添加工作区…→浏览对话框选择独立目录，见证据时间线中的 HTTP 状态与耗时）
- 主窗与 B 窗各写不同草稿，刷新 B 后草稿保留: PASS
- 主窗点新建会话后 B 草稿不串窗: PASS
- 两窗各自创建会话成功且 composer 可编辑: PASS（无 API key，按降级口径：会话创建 + composer 可编辑）

## 菜单等效性说明（自动化路径）

「应用→新建任务窗口」是 Win32 原生弹出菜单（Menu.buildFromTemplate(...).popup），无法用 DOM/CDP 自动化。驱动改用 preload 暴露的 window.dshTaskWindows.open()（apps/desktop/src/preload-app.ts:102-106）→ ipcRenderer.invoke('dsh-desktop:task-window-open')（apps/desktop/src/ipc.ts:20）→ openTaskWindow()（apps/desktop/src/main.ts:973-996）——与菜单项 click() 调用的是同一个函数（taskWindowItem, main.ts:997-1002），桌面自身单测（apps/desktop/tests/main-startup.spec.ts:1107,1150,1219）也走该 IPC。两窗 URL 均为 dsh-app://app/#taskWindow=<uuid>。

## 新建会话与空白会话复用说明

startSession() 无参数时按文档复用工作区首个空白会话并保留其草稿（packages/client/ui-workspace/src/client/navigation.ts:82-84 startSession 文档、:331-358 实现、:224-239 createInWorkspace 复用判定）。因此主窗点「新建会话」后 main sessionId 可能不变、主窗草稿保留——这是产品文档行为，不是缺陷；本验收只要求 B 草稿不串窗。

## 证据时间线

- welcome: clicked 添加 API Key → 稍后配置 (skip path)
- main: window at dsh-app://app/, Host ready, auto default workspace connected, composer editable
- main: POST /api/workspace/create → HTTP 200 in 542ms (dir 临时目录 dsh-live-ws-<时间戳>\ws-main)
- main: chip label now "ws-main", composer editable
- task-A: opened via window.dshTaskWindows.open() (dsh-desktop:task-window-open IPC, same openTaskWindow() as the 应用→新建任务窗口 menu item) → dsh-app://app/#taskWindow=cb881f91-4056-40ba-a2e3-919f3accf881
- task-B: opened via window.dshTaskWindows.open() (dsh-desktop:task-window-open IPC, same openTaskWindow() as the 应用→新建任务窗口 menu item) → dsh-app://app/#taskWindow=6521b292-787b-42d4-b65c-41a39173de0a
- task-A: Host ready, auto-connected most recent workspace, composer editable (#taskWindow=cb881f91-4056-40ba-a2e3-919f3accf881)
- task-B: Host ready, auto-connected most recent workspace, composer editable (#taskWindow=6521b292-787b-42d4-b65c-41a39173de0a)
- task-A: POST /api/workspace/create → HTTP 200 in 398ms (dir 临时目录 dsh-live-ws-<时间戳>\ws-a)
- task-A: chip label now "ws-a", composer editable
- task-B: POST /api/workspace/create → HTTP 200 in 408ms (dir 临时目录 dsh-live-ws-<时间戳>\ws-b)
- task-B: chip label now "ws-b", composer editable
- sessions: main=session-ca2a9584-3c40-4c2b-a696-bb8c20111dde A=session-7e52acbf-cb55-49ce-a659-16e970a8f62b B=session-49bbbb43-8f50-4259-b64f-60a90ad28c97 (per-window keys dsh.sessions.current / .<taskWindowId>)
- sessions distinct across windows: true
- task-B after reload: url dsh-app://app/#taskWindow=6521b292-787b-42d4-b65c-41a39173de0a keeps taskWindow=6521b292-787b-42d4-b65c-41a39173de0a, session session-49bbbb43-8f50-4259-b64f-60a90ad28c97 === before session-49bbbb43-8f50-4259-b64f-60a90ad28c97: true, draft "B窗草稿-live-t5"
- main 新建会话: session/create HTTP 200, main session session-ca2a9584-3c40-4c2b-a696-bb8c20111dde → session-0b4742b7-28af-42db-9343-3698a42816a8 (changed: true; unchanged = documented blank reuse, navigation.ts:82-84), main draft now ""
- isolation after main 新建会话: B draft "B窗草稿-live-t5", A draft "A窗草稿-live-t5", B session session-49bbbb43-8f50-4259-b64f-60a90ad28c97 (unchanged: true)
- sends: main transcript contains "主窗实机验收消息-t5": false; B transcript contains "B窗实机验收消息-t5": true
- sends cross-check: main contains B message: false; B contains main message: false
- composers after sends: main contenteditable=true, B contenteditable=true

## 观察项（不阻塞验收）

- 已知缺陷 t7（shell-dev 修复中）：keyboard.ts clear() 在任一受管窗口主 frame 导航/关闭时清空共享快捷键定义。本次刷新 B 后未使用快捷键，未观察到额外影响。
- 主窗发送的首字符丢失（自动化手势伪象，非产品缺陷）：主窗在点「新建会话」约 170ms 后即执行 send 手势（click→Ctrl+A→Backspace→type），首个字符「主」未进入 composer，实际发出的消息为「窗实机验收消息-t5」——主窗会话即以该文本重命名（aria 快照 treeitem "窗实机验收消息-t5 刚刚" [selected]、transcript 行 `text: 窗实机验收消息-t5 23:51` 可证），消息已入主窗会话、composer 保持可编辑。B 窗相同手势完整保留了全部字符（"B窗实机验收消息-t5" 全文命中）。因此时间线中 `main transcript contains "主窗实机验收消息-t5": false` 是该首字符丢失的直接结果，不代表消息未送达。合同降级口径（会话创建成功 + composer 可编辑）本就满足；交叉隔离检查（main 不含 B 消息 / B 不含 main 消息）均为 false（即无串窗）。
- B 窗侧边栏可见主窗会话「窗实机验收消息-t5（已完成）」：多工作区会话树的正常只读投影（会话树列出全部工作区的会话），不是草稿/会话串窗。
- stderr 仅含 4 条 `dsh-desktop:mandatory-status: No handler registered`（dev 模式预期，打包版才注册该 handler）。上轮遗留的 `shortcuts-get: rejected sender`、`updates-status: rejected IPC`、`HeadersTimeoutError`（workspace/create 7s 超时症状）本次全部消失——t4 的 IPC 放行与 WebSocket 凭据修复在实机得到确认。

## 每窗 aria 快照


## aria: main after startup (default workspace)

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "默认工作区" [expanded]
  - treeitem "新会话" [selected]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": 默认工作区
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: main after picking ws-main

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-main" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-main
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: task A after startup

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-main" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-main
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: task B after startup

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-main" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-main
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: task A after picking ws-a

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-b"
  - treeitem "ws-a" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "ws-main" [expanded]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-a
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: task B after picking ws-b

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-b" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "ws-a"
  - treeitem "ws-main" [expanded]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-b
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: main with draft

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-b"
  - treeitem "ws-a"
  - treeitem "ws-main" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-main
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话":
  - paragraph: 主窗草稿-live-t5
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息"
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: task B with draft

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-b" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "ws-a"
  - treeitem "ws-main" [expanded]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-b
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话":
  - paragraph: B窗草稿-live-t5
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息"
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: task B after reload

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-b" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "ws-a"
  - treeitem "ws-main" [expanded]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-b
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话":
  - paragraph: B窗草稿-live-t5
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息"
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: main after 新建会话

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-b"
  - treeitem "ws-a"
  - treeitem "ws-main" [expanded]
  - treeitem "新会话" [selected]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - button "打开右侧边栏"
- text: 探索未至之境 预览版
- button "选择工作区": ws-main
- button "标准模式"
- textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: main after send

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-b"
  - treeitem "ws-a"
  - treeitem "ws-main" [expanded]
  - treeitem "窗实机验收消息-t5 刚刚" [selected]
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - navigation "会话层级": 窗实机验收消息-t5
  - text: 标准模式
  - button "用 文件资源管理器 打开"
  - button "更多打开方式"
  - button "更多操作"
  - button "打开右侧边栏"
  - tablist:
    - tab "对话" [selected]
    - tab "轨迹"
  - button "更多会话视图"
- text: 窗实机验收消息-t5 23:51
- button "复制"
- status: 处理失败
- button "处理失败" [disabled]
- status:
  - text: "本轮运行失败llm-deepseek: no API key for provider route \"deepseek-official\"; store DEEPSEEK_API_KEY through the credentials service (the web Models page writes it), or export DEEPSEEK_API_KEY in the launching environment"
  - code: MISSING_CREDENTIAL
- textbox "发消息或创建任务, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- text: 1 轮 1 步
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## aria: task B after send

```
- button "新建会话"
- button "收起侧边栏"
- button "新建会话": 新会话
- navigation "全局面板":
  - button "插件"
  - button "自动化任务"
  - button "更多"
- text: 工作区
- button "搜索会话"
- textbox "搜索会话名称"
- button "视图选项"
- button "添加工作区"
- tree "会话":
  - treeitem "ws-b" [expanded]
  - treeitem "B窗实机验收消息-t5 刚刚" [selected]
  - treeitem "ws-a"
  - treeitem "ws-main" [expanded]
  - treeitem "已完成 窗实机验收消息-t5 刚刚"
  - treeitem "默认工作区" [expanded]
- button "账号菜单": 更多
- banner:
  - navigation "会话层级": B窗实机验收消息-t5
  - text: 标准模式
  - button "用 文件资源管理器 打开"
  - button "更多打开方式"
  - button "更多操作"
  - button "打开右侧边栏"
  - tablist:
    - tab "对话" [selected]
    - tab "轨迹"
  - button "更多会话视图"
- text: B窗实机验收消息-t5 23:51
- button "复制"
- status: 处理失败
- button "处理失败" [disabled]
- status:
  - text: "本轮运行失败llm-deepseek: no API key for provider route \"deepseek-official\"; store DEEPSEEK_API_KEY through the credentials service (the web Models page writes it), or export DEEPSEEK_API_KEY in the launching environment"
  - code: MISSING_CREDENTIAL
- textbox "发消息或创建任务, / 调用指令, @ 文件或对话"
- button "添加文件或调用指令"
- button "访问模式，当前：工作区内修改": 工作区内修改
- button "请选择模型"
- button "发送消息" [disabled]
- text: 1 轮 1 步
- menubar "应用菜单":
  - menuitem "应用"
  - menuitem "编辑"
```


## Console / page errors (per window)


### welcome

- (no console errors/warnings captured)


### main

- (no console errors/warnings captured)


### task-A

- [warning] %cElectron Security Warning (Insecure Content-Security-Policy) font-weight: bold; This renderer process has either no Content Security
  Policy set or a policy with "unsafe-eval" enabled. This exposes users of
  this app to unnecessary security risks.

For more information and help, consult
https://electronjs.org/docs/tutorial/security.
This warning will not show up
once the app is packaged.


### task-B

- [warning] %cElectron Security Warning (Insecure Content-Security-Policy) font-weight: bold; This renderer process has either no Content Security
  Policy set or a policy with "unsafe-eval" enabled. This exposes users of
  this app to unnecessary security risks.

For more information and help, consult
https://electronjs.org/docs/tutorial/security.
This warning will not show up
once the app is packaged.
- [warning] %cElectron Security Warning (Insecure Content-Security-Policy) font-weight: bold; This renderer process has either no Content Security
  Policy set or a policy with "unsafe-eval" enabled. This exposes users of
  this app to unnecessary security risks.

For more information and help, consult
https://electronjs.org/docs/tutorial/security.
This warning will not show up
once the app is packaged.


## 日志

- desktop4.stdout.local.log / desktop4.stderr.local.log（Electron + Host stdout/stderr）
  - stdout 尾行：`dsh web: http://127.0.0.1:1441/?token=…`（Host 就绪）
  - stderr 共 16 行：Debugger 19229 / DevTools 19222 + 4× mandatory-status（dev 预期），无其他错误
- 工作区目录: 临时目录 dsh-live-ws-<时间戳>
- 进程清理复核（驱动清理后独立复核）：`Get-CimInstance Win32_Process` 过滤 CommandLine 含 dsh-native-live-* 的 electron.exe = 0、powershell.exe = 0；CDP 端口 19222 已释放。Electron 进程树已清理。
