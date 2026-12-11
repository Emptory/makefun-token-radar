# Token Radar v3 迭代任务（向高分提交学习）

## 背景
当前 radar-2 已提交（judge 分待出）。竞品分析显示前 10 名的共同特征是
"估值 + 发币概率 + 统计验证"三件套（详见 ../COMPETITIVE_ANALYSIS.md）。
本次迭代目标：把 radar-2 升级为 radar-3，补上 odds 模型和验证外壳。

## 数据基础（snapshot.json，只读）
- 758 个协议：~400 个已发币（有 mcap_usd/gecko_id/symbol），~358 个未发币
- 每个协议 10 个字段：slug, name, category, chains, tvl_usd, change_7d,
  mcap_usd, listed_at, gecko_id, symbol
- watchlist：40 个未发币且 TVL >= $50M 的协议

## 任务（按优先级）

### P0：Token odds 模型（lib/model.ts 新增）
用已发币协议做参照集，给每个未发币协议估"未来 12 个月发币概率"：
1. 把协议按 (category, TVL 十分位) 分组建参照
2. 对每个参照组，统计"像它这样的协议中，有多少最终发了币"
   （注意：快照是单一时间点的静态数据，没有历史发币事件。
   合理的代理：同组已发币协议的占比 + TVL/年龄特征做 logistic 风格的评分。
   必须在代码注释和仪表盘里诚实说明这是"参照推断"而非历史回测）
3. 输出 token_odds（0-1）和 confidence（高/中/低）
4. 报告模型质量：用留出法（比如按 slug 哈希分 80/20）算 AUC 和 Brier score，
   数字写在 cover 和模型面板上

### P1：验证外壳
- 估值模型的每个因子（锚、动量、休眠、链）各做一次 leave-one-out 或 80/20 留出测试：
  用已发币协议验证"模型估的 implied vs 真实 mcap"的秩相关（Spearman）
- 结果（相关系数、样本数）显示在模型面板
- Bootstrap：对 board 前 20 名做 200 次重抽样，给排名的 80% 区间

### P2：Farm verdicts
- 每行加 verdict 字段：farm / watch / skip
  （依据：implied value、odds、farm 成本——小协议成本高收益低则 skip）
- 加 net_per_hour_usd 估算（implied × odds / 预计占用小时）

### P3：Evidence-first cover（仪表盘改造）
- 首屏（board 上方）加"证据区"：
  - 模型公式（已有，保留）
  - 验证结果：Spearman 相关、AUC、Brier（新增）
  - 完整性条："758 protocols accounted: 400 launched / 358 pre-token"
- board 表格加 odds 列和 verdict 列（可排序）
- 详情抽屉加 odds 分解和 verdict 理由

### P4：保持合规
- board.json 仍 >=100 行、覆盖全部 watchlist、rank 1..N、价值递减
- 新增字段（token_odds, verdict, net_per_hour）放 rows 的 extra keys（规则允许）
- farm_steps 保持 3-12 步、每步 20-600 字符
- 仪表盘源码总量 <64KB（dossier 限制，当前约 50KB，注意别超）
- 无网络请求

## 验证
1. MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json 跑通
2. board.json 合规检查（行数、覆盖、排名、价值递减、farm_steps）
3. 仪表盘在浏览器里功能正常（排序/筛选/搜索/详情/odds 列）
4. git commit（作者 Emptory <Emptory@users.noreply.github.com>），不 push

## 禁止
- 不要硬编码协议名单
- 不要伪造验证数字：AUC/Brier/Spearman 必须真算出来
- 不要修改 ../token-radar-01-kit/
- 不要联网