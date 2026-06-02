# 国际搜索配置指南

## 问题背景

当前新闻采集Agent主要依赖国内搜索源（ProSearch/腾讯元宝），缺少国际权威媒体的报道。为了获取更全面的新闻视角，需要增加国际搜索引擎支持。

## 解决方案

### 方案一：使用 multi-search-engine 技能（推荐）

已有 `multi-search-engine` 技能支持17个搜索引擎（9个国际引擎）：

**国际引擎列表：**
- Google
- Google HK
- Bing International
- DuckDuckGo
- Yahoo
- Startpage
- Brave
- Ecosia
- Qwant

**使用方法：**

1. 确保已安装 multi-search-engine 技能
2. 在采集脚本中调用 web_fetch 工具获取国际搜索结果
3. 解析HTML提取新闻标题和链接

**示例代码：**
```javascript
// 使用 web_fetch 获取 Google 搜索结果
const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(keyword)}&tbm=nws&tbs=qdr:w`;
const response = await web_fetch({ url: searchUrl });
// 解析 response 提取新闻
```

### 方案二：使用浏览器自动化

使用 Puppeteer 或 Playwright 模拟浏览器访问国际搜索引擎：

**优点：**
- 可以执行JavaScript，获取动态内容
- 可以绕过部分反爬虫机制
- 支持更复杂的交互

**缺点：**
- 需要安装额外依赖
- 执行速度较慢
- 资源占用较高

**安装方法：**
```bash
npm install puppeteer
```

**示例代码：**
```javascript
const puppeteer = require('puppeteer');

async function searchGoogle(keyword) {
  const browser = await puppeteer.launch();
  const page = await browser.newPage();
  
  await page.goto(`https://www.google.com/search?q=${encodeURIComponent(keyword)}&tbm=nws`);
  
  const results = await page.evaluate(() => {
    // 提取搜索结果
    const items = document.querySelectorAll('div.g');
    return Array.from(items).map(item => ({
      title: item.querySelector('h3')?.textContent,
      url: item.querySelector('a')?.href
    }));
  });
  
  await browser.close();
  return results;
}
```

### 方案三：使用搜索API

使用付费搜索API获取结构化结果：

**可选API：**
- SerpAPI (Google搜索结果)
- Bing Search API
- DuckDuckGo API
- NewsAPI (新闻专用)

**优点：**
- 返回结构化数据，无需解析HTML
- 稳定性高
- 有免费额度

**缺点：**
- 需要API密钥
- 有调用限制
- 部分服务收费

**示例代码（NewsAPI）：**
```javascript
const apiKey = 'YOUR_API_KEY';
const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(keyword)}&apiKey=${apiKey}`;

const response = await fetch(url);
const data = await response.json();
// data.articles 包含新闻列表
```

## 当前实现状态

### 已完成功能 ✅

1. **国内搜索**：集成 ProSearch，支持中文新闻搜索
2. **关键词生成**：自动生成中英文双语关键词
3. **来源识别**：区分国内/国际媒体，标注可信度
4. **链接验证**：验证URL可访问性
5. **去重处理**：基于URL去重

### 待完成功能 ⏳

1. **国际搜索集成**：
   - [ ] 集成 web_fetch 工具获取国际搜索结果
   - [ ] 解析 Google/Bing/DuckDuckGo 搜索结果HTML
   - [ ] 处理国际媒体的时间格式和编码

2. **增强功能**：
   - [ ] 支持更多语言（法语、阿拉伯语等非洲官方语言）
   - [ ] 添加翻译功能，将国际新闻翻译为中文
   - [ ] 支持RSS订阅源获取

## 使用建议

### 对于普通用户

使用当前版本（collector-v2.cjs）即可满足大部分需求：
- 自动中英文关键词转换
- 国内搜索结果已覆盖主要中文新闻源
- 国际来源识别已配置权威媒体白名单

### 对于高级用户

如需完整国际搜索功能，建议：
1. 配置 SerpAPI 或 NewsAPI 密钥
2. 修改 collector-v2.cjs 添加API调用
3. 或使用浏览器自动化方案

### 示例：配置 NewsAPI

1. 注册 NewsAPI 账号获取API密钥：https://newsapi.org/
2. 在 collector-v2.cjs 中添加：

```javascript
async function searchNewsAPI(keyword, options = {}) {
  const apiKey = process.env.NEWS_API_KEY;
  const from = options.from || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  
  const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(keyword)}&from=${from}&sortBy=publishedAt&apiKey=${apiKey}`;
  
  const response = await fetch(url);
  const data = await response.json();
  
  return data.articles.map(article => ({
    title: article.title,
    url: article.url,
    site: article.source.name,
    passage: article.description,
    date: article.publishedAt,
    searchSource: '国际-NewsAPI'
  }));
}
```

## 注意事项

1. **遵守robots.txt**：爬取网站时遵守网站的爬虫协议
2. **请求频率**：避免频繁请求，建议添加延迟
3. **版权问题**：尊重新闻内容的版权，仅采集标题和摘要
4. **数据隐私**：不要采集用户个人信息

## 参考资源

- [multi-search-engine 技能文档](~/.qclaw/skills/multi-search-engine/SKILL.md)
- [NewsAPI 文档](https://newsapi.org/docs)
- [SerpAPI 文档](https://serpapi.com/)
- [Puppeteer 文档](https://pptr.dev/)
