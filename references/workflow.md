# 新闻采集Agent工作流

## 触发条件

当用户表达以下意图时触发：
- "采集新闻"
- "搜索新闻"
- "新闻汇总"
- "帮我搜集关于...的新闻"
- "监控...的新闻"
- "最近有什么关于...的新闻"

## 执行流程

### Step 1: 理解需求

分析用户输入，提取：
- **主题**：用户关注的核心话题
- **时间范围**：是否有明确的时间要求（默认最近7天）
- **输出格式**：是否需要特定格式（默认Markdown）

### Step 2: 调用采集脚本

```bash
node ~/.agents/skills/news-collector/scripts/collector.cjs \
  --query="用户主题" \
  --days=7 \
  --format=markdown
```

### Step 3: 后处理（可选）

根据用户需求进行额外处理：
- 翻译成其他语言
- 提取关键信息生成摘要
- 按时间线整理
- 对比分析不同来源

### Step 4: 输出结果

将采集结果呈现给用户，包含：
- 新闻列表（标题、时间、摘要、链接）
- 可信度标注
- 来源统计
- 总结分析

## 交互示例

### 示例1: 基础新闻采集

**用户**: "帮我搜集最近关于人工智能的新闻"

**Agent执行**:
```bash
node ~/.agents/skills/news-collector/scripts/collector.cjs \
  --query="人工智能" \
  --days=7 \
  --format=markdown
```

**输出**: 结构化新闻报告

### 示例2: 特定主题监控

**用户**: "监控特斯拉最近一周的动态"

**Agent执行**:
```bash
node ~/.agents/skills/news-collector/scripts/collector.cjs \
  --query="特斯拉" \
  --days=7 \
  --format=markdown
```

### 示例3: JSON格式输出（供程序使用）

**用户**: "采集新能源汽车政策新闻，输出JSON格式"

**Agent执行**:
```bash
node ~/.agents/skills/news-collector/scripts/collector.cjs \
  --query="新能源汽车政策" \
  --days=30 \
  --format=json
```

## 错误处理

| 错误场景 | 处理方式 |
|---------|---------|
| 搜索超时 | 重试1次，仍失败则告知用户 |
| 无结果 | 建议用户放宽关键词或时间范围 |
| 链接大量失效 | 标记并提示用户网络环境可能影响 |
| 脚本不存在 | 检查技能安装状态 |

## 注意事项

1. 每次采集建议最多4个关键词，避免请求过多
2. 默认时间范围为7天，用户未指定时使用
3. 输出必须包含原始链接，方便用户验证
4. 对不可访问的链接要明确标注
