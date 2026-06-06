---
name: news-collector
description: |
  新闻采集Agent - 智能需求拆解、国内外多源搜索、真实性核验的新闻采集系统。
  功能：将用户需求拆解为搜索关键词 → 调用国内外搜索工具 → 筛选官方报道 → 
  核验真实性 → 输出结构化新闻（标题/时间/摘要/原链接）。
  
  支持中英文双语搜索，覆盖国内外权威媒体源。
triggers:
  - 新闻采集
  - 搜集新闻
  - 新闻搜索
  - 采集新闻
  - 新闻汇总
  - 新闻监控
metadata:
  openclaw:
    emoji: "📰"
---

# 新闻采集Agent (News Collector)

## 功能概述

用户输入一个需求 → Agent拆解关键词（中英文） → 国内外多维度搜索 → 信息筛选与核验 → 结构化输出

### 搜索覆盖范围

| 类型 | 搜索引擎 | 语言 | 说明 |
|------|---------|------|------|
| 国内 | ProSearch（腾讯元宝） | 中文 | 国内新闻源 |
| 国际 | NewsAPI | 英文 | 全球新闻API |
| 国际 | Google新闻 (SerpAPI) | 英文 | Google新闻搜索 |
| 国际 | Bing (SerpAPI) | 英文 | Bing搜索 |
| 国际 | Yandex (SerpAPI) | 英文 | 俄语区补充 |
| 社交 | X/Twitter (Apify) | 中/英 | 社媒爆料，**默认开启**，需 `APIFY_TOKEN`（无则自动跳过），`--no-social` 可关 |
| 社交 | Facebook (Apify) | 中/英 | 社媒帖子，原生日期过滤，**默认开启**，需 `APIFY_TOKEN`，`--no-social` 可关 |
| AI | AI搜索 (Apify: Perplexity/ChatGPT/Gemini) | 中/英 | AI综合答案的**引用源拆成独立条目**进表格参与交叉验证，**默认关闭**，`--ai` 开启，需 `APIFY_TOKEN` + 付费Starter |

### 媒体来源识别

**国内官方媒体**: 新华社、央视、人民日报、中国新闻网等
**国际权威媒体**: Reuters, BBC, CNN, Al Jazeera, France24, DW等

## 核心流程

```
用户输入需求
  ↓
Step 1: 需求拆解 (Decomposition)
  - 提取核心主题词
  - 生成多个搜索关键词组合
  - 确定时间范围要求
  ↓
Step 2: 多维度搜索 (Multi-search)
  - 调用 ProSearch 搜索工具
  - 优先使用 --industry=news 过滤新闻源
  - 根据时间要求添加 --freshness 参数
  ↓
Step 3: 信息筛选 (Filtering)
  - 区分事件发生时间 vs 新闻发布时间
  - 优先保留官方/权威媒体报道
  - 过滤明显不相关结果
  ↓
Step 4: 真实性核验 (Verification)
  - 验证链接可访问性
  - 交叉验证多源报道
  - 排除AI生成/杜撰内容
  ↓
Step 5: 结构化输出 (Output)
  - 标题、事件时间、内容摘要、原链接
  - 来源可信度标注
  - 生成总结报告
```

## 使用方式

### 命令行调用

```bash
# 基础新闻采集（国内源）
node ~/.agents/skills/news-collector/scripts/collector.cjs --query="特斯拉最新动态"

# 国际增强版（支持中英文搜索 + Google/Bing/Yandex）
node ~/.agents/skills/news-collector/scripts/collector-v2.cjs --query="非洲 中国公民" --days=7

# 纯英文搜索（国际源为主）
node ~/.agents/skills/news-collector/scripts/collector-v2.cjs --query="Africa Chinese citizen violence" --days=7

# 社媒搜索（X/Twitter + Facebook）默认开启，只需先 export APIFY_TOKEN（无则自动跳过），按量计费
export APIFY_TOKEN="apify_api_xxx"
node ~/.agents/skills/news-collector/scripts/collector-v2.cjs --query="东南亚 中国公民 诈骗" --days=7
#   --no-social           关闭社媒搜索（或 --social=false）
#   --social-max=20       社媒每个关键词最多抓取条数（免费版上限 20）
#   --social-keywords=3   社媒使用前 N 个（最宽的）关键词，控制成本

# AI 搜索（Perplexity/ChatGPT/Gemini）默认关闭，--ai 开启；引用源拆条进表格参与交叉验证
export APIFY_TOKEN="apify_api_xxx"   # 需付费 Starter，AI 插件按量计费
node ~/.agents/skills/news-collector/scripts/collector-v2.cjs --query="东南亚 中国公民 诈骗" --days=7 --ai
#   --ai-engines=perplexity,chatgpt,gemini  指定 AI 引擎（默认全开）
#   --ai-keywords=2       AI 搜索使用前 N 个关键词（控制成本）

# 指定时间范围
node ~/.agents/skills/news-collector/scripts/collector.cjs --query="AI行业新闻" --days=7

# 指定输出格式
node ~/.agents/skills/news-collector/scripts/collector.cjs --query="新能源汽车政策" --format=json

# 英文搜索（国际源）
node ~/.agents/skills/news-collector/scripts/collector-v2.cjs --query="Africa Chinese citizen violence" --days=7
```

### Agent 工作流

当用户触发新闻采集需求时：

1. **解析需求**：理解用户想要采集什么主题的新闻
2. **拆解关键词**：生成3-5个搜索关键词组合
3. **执行搜索**：对每个关键词调用搜索工具
4. **整合筛选**：合并结果，按规则筛选
5. **核验输出**：验证链接有效性，输出结构化结果

## 输出格式

### 事件汇总表（报告顶部）

每份 Markdown 报告顶部会自动生成一个**事件汇总表**（官媒置顶），便于快速浏览：

| 序号 | 事件标题 | 发生时间 | 事件具体内容 | 原链接 | 是否交叉验证 | 是否真实存在 |
|:---:|:---|:---|:---|:---|:---:|:---:|
| 1 | 缅北边境爆炸致55死含3名中国公民 | 2026-05-31 | 爆炸发生于边境口岸，遇难者含3名中资企业员工… | [打开](...) | ✅ 是 (3源) | ✅ 确信 |
| 2 | 柬埔寨麻将机抓25名中国公民 | 2026-06-03 | 警方突击搜查赌场，带走25名涉案中国籍人员… | [打开](...) | ⚠️ 单源 | ⚠️ 待验证 |

- **时间筛选（核心）**：以**事件发生时间**为准，只保留落在用户指定范围内（`from ≤ 发生时间 ≤ to`，双边界）的事件；发布新但事件本身超出范围的会被剔除。
- **是否交叉验证**：事件级去重后，多个独立来源报道同一事件标 `✅ 是 (N源)`，仅一处标 `⚠️ 单源`。
- **是否真实存在（✅确信）**：同时满足 4 条——①链接可访问 ②发布+发生时间均在范围内 ③≥2来源 ④与搜索意图一致；链接打不开记 `❌ 存疑`，部分满足记 `⚠️ 待验证`。
- **事件级去重**：默认开启，用文本相似度(trigram Jaccard)合并多账号转发的同一事件，保留可信度最高的版本。`--no-event-dedup` 可关闭。

> ⚠️ 已知限制："与意图一致"为关键词命中度软判定。事件时间提取支持中/英文日期，但部分无明确日期的报道会回退到发布时间（详情列表会标注"未从正文提取到"）。

### Markdown 报告格式

```markdown
# 新闻采集报告: [主题]

**采集时间**: 2026-05-29 20:30:00
**关键词**: keyword1, keyword2, keyword3
**时间范围**: 2026-05-22 ~ 2026-05-29

---

## 新闻列表

### 1. [新闻标题](原始链接)
- **事件时间**: 2026-05-28 (区分于发布时间 2026-05-29)
- **来源**: 新华社 (官方媒体) ⭐
- **摘要**: 新闻内容摘要...
- **可信度**: ✅ 已核验

### 2. [新闻标题](原始链接)
- **事件时间**: 2026-05-27
- **来源**: 某财经网 (自媒体)
- **摘要**: 新闻内容摘要...
- **可信度**: ⚠️ 单一来源，建议交叉验证

---

## 总结

[对采集到的新闻进行综合分析总结]
```

### JSON 格式

```json
{
  "topic": "主题",
  "collect_time": "2026-05-29T20:30:00+08:00",
  "keywords": ["keyword1", "keyword2"],
  "time_range": {"from": "2026-05-22", "to": "2026-05-29"},
  "news": [
    {
      "title": "新闻标题",
      "url": "https://example.com/news/123",
      "event_time": "2026-05-28",
      "publish_time": "2026-05-29",
      "source": "新华社",
      "source_type": "official",
      "summary": "摘要内容",
      "verified": true
    }
  ],
  "summary": "综合分析"
}
```

## 可信度标注规则

| 标识 | 含义 | 条件 |
|------|------|------|
| ⭐ 官方 | 官方/权威媒体 | 新华社、央视、人民日报、政府网站等 |
| ✅ 已核验 | 多源交叉验证 | 2个以上独立来源报道同一事件 |
| ⚠️ 待验证 | 单一来源 | 仅1个来源报道，或来源为自媒体 |
| 📱 社交 | 社交媒体爆料 | 来自 X/Twitter 等社媒，未经核实，仅作线索 |
| ❌ 存疑 | 可能不实 | 链接不可访问、内容异常、与其他来源矛盾 |

## 官方媒体白名单

- 新华社 / Xinhua
- 人民日报 / People's Daily
- 中央电视台 / CCTV
- 中国新闻网 / Chinanews
- 中国政府网 / gov.cn
- 各部委官方网站
- 省级以上地方官方媒体

## 注意事项

1. **时间区分**：必须区分事件发生时间和新闻发布时间
2. **链接验证**：每个链接必须可访问，返回404的标记为❌
3. **去重处理**：同一事件的多个报道只保留最权威的一条
4. **时效性**：优先采集最近7天内的新闻，特殊需求可调整
5. **语言匹配**：根据用户需求选择中文/英文搜索

## 安装与配置

### 安装步骤

1. **复制 zip 包**到目标机器的 `~/Downloads/` 目录
2. **解压安装**（两种方式二选一）：

```bash
# 方式A：使用 SkillHub CLI
openclaw skills install /Users/honor.pei/Downloads/news-collector-skill.zip

# 方式B：手动解压
mkdir -p ~/.agents/skills/
cd ~/.agents/skills/
unzip ~/Downloads/news-collector-skill.zip
```

安装完成后技能位于：`~/.agents/skills/news-collector/`

### 依赖配置

collector-v2.cjs 支持多种搜索源，开箱即用程度如下：

| 搜索源 | 配置文件 | 开箱即用 | 说明 |
|--------|---------|---------|------|
| 国内 ProSearch | 无需配置 | ✅ | 内置在 QClaw online-search skill 中，随 QClaw 安装自带 |
| NewsAPI | 需配置密钥 | ⚠️ | 需注册 https://newsapi.org 获取免费 API Key |
| SerpAPI (Google/Bing/Yandex) | 需配置密钥 | ⚠️ | 需注册 https://serpapi.com 获取 API Key |
| Apify 社媒(X+Facebook) | 需环境变量 | ⚠️ | 需 `export APIFY_TOKEN`；**默认开启**，`--no-social` 关闭 |
| Apify AI搜索(Perplexity/ChatGPT/Gemini) | 需环境变量+付费 | ⚠️ | 需 `export APIFY_TOKEN` + **付费 Starter($29/月)**；默认关闭，`--ai` 开启。引用源拆条进表格参与交叉验证 |

#### 配置 Apify Token（社媒搜索）

社媒搜索通过环境变量读取 Token（**不写进代码**）：
```bash
export APIFY_TOKEN="apify_api_xxxxxxxx"
```
默认使用免费版可用的 danek 系列 actor：
- X/Twitter：`danek/twitter-scraper-ppr`（免费用户单次上限 **20** 条/关键词）
- Facebook：`danek/facebook-search-ppr`（免费用户单次上限 **5** 条/关键词，支持原生日期过滤）

未设置 Token 时社媒环节会自动跳过，不影响其他搜索源。社媒内容统一标记 `📱 社交`（低可信，需人工核实）。

#### 配置 NewsAPI 密钥

在 `scripts/collector-v2.cjs` 文件顶部找到：
```javascript
const NEWS_API_KEY = '60530c64ed834d84b48b2cf84eb3cc6c'; // NewsAPI密钥
```
替换为你的密钥。

#### 配置 SerpAPI 密钥

在 `scripts/collector-v2.cjs` 文件顶部找到：
```javascript
const SERP_API_KEY = 'b1afe84dc36b6eaf8dd52b161d37cbff76199ba74b931ec811f0ef629dc1bcf9'; // SerpAPI密钥
```
替换为你的密钥。

> ⚠️ 以上密钥为演示密钥，建议注册自己的免费密钥（NewsAPI 免费额度1000请求/天，SerpAPI 试用额度有限）。

## 依赖

- Node.js 18+
- ProSearch 搜索工具 (通过 online-search skill)
- curl (用于链接验证)
