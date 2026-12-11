# Token Launch Radar 改进任务（make.fun token-radar-01 参赛）

## 背景
你在参加 make.fun 的 "Build the best token launch radar" 悬赏（$1,325 奖池，前 10 名分享）。
当前目录是一个已跑通的 starter 基线（Node 22+，TypeScript，标准库）。
完整规则在 ../token-radar-01-kit/RULES.txt（关键部分摘要见下）。

**重要**：原封不动的 starter 会被拒收（duplicate_snapshot 检查），必须实质性改进。

## 评委标准（按重要性排序，摘自 RULES.txt）
1. **A working radar**：board 覆盖 watchlist 全部 40 个协议，按 implied value 排名，截图和代码一致
2. **The value model**：implied value 必须从快照自身数据推导（TVL、7日增长、无代币运行时长），不能用硬编码名单；要能区分已发币和未发币协议
3. **Farm plans**：每个协议的计划要有具体步骤、成本、时间，不要口号
4. **The dashboard as a page**：可排序、可筛选、一目了然、每个协议有详情视图
5. **It looks made**：精选配色、一致间距、可读字体，不是框架堆砌

## 你的任务

### 1. 改进估值模型（lib/model.ts）
当前模型：`implied = tvl * 0.25 * growthMult * maturityMult`，太单薄。改进为：

**a) 市场锚定估值**：快照里有 758 个协议，其中 ~400 个已发币（有 mcap_usd）。
计算同类别（category）已发币协议的 `mcap/tvl` 比率中位数，作为该类别的"发射倍数锚"。
无代币协议的 implied value = tvl × 类别锚倍数 × 调整因子。
如果某类别已发币协议太少（<5 个），用全局中位数。

**b) 动量与空窗期因子**：
- 7 日增长：正增长加分（动量），但要 cap 在合理范围
- 协议年龄（listed_at 到 as_of）：越久无代币 = 越可能是"永远不发"或"正在憋大招"，
  用非线性因子（比如年龄越大，因子先升后降，峰值在 1-2 年）
- 链数量：多链协议加分（更成熟）

**c) 模型必须在仪表盘上清楚说明**（评委要看到公式和理由）

### 2. 改进 Farm 计划（lib/model.ts 的 farmSteps）
当前是 6 步模板。改进：
- 按类别给更具体的动作（借贷协议：supply + borrow + 保持仓位 N 天；
  DEX：LP + 单边提供 + 领取手续费；Bridge：跨桥 + 使用）
- 每步必须有：具体金额（从 TVL 推导）、预计 gas 成本、预计耗时
- 加一步"监控与退出"：什么时候撤、看什么指标
- 步骤数量 5-8 步，每步 20-600 字符（gate 要求）

### 3. 改进仪表盘（dashboard/）
当前是基础页面。改进为：
- **排序**：按 implied value / TVL / 增长 / 年龄 排序（点击表头）
- **筛选**：按类别（category）、链（chains）筛选
- **搜索**：按名称/slug 搜索
- **详情视图**：点击协议行展开详情（估值分解、farm 计划全文、模型参数）
- **Live token 视图**：单独展示已发币协议（市场真实 mcap），与 pre-token board 区分
- **模型说明区**：展示估值公式和锚倍数表
- 视觉：深色主题、精选配色（比如深蓝底 + 琥珀色强调）、等宽数字、清晰层级
- **禁止任何网络请求**（gate 检查 http/https）；数据全部内联在 data.js

### 4. 截图（screenshots/）
需要 3 张 PNG（board 总览、某协议详情、筛选后视图），
长边 <=1440、短边 >=800 像素、每张 300-350KB。
用无头浏览器截图（如果有 chromium/puppeteer），或者用 Node  canvas 方案。
如果截图工具不可用，报告给 entrant 处理（这是唯一可以求助的点）。

### 5. 验证
- `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json` 必须跑通
- 输出检查：board.json 行数 >=100、覆盖全部 watchlist、farm_steps 合规
- dashboard 源码 <64KB（dossier 限制）

### 6. 提交准备
- git commit（作者 Emptory <Emptory@users.noreply.github.com>）
- 不要 push（entrant 会处理推送）

## 技术约束
- Node 22+，仅标准库（无 npm 依赖）
- TypeScript 直接跑（node main.ts，Node 24 原生支持类型剥离）
- 数据文件：snapshot.json（当前目录，758 协议，40 watchlist）
- 输出目录：/output（本地用 MAKEFUN_OUTPUT_DIR=out）

## 禁止
- 不要联网
- 不要修改 ../token-radar-01-kit/ 下的任何文件
- 不要硬编码协议名单做特殊处理（评委明确禁止）
- 不要伪造截图或数据