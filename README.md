# DSH 独立任务窗口

这个 Windows 源码补丁为 DeepSeek Harness 桌面端增加「新建任务窗口」。多个窗口共用一个 DSH Host，各自选择工作区和会话。空白草稿按窗口保留，刷新后可恢复当前会话。

## 安装

补丁基于 DeepSeek Harness `0.2.1-rc.5`（提交 `cc6d135b88`）。请使用该提交的干净源码检出，以 Node.js 22.19 或更新的 22.x、或 Node.js 24 以上版本和 pnpm 11.28.5 构建桌面端。已安装的桌面包需要换成从补丁源码构建的版本才能使用此功能。

把 `dsh-task-windows` 和 `deepseek-harness` 放在同一级目录，从 `deepseek-harness` 根目录执行以下命令。若交付包在其他位置，替换 `Resolve-Path` 中的路径。

```powershell
$releaseDir = (Resolve-Path '..\dsh-task-windows').Path
$patchPath = Join-Path $releaseDir 'desktop-source.patch'
git apply --check $patchPath
if ($LASTEXITCODE -ne 0) { throw '补丁检查失败，请核对源码基线和工作树状态。' }
git apply $patchPath
if ($LASTEXITCODE -ne 0) { throw '应用补丁失败。' }
pnpm install
pnpm run dev:desktop
```

`dev:desktop` 会构建工作区和桌面壳，再从源码启动。首次运行还要下载并准备锁定的桌面运行时，完成后才会出现应用窗口。已有完整补丁构建产物时可使用 `pnpm run start:desktop`。启动后从「应用 → 新建任务窗口」开窗。

## 验收

2026 年 12 月 3 日，在 Windows 真实桌面壳和 Electron 43.0.0 上，主窗连开两个任务窗口，三个窗口各自创建工作区并获得 HTTP 200（398–542 ms）。B 窗刷新后恢复原会话与草稿，主窗随后新建会话，B 窗仍保留自己的草稿。

实机自动化经 preload IPC 调用与 Win32 原生菜单共用的 `openTaskWindow()`。环境无 API key，发送环节按会话创建成功、输入框可编辑验收。并行流式输出和停止单窗任务来自较早的模拟模型联调。原始实机证据见[实机验收记录](live-acceptance.md)，对当前补丁的独立检出复核见[设计与实验](设计与实验.md#独立检出复核)。

## 复现

在已应用补丁并安装依赖的 DSH 源码根目录执行 `pnpm run build:artifacts`。把本仓库 `prototype/` 下的文件复制到该源码树的 `.artifacts/task-window-exploration/`，保留 `native/` 子目录。以下命令都从 DSH 源码根目录运行。

### 浏览器与 Electron 联调

```powershell
$env:DSH_SNAPSHOT = 'replay'
pnpm exec vitest run --config .artifacts/task-window-exploration/vitest.config.ts .artifacts/task-window-exploration/web.e2e.ts --maxWorkers=1
```

如需在 Electron 中运行双窗用例，先把 `DSH_WINDOW_ELECTRON` 设为解包后的 Electron 43.0.0 开发版 `electron.exe` 路径，再执行上面的 Vitest 命令并加上 `-t '两个弹出页'`。模型输出由本地模拟器提供。

### Win32 原生窗口探针

```powershell
& ./.artifacts/task-window-exploration/native/run.ps1 -ElectronPath 'C:\path\to\electron.exe'
```

用 Electron 43.0.0 开发版运行时，探针会验证独立窗口句柄、焦点和草稿输入，结果写入脚本旁的 `result.json`。提供本地 ZIP 时可改用 `-ElectronArchive`。

### Web 启动冒烟

使用 PowerShell 7。在已构建的 DSH 源码根目录打开一个终端，为本次验证创建独立的 Harness home，再以系统分配的端口启动 Web。启动日志包含临时登录链接，请留在本地。

```powershell
$env:DSH_HOME = Join-Path ([System.IO.Path]::GetTempPath()) ('dsh-window-web-' + [guid]::NewGuid().ToString('N'))
pnpm dsh web --patch apps/web/tests/pin-browse-picker.overlay.yml --host 127.0.0.1 --port 0 --no-open > .artifacts/task-window-exploration/live-host.local.log
```

日志出现启动地址后，在另一个终端从同一源码根目录运行探针。它登录本地 Host，并确认两个同源页面都成功获取会话列表。结束后在第一个终端按 Ctrl+C 停止 Host。

```powershell
node .artifacts/task-window-exploration/live-smoke.cjs
```

## 文件用途

| 文件 | 用途 |
| --- | --- |
| [`desktop-source.patch`](desktop-source.patch) | Windows 桌面开窗、窗口级会话选择和 Host 空白会话归属。 |
| `package.json`、`client.js`、`index.js`、`cordis.patch.yml` | 配套插件原型。检测到桌面壳的 `dshTaskWindows.open()` 后，在输入区展示开窗按钮。 |
| `prototype/web.e2e.ts`、`prototype/vitest.config.ts`、`prototype/hosted-electron.cjs` | 浏览器与 Electron 联调，复现共享草稿问题并验证双窗隔离。 |
| `prototype/native/` | Windows 原生窗口探针。 |
| `prototype/desktop-live.cjs`、`prototype/live-smoke.cjs` | 原实验的桌面与 Web 冒烟脚本。桌面脚本连接本机 CDP 端口 `19222`，准备工作区时另需 `desktop4.stdout.local.log`。Web 脚本读取 `live-host.local.log` 中最近一次本地启动地址。这些日志由各自的本地启动环境生成。 |
| [`live-acceptance.md`](live-acceptance.md)、[`设计与实验.md`](设计与实验.md) | 真实桌面验收、设计演进和实验记录。 |

## 当前范围

- 同源 Web 页面用于实验验证。产品侧的多窗口入口在桌面壳提供。
- 会话选择按窗口保存。同一窗口刷新后继续使用原有选择，关闭后从菜单创建的是新窗口。
- 任务窗口的加载失败诊断、麦克风支持，以及 `productPage` 判定与应用 scheme 常量的统一留待后续。
