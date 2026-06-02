# 🗞️ QClaw News Collector

QClaw 新闻采集 Agent — 智能关键词拆解 + 国内外多源搜索 + 真实性核验。

## 功能

- **智能关键词拆解**：自动将需求拆解为中、英、本地语言（斯瓦希里语/法语/阿拉伯语等）关键词
- **多源搜索**：国内 ProSearch + 国际 NewsAPI / Google 新闻 / Bing / Yandex
- **真实性核验**：区分事件时间与发布时间、多源交叉验证、链接可访问性检测
- **结构化输出**：Markdown / JSON 报告，含可信度标注

## 目录结构

```
news-collector/
├── SKILL.md                          ← QClaw 技能定义
├── references/
│   ├── workflow.md                   ← 工作流文档
│   └── international-setup.md        ← 国际搜索配置指南
└── scripts/
    ├── collector.cjs                 ← 基础版（国内源）
    ├── collector-v2.cjs              ← 增强版（国内外，含关键词Agent）
    ├── collector-intl.cjs            ← 纯国际版
    ├── keyword-agent.cjs              ← 关键词拆解Agent
    └── search-intl.cjs               ← 国际搜索模块
```

## 快速开始

```bash
# 基础版（国内源）
node collector.cjs --query="特斯拉最新动态"

# 国际增强版（国内外，7天内）
node collector-v2.cjs --query="非洲 中国公民 暴力" --days=7

# 英文搜索
node collector-v2.cjs --query="China citizen Africa violence" --days=7
```

## API 密钥配置

`collector-v2.cjs` 需要以下密钥（在文件顶部配置）：

| 搜索源 | 密钥地址 | 免费额度 |
|--------|---------|---------|
| NewsAPI | <https://newsapi.org> | 1000次/天 |
| SerpAPI | <https://serpapi.com> | 试用额度 |

> 国内 ProSearch 无需额外配置，随 QClaw 安装自带。

## 安装到 QClaw

```bash
# 下载 zip 包后安装
openclaw skills install ~/Downloads/news-collector-skill.zip

# 或手动解压
mkdir -p ~/.agents/skills/
unzip ~/Downloads/news-collector-skill.zip -d ~/.agents/skills/
```

详细安装说明见 [SKILL.md](./SKILL.md)。

## License

MIT
