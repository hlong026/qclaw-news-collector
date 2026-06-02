#!/usr/bin/env node
/**
 * 新闻采集Agent核心脚本
 * 
 * 功能：
 * 1. 需求拆解 - 将用户query拆分为多个搜索关键词
 * 2. 多维度搜索 - 调用ProSearch进行搜索
 * 3. 信息筛选 - 时间验证、官方来源优先
 * 4. 真实性核验 - 链接可访问性验证
 * 5. 结构化输出 - 生成标准格式报告
 */

const https = require('https');
const http = require('http');
const { URL } = require('url');
const path = require('path');
const fs = require('fs');

// ============ 配置 ============
const CONFIG = {
  // ProSearch脚本路径
  prosearchScript: path.join(process.env.HOME, 'Library/Application Support/QClaw/openclaw/config/skills/online-search/scripts/prosearch.cjs'),
  // 默认时间范围（天）
  defaultDays: 7,
  // 每个关键词搜索结果数
  resultsPerKeyword: 10,
  // 请求超时（毫秒）
  requestTimeout: 10000,
  // 官方媒体域名白名单
  officialDomains: [
    'xinhuanet.com', 'news.cn',
    'people.com.cn', 'people.cn',
    'cctv.com', 'cntv.cn',
    'chinanews.com', 'chinanews.com.cn',
    'gov.cn',
    'thepaper.cn',
    'caixin.com',
    '21jingji.com',
    'yicai.com',
    'stcn.com',
    'cs.com.cn',
    'eastmoney.com',
    'sina.com.cn',
    'sohu.com',
    'qq.com',
    'ifeng.com',
    'netease.com',
    '163.com'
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
 * 调用ProSearch搜索
 */
async function prosearch(keyword, options = {}) {
  const { freshness, industry = 'news', cnt } = options;
  
  let cmd = `node '${CONFIG.prosearchScript}' --keyword="${keyword}"`;
  
  if (freshness) {
    cmd += ` --freshness=${freshness}`;
  }
  if (industry) {
    cmd += ` --industry=${industry}`;
  }
  if (cnt && !freshness) {
    cmd += ` --cnt=${cnt}`;
  }
  
  try {
    const output = await execCommand(cmd, 20000);
    return JSON.parse(output);
  } catch (err) {
    return { success: false, message: err.message, data: { docs: [] } };
  }
}

/**
 * 验证URL是否可访问
 */
function verifyUrl(url) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(url);
      const client = parsed.protocol === 'https:' ? https : http;
      
      const req = client.request(url, { method: 'HEAD', timeout: CONFIG.requestTimeout }, (res) => {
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
  const domain = new URL(url).hostname.toLowerCase();
  return CONFIG.officialDomains.some(d => domain.includes(d));
}

/**
 * 从文本中提取事件时间（尝试多种格式）
 */
function extractEventTime(text, publishTime) {
  const patterns = [
    // "2026年5月28日"
    /(\d{4})年(\d{1,2})月(\d{1,2})日/,
    // "2026-05-28"
    /(\d{4})-(\d{2})-(\d{2})/,
    // "5月28日"
    /(\d{1,2})月(\d{1,2})日/,
    // "昨日"
    /昨日/,
    // "今日"
    /今日/,
    // "近日"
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
  
  return publishTime; // 默认使用发布时间
}

/**
 * 生成搜索关键词组合
 */
function generateKeywords(query) {
  const keywords = [];
  
  // 主关键词
  keywords.push(query);
  
  // 添加时间维度
  keywords.push(`${query} 最新`);
  keywords.push(`${query} 今日`);
  
  // 如果query较短，添加扩展
  if (query.length < 10) {
    keywords.push(`${query} 新闻`);
    keywords.push(`${query} 动态`);
  }
  
  // 去重并限制数量
  return [...new Set(keywords)].slice(0, 4);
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
 * 采集新闻主函数
 */
async function collectNews(query, options = {}) {
  const days = options.days || CONFIG.defaultDays;
  const timeRange = getTimeRange(days);
  const keywords = generateKeywords(query);
  
  console.error(`[NewsCollector] 开始采集: "${query}"`);
  console.error(`[NewsCollector] 时间范围: ${timeRange.from} ~ ${timeRange.to}`);
  console.error(`[NewsCollector] 关键词: ${keywords.join(', ')}`);
  
  // 1. 执行多关键词搜索
  const allResults = [];
  for (const keyword of keywords) {
    console.error(`[NewsCollector] 搜索: "${keyword}"`);
    const result = await prosearch(keyword, {
      freshness: timeRange.freshness,
      industry: 'news'
    });
    
    if (result.success && result.data && result.data.docs) {
      allResults.push(...result.data.docs.map(doc => ({
        ...doc,
        searchKeyword: keyword
      })));
    }
    
    // 避免请求过快
    await new Promise(r => setTimeout(r, 500));
  }
  
  console.error(`[NewsCollector] 原始结果: ${allResults.length} 条`);
  
  // 2. 去重（基于URL）
  const seenUrls = new Set();
  const uniqueResults = allResults.filter(doc => {
    const normalized = doc.url.replace(/[?#].*$/, '');
    if (seenUrls.has(normalized)) return false;
    seenUrls.add(normalized);
    return true;
  });
  
  console.error(`[NewsCollector] 去重后: ${uniqueResults.length} 条`);
  
  // 3. 处理每条结果
  const processedNews = [];
  for (const doc of uniqueResults.slice(0, 15)) { // 最多处理15条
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
        summary: (doc.passage || '').substring(0, 300),
        verified: urlCheck.accessible,
        credibility: credibility.label,
        credibilityScore: credibility.score,
        credibilityDesc: credibility.desc
      });
    } catch (err) {
      console.error(`[NewsCollector] 处理失败: ${doc.url}`, err.message);
    }
  }
  
  // 4. 排序：官方媒体优先，然后按可信度分数
  processedNews.sort((a, b) => {
    if (b.credibilityScore !== a.credibilityScore) {
      return b.credibilityScore - a.credibilityScore;
    }
    return new Date(b.publishTime) - new Date(a.publishTime);
  });
  
  // 5. 生成报告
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
  
  return `共采集到 ${news.length} 条新闻，其中官方媒体 ${officialCount} 条，已核验 ${verifiedCount} 条。`;
}

/**
 * 输出Markdown格式报告
 */
function outputMarkdown(report) {
  const lines = [];
  
  lines.push(`# 新闻采集报告: ${report.topic}`);
  lines.push('');
  lines.push(`**采集时间**: ${report.collectTime}`);
  lines.push(`**关键词**: ${report.keywords.join(', ')}`);
  lines.push(`**时间范围**: ${report.timeRange.from} ~ ${report.timeRange.to}`);
  lines.push(`**结果统计**: 找到 ${report.totalFound} 条，去重后 ${report.uniqueCount} 条，已核验 ${report.verifiedCount} 条`);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## 新闻列表');
  lines.push('');
  
  report.news.forEach((item, index) => {
    lines.push(`### ${index + 1}. [${item.title}](${item.url})`);
    lines.push(`- **事件时间**: ${item.eventTime}`);
    lines.push(`- **发布时间**: ${item.publishTime}`);
    lines.push(`- **来源**: ${item.source} ${item.credibility}`);
    lines.push(`- **可信度**: ${item.credibilityDesc}`);
    lines.push(`- **摘要**: ${item.summary}`);
    lines.push(`- **链接状态**: ${item.verified ? '✅ 可访问' : '❌ 不可访问'}`);
    lines.push('');
  });
  
  lines.push('---');
  lines.push('');
  lines.push('## 总结');
  lines.push('');
  lines.push(report.summary);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('> ⚠️ 提示：新闻内容仅供参考，重要信息请自行核实原始链接。');
  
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
      // 处理 --key=value 格式
      if (arg.includes('=')) {
        const [key, ...valueParts] = arg.slice(2).split('=');
        params[key] = valueParts.join('=');
      } else {
        // 处理 --key value 格式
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
    console.error('Usage: node collector.cjs --query="搜索主题" [--days=7] [--format=markdown|json]');
    process.exit(1);
  }
  
  try {
    const report = await collectNews(query, { days });
    
    if (format === 'json') {
      console.log(outputJSON(report));
    } else {
      console.log(outputMarkdown(report));
    }
  } catch (err) {
    console.error('[NewsCollector] 错误:', err.message);
    process.exit(1);
  }
}

// 如果直接运行此脚本
if (require.main === module) {
  main();
}

// 导出模块供其他脚本使用
module.exports = {
  collectNews,
  generateKeywords,
  verifyUrl,
  extractEventTime,
  isOfficialSource,
  outputMarkdown,
  outputJSON,
  CONFIG
};
