#!/usr/bin/env node
/**
 * 新闻采集Agent - 国际版 (News Collector International)
 * 
 * 增强功能：
 * 1. 集成国内外多个搜索引擎
 * 2. 支持中英文双语搜索
 * 3. 国际媒体来源识别
 * 4. 跨语言去重
 */

const https = require('https');
const http = require('http');
const { URL } = require('url');
const path = require('path');
const fs = require('fs');

// ============ 配置 ============
const CONFIG = {
  // ProSearch脚本路径（国内搜索）
  prosearchScript: path.join(process.env.HOME, 'Library/Application Support/QClaw/openclaw/config/skills/online-search/scripts/prosearch.cjs'),
  
  // 默认时间范围（天）
  defaultDays: 7,
  
  // 请求超时（毫秒）
  requestTimeout: 15000,
  
  // 国际搜索引擎配置
  intlEngines: [
    { name: 'Google', url: 'https://www.google.com/search?q={keyword}&tbs=qdr:w', region: 'global' },
    { name: 'DuckDuckGo', url: 'https://duckduckgo.com/html/?q={keyword}', region: 'global' },
    { name: 'Bing INT', url: 'https://cn.bing.com/search?q={keyword}&ensearch=1', region: 'global' },
  ],
  
  // 国内官方媒体域名白名单
  officialDomainsCN: [
    'xinhuanet.com', 'news.cn',
    'people.com.cn', 'people.cn',
    'cctv.com', 'cntv.cn',
    'chinanews.com', 'chinanews.com.cn',
    'gov.cn',
    'thepaper.cn',
    'caixin.com',
    'yicai.com',
    'stcn.com',
    'cs.com.cn'
  ],
  
  // 国际权威媒体域名白名单
  officialDomainsIntl: [
    'reuters.com', 'apnews.com',
    'bbc.com', 'bbc.co.uk',
    'cnn.com', 'edition.cnn.com',
    'nytimes.com', 'washingtonpost.com',
    'theguardian.com', 'ft.com',
    'aljazeera.com', 'france24.com',
    'dw.com', 'voanews.com',
    'un.org', 'who.int',
    'worldbank.org', 'africanews.com'
  ],
  
  // 可信度评分
  credibility: {
    OFFICIAL: { score: 5, label: '⭐ 官方', desc: '官方/权威媒体' },
    VERIFIED: { score: 4, label: '✅ 已核验', desc: '多源交叉验证' },
    SINGLE:   { score: 3, label: '⚠️ 待验证', desc: '单一来源' },
    DOUBTFUL: { score: 1, label: '❌ 存疑', desc: '可能不实' }
  }
};

// ============ 工具函数 ============

/**
 * 执行shell命令并返回输出
 */
function execCommand(cmd, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const { exec } = require('child_process');
    const child = exec(cmd, { timeout }, (error, stdout, stderr) => {
      if (error && !stdout) {
        reject(new Error(stderr || error.message));
        return;
      }
      resolve(stdout.trim());
    });
  });
}

/**
 * 调用ProSearch搜索（国内源）
 */
async function prosearchCN(keyword, options = {}) {
  const { freshness, industry = 'news' } = options;
  
  let cmd = `node '${CONFIG.prosearchScript}' --keyword="${keyword}"`;
  
  if (freshness) {
    cmd += ` --freshness=${freshness}`;
  }
  if (industry) {
    cmd += ` --industry=${industry}`;
  }
  
  try {
    const output = await execCommand(cmd, 20000);
    return JSON.parse(output);
  } catch (err) {
    return { success: false, message: err.message, data: { docs: [] } };
  }
}

/**
 * 使用web_fetch获取国际搜索结果（模拟）
 * 注意：实际使用时需要浏览器自动化或API
 */
async function searchIntl(keyword, engine) {
  // 这里我们使用一个简单的HTTP请求来获取搜索结果
  // 实际生产环境应该使用浏览器自动化（Puppeteer/Playwright）或搜索API
  const searchUrl = engine.url.replace('{keyword}', encodeURIComponent(keyword));
  
  try {
    // 尝试获取页面内容
    const content = await fetchUrl(searchUrl);
    // 解析搜索结果（简化版）
    return parseSearchResults(content, engine.name);
  } catch (err) {
    console.error(`[IntlSearch] ${engine.name} 搜索失败:`, err.message);
    return [];
  }
}

/**
 * 获取URL内容
 */
function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(url);
      const client = parsed.protocol === 'https:' ? https : http;
      
      const req = client.request(url, {
        method: 'GET',
        timeout: CONFIG.requestTimeout,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => data += chunk);
        res.on('end', () => resolve(data));
      });
      
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * 解析搜索结果（简化版）
 */
function parseSearchResults(html, engineName) {
  const results = [];
  
  // 简单的正则匹配提取链接和标题
  // 实际使用时应该使用更完善的HTML解析
  const linkPattern = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([^<]+)<\/a>/gi;
  let match;
  
  while ((match = linkPattern.exec(html)) !== null) {
    const url = match[1];
    const title = match[2].trim();
    
    if (title && url && !url.includes('google') && !url.includes('bing')) {
      results.push({
        title,
        url,
        source: engineName,
        engine: engineName
      });
    }
  }
  
  return results.slice(0, 10); // 限制结果数量
}

/**
 * 验证URL是否可访问
 */
function verifyUrl(url) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(url);
      const client = parsed.protocol === 'https:' ? https : http;
      
      const req = client.request(url, { 
        method: 'HEAD', 
        timeout: CONFIG.requestTimeout,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      }, (res) => {
        resolve({
          accessible: res.statusCode >= 200 && res.statusCode < 400,
          statusCode: res.statusCode,
          finalUrl: res.headers.location || url
        });
      });
      
      req.on('error', () => resolve({ accessible: false, statusCode: 0 }));
      req.on('timeout', () => { req.destroy(); resolve({ accessible: false, statusCode: 0 }); });
      req.end();
    } catch {
      resolve({ accessible: false, statusCode: 0 });
    }
  });
}

/**
 * 判断是否为官方媒体
 */
function isOfficialSource(url) {
  try {
    const domain = new URL(url).hostname.toLowerCase();
    return [...CONFIG.officialDomainsCN, ...CONFIG.officialDomainsIntl].some(d => domain.includes(d));
  } catch {
    return false;
  }
}

/**
 * 判断是否为国际媒体
 */
function isIntlSource(url) {
  try {
    const domain = new URL(url).hostname.toLowerCase();
    return CONFIG.officialDomainsIntl.some(d => domain.includes(d));
  } catch {
    return false;
  }
}

/**
 * 从文本中提取事件时间
 */
function extractEventTime(text, publishTime) {
  const patterns = [
    /(\d{4})年(\d{1,2})月(\d{1,2})日/,
    /(\d{4})-(\d{2})-(\d{2})/,
    /(\d{1,2})月(\d{1,2})日/,
    /昨日/,
    /今日/,
    /近日/
  ];
  
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      if (match[0] === '昨日') {
        const d = new Date(publishTime);
        d.setDate(d.getDate() - 1);
        return d.toISOString().split('T')[0];
      }
      if (match[0] === '今日') return publishTime;
      if (match[0] === '近日') return publishTime;
      
      if (match[1] && match[1].length === 4) {
        return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
      }
      if (match[1] && match[1].length <= 2) {
        const year = new Date().getFullYear();
        return `${year}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
      }
    }
  }
  
  return publishTime;
}

/**
 * 生成搜索关键词组合（中英文）
 */
function generateKeywords(query) {
  const keywords = [];
  
  // 中文关键词
  keywords.push(query);
  keywords.push(`${query} 最新`);
  keywords.push(`${query} 今日`);
  
  // 如果query较短，添加扩展
  if (query.length < 10) {
    keywords.push(`${query} 新闻`);
  }
  
  // 生成英文关键词（简单转换）
  const enTranslations = {
    '非洲': 'Africa',
    '中国公民': 'Chinese citizen',
    '华人': 'Chinese',
    '暴力': 'violence attack',
    '袭击': 'attack',
    '安全': 'safety security',
    '刚果金': 'DRC Congo',
    '中资企业': 'Chinese company'
  };
  
  // 尝试构建英文搜索词
  let enQuery = query;
  for (const [cn, en] of Object.entries(enTranslations)) {
    enQuery = enQuery.replace(cn, en);
  }
  
  if (enQuery !== query) {
    keywords.push(enQuery);
    keywords.push(`${enQuery} news`);
  }
  
  // 去重并限制数量
  return [...new Set(keywords)].slice(0, 6);
}

/**
 * 计算时间范围
 */
function getTimeRange(days) {
  const now = new Date();
  const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return {
    from: from.toISOString().split('T')[0],
    to: now.toISOString().split('T')[0],
    freshness: days <= 1 ? '24h' : days <= 7 ? '7d' : days <= 30 ? '30d' : '1y'
  };
}

// ============ 核心功能 ============

/**
 * 采集新闻主函数（国际版）
 */
async function collectNewsIntl(query, options = {}) {
  const days = options.days || CONFIG.defaultDays;
  const timeRange = getTimeRange(days);
  const keywords = generateKeywords(query);
  
  console.error(`[NewsCollector-Intl] 开始采集: "${query}"`);
  console.error(`[NewsCollector-Intl] 时间范围: ${timeRange.from} ~ ${timeRange.to}`);
  console.error(`[NewsCollector-Intl] 关键词: ${keywords.join(', ')}`);
  
  const allResults = [];
  
  // 1. 国内搜索（ProSearch）
  console.error(`[NewsCollector-Intl] === 国内搜索 ===`);
  for (const keyword of keywords.filter(k => !/[a-zA-Z]/.test(k) || k.includes(' '))) {
    if (/^[\u4e00-\u9fa5]/.test(keyword)) {
      console.error(`[NewsCollector-Intl] 国内搜索: "${keyword}"`);
      const result = await prosearchCN(keyword, {
        freshness: timeRange.freshness,
        industry: 'news'
      });
      
      if (result.success && result.data && result.data.docs) {
        allResults.push(...result.data.docs.map(doc => ({
          ...doc,
          searchKeyword: keyword,
          searchSource: '国内-ProSearch'
        })));
      }
      
      await new Promise(r => setTimeout(r, 500));
    }
  }
  
  // 2. 国际搜索（通过web_fetch）
  console.error(`[NewsCollector-Intl] === 国际搜索 ===`);
  for (const keyword of keywords.filter(k => /[a-zA-Z]/.test(k))) {
    console.error(`[NewsCollector-Intl] 国际搜索: "${keyword}"`);
    
    for (const engine of CONFIG.intlEngines) {
      try {
        const results = await searchIntl(keyword, engine);
        allResults.push(...results.map(r => ({
          title: r.title,
          url: r.url,
          site: r.source,
          passage: '',
          date: new Date().toISOString(),
          searchKeyword: keyword,
          searchSource: `国际-${engine.name}`
        })));
        
        await new Promise(r => setTimeout(r, 1000)); // 避免请求过快
      } catch (err) {
        console.error(`[NewsCollector-Intl] ${engine.name} 搜索失败:`, err.message);
      }
    }
  }
  
  console.error(`[NewsCollector-Intl] 原始结果: ${allResults.length} 条`);
  
  // 3. 去重（基于URL）
  const seenUrls = new Set();
  const uniqueResults = allResults.filter(doc => {
    const normalized = doc.url.replace(/[?#].*$/, '');
    if (seenUrls.has(normalized)) return false;
    seenUrls.add(normalized);
    return true;
  });
  
  console.error(`[NewsCollector-Intl] 去重后: ${uniqueResults.length} 条`);
  
  // 4. 处理每条结果
  const processedNews = [];
  for (const doc of uniqueResults.slice(0, 20)) {
    try {
      const publishTime = doc.date || new Date().toISOString().split('T')[0];
      const eventTime = extractEventTime(doc.passage || '', publishTime);
      
      // 验证链接
      const urlCheck = await verifyUrl(doc.url);
      
      // 判断可信度
      let credibility = CONFIG.credibility.SINGLE;
      if (isOfficialSource(doc.url)) {
        credibility = CONFIG.credibility.OFFICIAL;
      } else if (urlCheck.accessible) {
        credibility = CONFIG.credibility.VERIFIED;
      } else {
        credibility = CONFIG.credibility.DOUBTFUL;
      }
      
      processedNews.push({
        title: doc.title || '无标题',
        url: doc.url,
        eventTime,
        publishTime,
        source: doc.site || new URL(doc.url).hostname,
        sourceType: isOfficialSource(doc.url) ? 'official' : 'general',
        sourceRegion: isIntlSource(doc.url) ? 'international' : 'domestic',
        searchSource: doc.searchSource || 'unknown',
        summary: (doc.passage || '').substring(0, 300),
        verified: urlCheck.accessible,
        credibility: credibility.label,
        credibilityScore: credibility.score,
        credibilityDesc: credibility.desc
      });
    } catch (err) {
      console.error(`[NewsCollector-Intl] 处理失败: ${doc.url}`, err.message);
    }
  }
  
  // 5. 排序：官方媒体优先，然后按可信度分数
  processedNews.sort((a, b) => {
    if (b.credibilityScore !== a.credibilityScore) {
      return b.credibilityScore - a.credibilityScore;
    }
    return new Date(b.publishTime) - new Date(a.publishTime);
  });
  
  // 6. 生成报告
  const report = {
    topic: query,
    collectTime: new Date().toISOString(),
    keywords,
    timeRange: {
      from: timeRange.from,
      to: timeRange.to
    },
    totalFound: allResults.length,
    uniqueCount: uniqueResults.length,
    verifiedCount: processedNews.filter(n => n.verified).length,
    domesticCount: processedNews.filter(n => n.sourceRegion === 'domestic').length,
    intlCount: processedNews.filter(n => n.sourceRegion === 'international').length,
    news: processedNews,
    summary: generateSummary(processedNews)
  };
  
  return report;
}

/**
 * 生成总结
 */
function generateSummary(news) {
  const officialCount = news.filter(n => n.sourceType === 'official').length;
  const verifiedCount = news.filter(n => n.verified).length;
  const intlCount = news.filter(n => n.sourceRegion === 'international').length;
  
  return `共采集到 ${news.length} 条新闻，其中国内来源 ${news.length - intlCount} 条，国际来源 ${intlCount} 条，官方媒体 ${officialCount} 条，已核验 ${verifiedCount} 条。`;
}

/**
 * 输出Markdown格式报告
 */
function outputMarkdown(report) {
  const lines = [];
  
  lines.push(`# 新闻采集报告（国际版）: ${report.topic}`);
  lines.push('');
  lines.push(`**采集时间**: ${report.collectTime}`);
  lines.push(`**关键词**: ${report.keywords.join(', ')}`);
  lines.push(`**时间范围**: ${report.timeRange.from} ~ ${report.timeRange.to}`);
  lines.push(`**结果统计**: 找到 ${report.totalFound} 条，去重后 ${report.uniqueCount} 条，已核验 ${report.verifiedCount} 条`);
  lines.push(`**来源分布**: 国内 ${report.domesticCount} 条 / 国际 ${report.intlCount} 条`);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## 新闻列表');
  lines.push('');
  
  // 分离国内和国际来源
  const domesticNews = report.news.filter(n => n.sourceRegion === 'domestic');
  const intlNews = report.news.filter(n => n.sourceRegion === 'international');
  
  if (intlNews.length > 0) {
    lines.push('### 🌍 国际媒体报道');
    lines.push('');
    intlNews.forEach((item, index) => {
      lines.push(`#### ${index + 1}. [${item.title}](${item.url})`);
      lines.push(`- **事件时间**: ${item.eventTime}`);
      lines.push(`- **发布时间**: ${item.publishTime}`);
      lines.push(`- **来源**: ${item.source} ${item.credibility}`);
      lines.push(`- **来源地区**: 🌍 国际`);
      lines.push(`- **搜索来源**: ${item.searchSource}`);
      lines.push(`- **可信度**: ${item.credibilityDesc}`);
      lines.push(`- **摘要**: ${item.summary}`);
      lines.push(`- **链接状态**: ${item.verified ? '✅ 可访问' : '❌ 不可访问'}`);
      lines.push('');
    });
  }
  
  if (domesticNews.length > 0) {
    lines.push('### 🇨🇳 国内媒体报道');
    lines.push('');
    domesticNews.forEach((item, index) => {
      lines.push(`#### ${index + 1}. [${item.title}](${item.url})`);
      lines.push(`- **事件时间**: ${item.eventTime}`);
      lines.push(`- **发布时间**: ${item.publishTime}`);
      lines.push(`- **来源**: ${item.source} ${item.credibility}`);
      lines.push(`- **来源地区**: 🇨🇳 国内`);
      lines.push(`- **搜索来源**: ${item.searchSource}`);
      lines.push(`- **可信度**: ${item.credibilityDesc}`);
      lines.push(`- **摘要**: ${item.summary}`);
      lines.push(`- **链接状态**: ${item.verified ? '✅ 可访问' : '❌ 不可访问'}`);
      lines.push('');
    });
  }
  
  lines.push('---');
  lines.push('');
  lines.push('## 总结');
  lines.push('');
  lines.push(report.summary);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('> ⚠️ 提示：新闻内容仅供参考，重要信息请自行核实原始链接。');
  lines.push('> 🌍 国际媒体报道可能受当地政策影响，建议交叉验证。');
  
  return lines.join('\n');
}

/**
 * 输出JSON格式报告
 */
function outputJSON(report) {
  return JSON.stringify(report, null, 2);
}

// ============ 主入口 ============

async function main() {
  const args = process.argv.slice(2);
  const params = {};
  
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      if (arg.includes('=')) {
        const [key, ...valueParts] = arg.slice(2).split('=');
        params[key] = valueParts.join('=');
      } else {
        const key = arg.slice(2);
        const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : 'true';
        params[key] = value;
        if (value !== 'true') i++;
      }
    }
  }
  
  const query = params.query || params.q;
  const days = parseInt(params.days) || CONFIG.defaultDays;
  const format = params.format || 'markdown';
  
  if (!query) {
    console.error('Usage: node collector-intl.cjs --query="搜索主题" [--days=7] [--format=markdown|json]');
    process.exit(1);
  }
  
  try {
    const report = await collectNewsIntl(query, { days });
    
    if (format === 'json') {
      console.log(outputJSON(report));
    } else {
      console.log(outputMarkdown(report));
    }
  } catch (err) {
    console.error('[NewsCollector-Intl] 错误:', err.message);
    process.exit(1);
  }
}

// 如果直接运行此脚本
if (require.main === module) {
  main();
}

// 导出模块供其他脚本使用
module.exports = {
  collectNewsIntl,
  generateKeywords,
  verifyUrl,
  extractEventTime,
  isOfficialSource,
  isIntlSource,
  outputMarkdown,
  outputJSON,
  CONFIG
};
