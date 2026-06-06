#!/usr/bin/env node
/**
 * 新闻采集Agent v2.0 - 国际增强版
 * 
 * 核心改进：
 * 1. 集成国内外多个搜索引擎
 * 2. 支持中英文双语搜索
 * 3. 区分国内/国际来源
 * 4. 增强的可信度评估
 */

const https = require('https');
const http = require('http');
const { URL } = require('url');
const path = require('path');
const fs = require('fs');
const { KeywordAgent } = require('./keyword-agent.cjs');

// ============ 配置 ============
const CONFIG = {
  // ProSearch脚本路径（国内搜索）
  prosearchScript: path.join(process.env.HOME, 'Library/Application Support/QClaw/openclaw/config/skills/online-search/scripts/prosearch.cjs'),
  
  // NewsAPI密钥
  newsApiKey: '60530c64ed834d84b48b2cf84eb3cc6c',
  
  // SerpAPI密钥（Google/Bing/Yandex搜索）
  serpApiKey: 'b1afe84dc36b6eaf8dd52b161d37cbff76199ba74b931ec811f0ef629dc1bcf9',

  // Apify 社媒搜索（X/Twitter + Facebook）。Token 从环境变量 APIFY_TOKEN 读取，绝不硬编码。
  apify: {
    actorX: 'danek~twitter-scraper-ppr',   // 免费版 API 可用（免费用户单次上限 20 条）
    freeMaxItems: 20,                      // X danek 对免费用户的单次上限
    actorFB: 'danek~facebook-search-ppr',  // 免费版 API 可用（免费用户单次上限 5 条）
    freeMaxItemsFB: 5,                     // Facebook danek 对免费用户的单次上限
    maxKeywords: 3,                        // 社媒按量计费，只取前 N 个关键词控制成本
    actorAI: 'apify~google-search-scraper',// AI 搜索：官方 scraper 开 AI 插件（需付费 Starter）
    aiEngines: ['perplexity', 'chatgpt', 'gemini'], // 默认多引擎
    aiMaxKeywords: 2                        // AI 按量计费，只取前 N 个关键词
  },

  // 默认时间范围（天）
  defaultDays: 7,
  
  // 请求超时（毫秒）
  requestTimeout: 15000,
  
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
    'worldbank.org', 'africanews.com',
    'rfi.fr', 'japantimes.co.jp',
    'scmp.com', 'channelnewsasia.com'
  ],
  
  // 可信度评分
  credibility: {
    OFFICIAL: { score: 5, label: '⭐ 官方', desc: '官方/权威媒体' },
    VERIFIED: { score: 4, label: '✅ 已核验', desc: '多源交叉验证' },
    SINGLE:   { score: 3, label: '⚠️ 待验证', desc: '单一来源' },
    SOCIAL:   { score: 2, label: '📱 社交', desc: '社交媒体爆料，需人工核实' },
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
 * 使用SerpAPI进行Google新闻搜索
 */
async function searchSerpAPIGoogle(keyword, options = {}) {
  const apiKey = CONFIG.serpApiKey;
  const params = new URLSearchParams({
    q: keyword,
    tbm: 'nws',
    api_key: apiKey
  });
  
  // 可选参数
  if (options.hl) params.append('hl', options.hl);
  if (options.gl) params.append('gl', options.gl);
  if (options.location) params.append('location', options.location);
  if (options.tbs) params.append('tbs', options.tbs);
  if (options.num) params.append('num', String(options.num));
  
  const url = `https://serpapi.com/search?${params.toString()}`;
  
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      timeout: CONFIG.requestTimeout,
      headers: {
        'User-Agent': 'NewsCollector/2.0'
      }
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.error) {
            reject(new Error(`SerpAPI Google错误: ${json.error}`));
            return;
          }
          const results = (json.news_results || []).map(item => {
            const sourceName = item.source?.name || item.source || 'Google News';
            return {
              title: item.title,
              url: item.link,
              site: typeof sourceName === 'string' ? sourceName : 'Google News',
              passage: item.snippet || item.description || '',
              date: item.date || new Date().toISOString(),
              thumbnail: item.thumbnail,
              searchEngine: 'Google'
            };
          });
          resolve(results);
        } catch (err) {
          reject(new Error('解析SerpAPI Google响应失败'));
        }
      });
    });
    
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('SerpAPI Google请求超时')); });
  });
}

/**
 * 使用SerpAPI进行Bing搜索
 */
async function searchSerpAPIBing(keyword, options = {}) {
  const apiKey = CONFIG.serpApiKey;
  const params = new URLSearchParams({
    q: keyword,
    engine: 'bing',
    api_key: apiKey
  });
  
  // 可选参数
  if (options.cc) params.append('cc', options.cc);
  if (options.language) params.append('language', options.language);
  if (options.location) params.append('location', options.location);
  if (options.first) params.append('first', String(options.first));
  if (options.count) params.append('count', String(options.count));
  
  const url = `https://serpapi.com/search?${params.toString()}`;
  
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      timeout: CONFIG.requestTimeout,
      headers: {
        'User-Agent': 'NewsCollector/2.0'
      }
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.error) {
            reject(new Error(`SerpAPI Bing错误: ${json.error}`));
            return;
          }
          const results = (json.organic_results || []).map(item => {
            const sourceName = item.source || item.displayed_url || 'Bing';
            return {
              title: item.title,
              url: item.link,
              site: typeof sourceName === 'string' ? sourceName : 'Bing',
              passage: item.snippet || '',
              date: item.date || new Date().toISOString(),
              searchEngine: 'Bing'
            };
          });
          resolve(results);
        } catch (err) {
          reject(new Error('解析SerpAPI Bing响应失败'));
        }
      });
    });
    
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('SerpAPI Bing请求超时')); });
  });
}

/**
 * 使用SerpAPI进行Yandex搜索
 */
async function searchSerpAPIYandex(keyword, options = {}) {
  const apiKey = CONFIG.serpApiKey;
  const params = new URLSearchParams({
    text: keyword,
    engine: 'yandex',
    api_key: apiKey
  });
  
  // 可选参数
  if (options.lr) params.append('lr', options.lr);
  if (options.lang) params.append('lang', options.lang);
  if (options.numdoc) params.append('numdoc', String(options.numdoc));
  
  const url = `https://serpapi.com/search?${params.toString()}`;
  
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      timeout: CONFIG.requestTimeout,
      headers: {
        'User-Agent': 'NewsCollector/2.0'
      }
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.error) {
            reject(new Error(`SerpAPI Yandex错误: ${json.error}`));
            return;
          }
          const results = (json.organic_results || []).map(item => {
            const sourceName = item.domain || item.displayed_domain || 'Yandex';
            return {
              title: item.title,
              url: item.link,
              site: typeof sourceName === 'string' ? sourceName : 'Yandex',
              passage: item.snippet || item.description || '',
              date: item.date || new Date().toISOString(),
              searchEngine: 'Yandex'
            };
          });
          resolve(results);
        } catch (err) {
          reject(new Error('解析SerpAPI Yandex响应失败'));
        }
      });
    });
    
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('SerpAPI Yandex请求超时')); });
  });
}

/**
 * HTTPS POST + JSON 请求/响应（用于 Apify run-sync 接口）
 */
function httpsPostJSON(url, body, timeout = 120000) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const parsed = new URL(url);
    const req = https.request({
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: 'POST',
      timeout,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': payload.length,
        'User-Agent': 'NewsCollector/2.0'
      }
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          reject(new Error('解析 Apify 响应失败'));
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Apify 请求超时')); });
    req.write(payload);
    req.end();
  });
}

/**
 * 使用 Apify (danek/twitter-scraper-ppr) 搜索 X/Twitter 社媒帖子。
 * 用 X 原生 since: 操作符按时间段过滤；Token 从环境变量 APIFY_TOKEN 读取。
 * 返回统一结构 {title, url, site, passage, date}，与其他搜索源一致。
 */
async function searchApifyX(keyword, options = {}) {
  const token = process.env.APIFY_TOKEN;
  if (!token) {
    throw new Error('未设置 APIFY_TOKEN 环境变量，跳过社媒搜索');
  }

  const maxItems = Math.min(options.maxItems || CONFIG.apify.freeMaxItems, CONFIG.apify.freeMaxItems);
  let query = keyword;
  if (options.from) query += ` since:${options.from}`; // X 原生时间操作符，只取该日期之后

  const url = `https://api.apify.com/v2/acts/${CONFIG.apify.actorX}/run-sync-get-dataset-items?token=${token}`;
  const input = { query, search_type: 'Latest', max_posts: maxItems };

  const items = await httpsPostJSON(url, input);
  if (!Array.isArray(items)) {
    const msg = items && items.error ? items.error.message : '未知错误';
    throw new Error(`Apify 返回异常: ${msg}`);
  }

  return items
    .filter(it => it && it.tweet_id) // 过滤占位/空对象
    .map(it => {
      const screen = it.screen_name || (it.user_info && it.user_info.screen_name) || '';
      const text = it.text || it.full_text || '';
      return {
        title: text.replace(/\s+/g, ' ').slice(0, 60) || `@${screen} 的推文`,
        url: screen && it.tweet_id ? `https://x.com/${screen}/status/${it.tweet_id}` : (it.url || ''),
        site: screen ? `@${screen} (X)` : 'X/Twitter',
        passage: text,
        date: it.created_at || it.createdAt || new Date().toISOString(),
        searchEngine: 'X/Twitter'
      };
    });
}

/**
 * 使用 Apify (danek/facebook-search-ppr) 搜索 Facebook 公开帖子。
 * 支持原生 start_date/end_date 日期过滤；Token 从环境变量 APIFY_TOKEN 读取。
 * 返回统一结构 {title, url, site, passage, date}，与其他搜索源一致。
 */
async function searchApifyFB(keyword, options = {}) {
  const token = process.env.APIFY_TOKEN;
  if (!token) {
    throw new Error('未设置 APIFY_TOKEN 环境变量，跳过社媒搜索');
  }

  const maxItems = Math.min(options.maxItems || CONFIG.apify.freeMaxItemsFB, CONFIG.apify.freeMaxItemsFB);
  const url = `https://api.apify.com/v2/acts/${CONFIG.apify.actorFB}/run-sync-get-dataset-items?token=${token}`;
  const input = { query: keyword, search_type: 'posts', max_posts: maxItems, recent_posts: true };
  if (options.from) input.start_date = options.from; // Facebook actor 原生日期过滤
  if (options.to) input.end_date = options.to;

  const items = await httpsPostJSON(url, input);
  if (!Array.isArray(items)) {
    const msg = items && items.error ? items.error.message : '未知错误';
    throw new Error(`Apify FB 返回异常: ${msg}`);
  }

  return items
    .filter(it => it && it.post_id) // 过滤占位/空对象
    .map(it => {
      const author = (it.author && it.author.name) || it.author_title || 'Facebook';
      const text = it.message || '';
      // timestamp 是 Unix 秒，转 ISO 日期
      let date = new Date().toISOString();
      if (it.timestamp) {
        const ms = typeof it.timestamp === 'number' ? it.timestamp * 1000 : Date.parse(it.timestamp);
        if (!isNaN(ms)) date = new Date(ms).toISOString();
      }
      return {
        title: text.replace(/\s+/g, ' ').slice(0, 60) || `${author} 的帖子`,
        url: it.url || '',
        site: `${author} (FB)`,
        passage: text,
        date,
        searchEngine: 'Facebook'
      };
    });
}

// AI 引擎输出字段名各家不一，用关键词模糊匹配，匹配不到不丢数据（返回空）
const _AI_ENGINE_NEEDLES = {
  perplexity: ['perplexity'], chatgpt: ['chatgpt'], gemini: ['gemini'],
  aimode: ['aimode', 'aioverview'], copilot: ['copilot']
};
const _AI_SOURCE_KEYS = ['citation', 'source', 'reference', 'result', 'link'];
const _AI_ANSWER_KEYS = ['answer', 'response', 'content', 'summary', 'text', 'markdown'];

function _firstStringField(obj, keys) {
  if (typeof obj === 'string') return obj;
  if (obj && typeof obj === 'object') {
    for (const k of Object.keys(obj)) {
      if (typeof obj[k] === 'string' && keys.some(a => k.toLowerCase().includes(a))) return obj[k];
    }
  }
  return '';
}

/**
 * 从一条 AI scraper item 里提取各引擎答案的"引用源"。
 * 返回 [{engine, title, url, snippet, date, answer}]；字段名容错匹配。
 */
function extractAICitations(item) {
  const out = [];
  if (!item || typeof item !== 'object') return out;
  for (const [engine, needles] of Object.entries(_AI_ENGINE_NEEDLES)) {
    for (const k of Object.keys(item)) {
      if (!needles.some(n => k.toLowerCase().includes(n))) continue;
      const val = item[k];
      const answer = _firstStringField(val, _AI_ANSWER_KEYS);
      if (!val || typeof val !== 'object') continue;
      for (const [ck, cv] of Object.entries(val)) {
        if (!(Array.isArray(cv) && _AI_SOURCE_KEYS.some(s => ck.toLowerCase().includes(s)))) continue;
        for (const c of cv) {
          if (c && typeof c === 'object') {
            out.push({
              engine, answer,
              title: c.title || c.name || '',
              url: c.url || c.link || c.href || '',
              snippet: c.snippet || c.description || '',
              date: c.date || c.publishedDate || c.published_at || ''
            });
          } else if (typeof c === 'string') {
            out.push({ engine, answer, title: '', url: c, snippet: '', date: '' });
          }
        }
      }
    }
  }
  return out;
}

/**
 * 使用 Apify (apify/google-search-scraper) 开 AI 插件搜索，
 * 把各引擎(Perplexity/ChatGPT/Gemini...)答案里的"引用源"拆成独立文档，
 * 与其它搜索源同构 {title, url, site, passage, date}，进入统一的时间筛选/交叉验证流程。
 * ⚠️ AI 插件需 Apify 付费档(Starter $29/月)，按量计费。Token 从 APIFY_TOKEN 读取。
 */
async function searchApifyAI(keyword, options = {}) {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error('未设置 APIFY_TOKEN 环境变量，跳过 AI 搜索');

  const engines = (options.engines && options.engines.length) ? options.engines : CONFIG.apify.aiEngines;
  const engineFields = {
    perplexity: ['perplexitySearch', { enablePerplexity: true, returnRelatedQuestions: true }],
    chatgpt: ['chatGptSearch', { enableChatGpt: true }],
    gemini: ['geminiSearch', { enableGemini: true }],
    aimode: ['aiModeSearch', { enableAiMode: true }],
    copilot: ['copilotSearch', { enableCopilot: true }]
  };
  const input = {
    queries: keyword, maxPagesPerQuery: 1,
    countryCode: 'us', languageCode: 'zh-CN',
    disableGoogleSearchResults: true // 只要 AI 答案，跳过传统 SERP 更省
  };
  for (const e of engines) {
    if (engineFields[e]) { const [f, v] = engineFields[e]; input[f] = v; }
  }

  const url = `https://api.apify.com/v2/acts/${CONFIG.apify.actorAI}/run-sync-get-dataset-items?token=${token}`;
  const items = await httpsPostJSON(url, input);
  if (!Array.isArray(items)) {
    const msg = items && items.error ? items.error.message : '未知错误';
    throw new Error(`Apify AI 返回异常: ${msg}`);
  }

  const docs = [];
  for (const item of items) {
    for (const cite of extractAICitations(item)) {
      if (!cite.url) continue;
      docs.push({
        title: cite.title || (cite.snippet || '').slice(0, 60) || 'AI 引用源',
        url: cite.url,
        site: `${cite.engine} 引用`,
        passage: cite.snippet || cite.answer || '',
        date: cite.date || '', // AI 引用源通常无日期，留空由"发生时间提取"兜底
        searchEngine: `AI-${cite.engine}`
      });
    }
  }
  return docs;
}

/**
 * 使用NewsAPI进行国际新闻搜索
 */
async function searchNewsAPI(keyword, options = {}) {
  const apiKey = CONFIG.newsApiKey;
  const from = options.from || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const to = options.to || new Date().toISOString().split('T')[0];
  
  // 构建NewsAPI请求URL
  const params = new URLSearchParams({
    q: keyword,
    from: from,
    to: to,
    sortBy: 'publishedAt',
    language: 'en',
    pageSize: '20',
    apiKey: apiKey
  });
  
  const url = `https://newsapi.org/v2/everything?${params.toString()}`;
  
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      timeout: CONFIG.requestTimeout,
      headers: {
        'User-Agent': 'NewsCollector/2.0'
      }
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.status === 'ok') {
            resolve(json.articles || []);
          } else {
            reject(new Error(json.message || 'NewsAPI请求失败'));
          }
        } catch (err) {
          reject(new Error('解析NewsAPI响应失败'));
        }
      });
    });
    
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('NewsAPI请求超时')); });
  });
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
// 英文月份名 → 月份数字
const MONTH_MAP = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12
};

function pad2(n) { return String(n).padStart(2, '0'); }
function fmtDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function inRange(d, from, to) { return d instanceof Date && !isNaN(d.getTime()) && d >= from && d <= to; }

/**
 * 通用日期解析：支持中文/英文/ISO/相对时间，返回 Date 或 null。
 * refDate 用于解析相对时间（如 "3 days ago" 相对发布时间）。
 */
function parseFlexibleDate(input, refDate) {
  if (!input) return null;
  if (input instanceof Date) return isNaN(input.getTime()) ? null : input;
  const s = String(input).trim();
  const refParsed = refDate ? new Date(refDate) : new Date();
  const base = isNaN(refParsed.getTime()) ? new Date() : refParsed;
  const low = s.toLowerCase();

  // 相对时间
  if (/昨日|昨天|yesterday/.test(low)) { const d = new Date(base); d.setDate(d.getDate() - 1); return d; }
  if (/今日|今天|today|近日|just now/.test(low)) return new Date(base);
  if (/last week|上周/.test(low)) { const d = new Date(base); d.setDate(d.getDate() - 7); return d; }
  const rel = low.match(/(\d+)\s*(week|day|hour|month|year)s?\s*ago/);
  if (rel) {
    const n = parseInt(rel[1]); const d = new Date(base);
    const u = rel[2];
    if (u === 'week') d.setDate(d.getDate() - n * 7);
    else if (u === 'day') d.setDate(d.getDate() - n);
    else if (u === 'hour') d.setHours(d.getHours() - n);
    else if (u === 'month') d.setMonth(d.getMonth() - n);
    else if (u === 'year') d.setFullYear(d.getFullYear() - n);
    return d;
  }

  // 中文 YYYY年M月D日 / M月D日
  let m = s.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (m) return new Date(`${m[1]}-${pad2(m[2])}-${pad2(m[3])}T00:00:00`);
  m = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (m) return new Date(`${base.getFullYear()}-${pad2(m[1])}-${pad2(m[2])}T00:00:00`);

  // ISO YYYY-MM-DD
  m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(`${m[1]}-${pad2(m[2])}-${pad2(m[3])}T00:00:00`);

  // 英文 Month DD, YYYY / DD Month YYYY / Month DD
  m = low.match(/([a-z]{3,9})\.?\s+(\d{1,2})(?:,|\s)\s*(\d{4})/);
  if (m && MONTH_MAP[m[1]]) return new Date(`${m[3]}-${pad2(MONTH_MAP[m[1]])}-${pad2(m[2])}T00:00:00`);
  m = low.match(/(\d{1,2})\s+([a-z]{3,9})\.?\s+(\d{4})/);
  if (m && MONTH_MAP[m[2]]) return new Date(`${m[3]}-${pad2(MONTH_MAP[m[2]])}-${pad2(m[1])}T00:00:00`);
  m = low.match(/([a-z]{3,9})\.?\s+(\d{1,2})\b/);
  if (m && MONTH_MAP[m[1]]) return new Date(`${base.getFullYear()}-${pad2(MONTH_MAP[m[1]])}-${pad2(m[2])}T00:00:00`);

  // 兜底
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * 从正文提取"事件发生时间"，返回 YYYY-MM-DD；提取不到返回 null（由调用方决定是否回退发布时间）。
 * 支持中文(YYYY年M月D日 / M月D日 / 昨日今日近日)和英文(Month DD, YYYY 等)。
 */
function extractEventTimeRaw(text, publishTime) {
  const t = String(text || '');
  const candidates = [
    /\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日/,
    /\d{4}-\d{1,2}-\d{1,2}/,
    /[A-Za-z]{3,9}\.?\s+\d{1,2}(?:,|\s)\s*\d{4}/, // May 31, 2026
    /\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4}/,         // 31 May 2026
    /\d{1,2}\s*月\s*\d{1,2}\s*日/,
    /昨日|昨天|今日|今天|近日/
  ];
  for (const re of candidates) {
    const mm = t.match(re);
    if (mm) {
      const d = parseFlexibleDate(mm[0], publishTime);
      if (d) return fmtDate(d);
    }
  }
  return null;
}

/** 兼容旧调用：提取不到时回退发布时间 */
function extractEventTime(text, publishTime) {
  return extractEventTimeRaw(text, publishTime) || publishTime;
}

// ============ 意图一致性 & 真实性判定 ============

const INTENT_STOPWORDS = new Set([
  'the', 'of', 'in', 'on', 'at', 'and', 'or', 'a', 'an', 'to', 'for', 'with', 'by',
  'news', 'latest', 'report', '最新', '新闻', '事件', '报道', '相关'
]);

/** 从原始 query + 拆解关键词构建意图 token 集合（英文词 + 中文2字窗） */
function buildIntentTokens(query, keywords) {
  const text = [query, ...(keywords || [])].join(' ');
  const tokens = new Set();
  for (const w of (text.toLowerCase().match(/[a-z]{2,}/g) || [])) {
    if (!INTENT_STOPWORDS.has(w)) tokens.add(w);
  }
  for (const seg of (text.match(/[一-龥]{2,}/g) || [])) {
    if (INTENT_STOPWORDS.has(seg)) continue;
    if (seg.length <= 3) tokens.add(seg);
    else for (let i = 0; i < seg.length - 1; i++) tokens.add(seg.slice(i, i + 2));
  }
  return [...tokens];
}

/** 内容与意图一致性：命中意图 token 的占比（0~1） */
function computeRelevance(text, intentTokens) {
  if (!intentTokens.length) return 1;
  const low = String(text || '').toLowerCase();
  let hit = 0;
  for (const tk of intentTokens) if (low.includes(tk)) hit++;
  return hit / intentTokens.length;
}

/**
 * 真实存在（确信）综合判定 —— 4 条标准：
 * ①链接可访问 ②发布+发生时间都在范围内 ③≥2来源 ④与搜索意图一致
 * 链接不可访问 = ❌存疑；四条全满足 = ✅确信；其余 = ⚠️待验证。
 */
function assessRealExistence(item) {
  const linkOk = !!item.verified;
  const timeOk = !!item.eventInRange && !!item.publishInRange;
  const multiSource = (item.sourceCount || 1) >= 2;
  const intentOk = item.intentConsistent !== false;
  if (!linkOk) return { label: '❌ 存疑', met: 0 };
  const met = [linkOk, timeOk, multiSource, intentOk].filter(Boolean).length;
  if (linkOk && timeOk && multiSource && intentOk) return { label: '✅ 确信', met };
  return { label: '⚠️ 待验证', met };
}

/**
 * 生成搜索关键词组合（中英文）
 */
function generateKeywords(query) {
  const keywords = [];
  
  // 中文关键词
  keywords.push(query);
  keywords.push(`${query} 最新`);
  
  // 如果query较短，添加扩展
  if (query.length < 15) {
    keywords.push(`${query} 新闻`);
  }
  
  // 生成英文关键词
  const translations = {
    '非洲': 'Africa',
    '中国公民': 'Chinese citizen',
    '华人': 'Chinese',
    '暴力': 'violence attack',
    '袭击': 'attack',
    '安全': 'safety security',
    '刚果金': 'DRC Congo',
    '中资企业': 'Chinese company',
    '诉讼': 'lawsuit trial',
    '流血': 'bloodshed'
  };
  
  let enQuery = query;
  for (const [cn, en] of Object.entries(translations)) {
    enQuery = enQuery.replace(new RegExp(cn, 'g'), en);
  }
  
  // 如果转换后有英文内容，添加英文搜索
  if (enQuery !== query && /[a-zA-Z]/.test(enQuery)) {
    keywords.push(enQuery);
    keywords.push(`${enQuery} news`);
    keywords.push(`${enQuery} latest`);
  }
  
  // 去重并限制数量
  return [...new Set(keywords)].slice(0, 8);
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

/**
 * 计算文本指纹：去掉 URL、@提及、#话题、标点和空白，统一小写。
 * 用于事件级去重——多个账号转发同一事件时文本高度相似。
 */
function textSignature(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '')   // 去 URL
    .replace(/[@#][\w一-龥]+/g, '') // 去 @提及 / #话题
    .replace(/[\s\p{P}\p{S}]+/gu, '')  // 去空白 + 标点 + 符号
    .slice(0, 200);                    // 只取前 200 字符比较，足够区分事件
}

/**
 * 字符 trigram 集合（用于 Jaccard 相似度）
 */
function trigramSet(s) {
  const set = new Set();
  for (let i = 0; i < s.length - 2; i++) set.add(s.slice(i, i + 3));
  return set;
}

/**
 * 两个 trigram 集合的 Jaccard 相似度（交集/并集）
 */
function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const g of a) if (b.has(g)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * 事件级去重：相似度超过阈值的视为同一事件，保留排序靠前(可信度更高)的那条。
 * 输入应已按可信度排序，保证保留的是最权威版本。
 * 副作用：被多条重复命中的保留项会标记 crossVerified=true（多源报道同一事件 = 已交叉验证），
 * 并记录 sourceCount（报道该事件的不同来源数）。
 */
function dedupeByEvent(news, threshold = 0.72) {
  const kept = [];
  const keptGrams = [];
  let removed = 0;
  for (const item of news) {
    const sig = textSignature(item.summary || item.title);
    if (sig.length < 8) { kept.push(item); keptGrams.push(null); continue; } // 太短不参与相似度判断
    const grams = trigramSet(sig);
    let dupIdx = -1;
    for (let i = 0; i < keptGrams.length; i++) {
      if (keptGrams[i] && jaccard(grams, keptGrams[i]) >= threshold) { dupIdx = i; break; }
    }
    if (dupIdx >= 0) {
      // 命中已保留事件：标记为交叉验证，累加来源数
      removed++;
      const master = kept[dupIdx];
      master.crossVerified = true;
      master.sourceCount = (master.sourceCount || 1) + 1;
      continue;
    }
    item.sourceCount = item.sourceCount || 1;
    kept.push(item);
    keptGrams.push(grams);
  }
  return { news: kept, removed };
}

// ============ 核心功能 ============

/**
 * 采集新闻主函数（国际增强版）
 */
async function collectNewsV2(query, options = {}) {
  const days = options.days || CONFIG.defaultDays;
  const timeRange = getTimeRange(days);
  
  // 使用关键词Agent生成搜索关键词（可通过options.disableKeywordAgent回退到旧逻辑）
  let keywords;
  let keywordMeta = null;
  
  if (!options.disableKeywordAgent) {
    const agent = new KeywordAgent({ 
      strategy: options.keywordStrategy || 'balanced',
      maxKeywords: options.maxKeywords || 14,
      includeLocal: options.includeLocal !== false
    });
    const agentResult = agent.process(query);
    keywords = agentResult.keywords;
    keywordMeta = agentResult.metadata;
    if (agentResult.parsed.timeRange && !options.days) {
      // 如果用户需求中指定了时间范围且未通过--days覆盖，则使用解析的时间范围
      options.days = agentResult.parsed.timeRange;
    }
  } else {
    keywords = generateKeywords(query);
  }
  
  console.error(`[NewsCollector-v2] 开始采集: "${query}"`);
  console.error(`[NewsCollector-v2] 时间范围: ${timeRange.from} ~ ${timeRange.to}`);
  console.error(`[NewsCollector-v2] 关键词: ${keywords.join(' | ')}`);
  
  const allResults = [];
  
  // 1. 国内搜索（ProSearch）
  console.error(`[NewsCollector-v2] === 国内搜索 ===`);
  for (const keyword of keywords.filter(k => /[\u4e00-\u9fa5]/.test(k))) {
    console.error(`[NewsCollector-v2] 搜索: "${keyword}"`);
    const result = await prosearchCN(keyword, {
      freshness: timeRange.freshness,
      industry: 'news'
    });
    
    if (result.success && result.data && result.data.docs) {
      const filteredDocs = result.data.docs.filter(doc => {
        // 检查doc.date是否在时间范围内
        if (!doc.date) return true; // 没有日期的保留
        try {
          const docDate = new Date(doc.date);
          const cutoff = new Date(timeRange.from);
          if (docDate < cutoff) {
            console.error(`[NewsCollector-v2] ProSearch结果过滤: ${doc.title?.substring(0, 40)}... (${doc.date})`);
            return false;
          }
        } catch {
          return true;
        }
        return true;
      });
      
      allResults.push(...filteredDocs.map(doc => ({
        title: doc.title,
        url: doc.url,
        site: doc.site,
        passage: doc.passage,
        date: doc.date,
        searchKeyword: keyword,
        searchSource: '国内-ProSearch'
      })));
    }
    
    await new Promise(r => setTimeout(r, 500));
  }
  
  // 2. 国际搜索（NewsAPI + SerpAPI Google/Bing/Yandex）
  console.error(`[NewsCollector-v2] === 国际搜索 ===`);
  
  // 2.1 NewsAPI搜索
  for (const keyword of keywords.filter(k => /[a-zA-Z]/.test(k))) {
    console.error(`[NewsCollector-v2] NewsAPI搜索: "${keyword}"`);
    
    try {
      const newsApiResults = await searchNewsAPI(keyword, {
        from: timeRange.from,
        to: timeRange.to
      });
      
      allResults.push(...newsApiResults.map(article => ({
        title: article.title,
        url: article.url,
        site: article.source,
        passage: article.description || article.content || '',
        date: article.publishedAt,
        searchKeyword: keyword,
        searchSource: '国际-NewsAPI'
      })));
      
      console.error(`[NewsCollector-v2] NewsAPI返回 ${newsApiResults.length} 条`);
    } catch (err) {
      console.error(`[NewsCollector-v2] NewsAPI搜索失败:`, err.message);
    }
    
    await new Promise(r => setTimeout(r, 1000)); // API速率限制
  }
  
  // 2.2 SerpAPI Google新闻搜索
  for (const keyword of keywords.filter(k => /[a-zA-Z]/.test(k))) {
    console.error(`[NewsCollector-v2] Google新闻搜索: "${keyword}"`);
    
    try {
      const googleResults = await searchSerpAPIGoogle(keyword, {
        hl: 'en',
        gl: 'us',
        num: 10
      });
      
      allResults.push(...googleResults.map(item => ({
        title: item.title,
        url: item.url,
        site: item.site,
        passage: item.passage,
        date: item.date || new Date().toISOString(),
        searchKeyword: keyword,
        searchSource: `国际-Google新闻`
      })));
      
      console.error(`[NewsCollector-v2] Google返回 ${googleResults.length} 条`);
    } catch (err) {
      console.error(`[NewsCollector-v2] Google搜索失败:`, err.message);
    }
    
    await new Promise(r => setTimeout(r, 1000));
  }
  
  // 2.3 SerpAPI Bing搜索
  for (const keyword of keywords.filter(k => /[a-zA-Z]/.test(k))) {
    console.error(`[NewsCollector-v2] Bing搜索: "${keyword}"`);
    
    try {
      const bingResults = await searchSerpAPIBing(keyword, {
        cc: 'US',
        language: 'en',
        count: 10
      });
      
      allResults.push(...bingResults.map(item => ({
        title: item.title,
        url: item.url,
        site: item.site,
        passage: item.passage,
        date: item.date || new Date().toISOString(),
        searchKeyword: keyword,
        searchSource: `国际-Bing`
      })));
      
      console.error(`[NewsCollector-v2] Bing返回 ${bingResults.length} 条`);
    } catch (err) {
      console.error(`[NewsCollector-v2] Bing搜索失败:`, err.message);
    }
    
    await new Promise(r => setTimeout(r, 1000));
  }
  
  // 2.4 SerpAPI Yandex搜索（俄语区补充）
  for (const keyword of keywords.filter(k => /[a-zA-Z]/.test(k))) {
    console.error(`[NewsCollector-v2] Yandex搜索: "${keyword}"`);
    
    try {
      const yandexResults = await searchSerpAPIYandex(keyword, {
        lang: 'en',
        numdoc: 10
      });
      
      allResults.push(...yandexResults.map(item => ({
        title: item.title,
        url: item.url,
        site: item.site,
        passage: item.passage,
        date: item.date || new Date().toISOString(),
        searchKeyword: keyword,
        searchSource: `国际-Yandex`
      })));
      
      console.error(`[NewsCollector-v2] Yandex返回 ${yandexResults.length} 条`);
    } catch (err) {
      console.error(`[NewsCollector-v2] Yandex搜索失败:`, err.message);
    }
    
    await new Promise(r => setTimeout(r, 1000));
  }
  
  // 2.5 社媒搜索（Apify X/Twitter + Facebook）—— 默认开启，--social=false 或 --no-social 关闭
  // 无 APIFY_TOKEN 时自动跳过，不影响其它搜索源；按量计费（免费档 X 20条/FB 5条 每关键词）
  if (options.enableSocial) {
    console.error(`[NewsCollector-v2] === 社媒搜索 (X/Twitter) ===`);
    if (!process.env.APIFY_TOKEN) {
      console.error(`[NewsCollector-v2] ⚠️ 未设置 APIFY_TOKEN，跳过社媒搜索`);
    } else {
      // 社媒按量计费，只取 N 个关键词。X 社媒搜索对多词 AND 极敏感：
      // keyword-agent 为新闻生成的是 3 词精确组合（如"泰国 中国公民 暴力"），在 X 上几乎搜不到。
      // 因此社媒侧把每个关键词截断到前 2 个词（保留地区+对象，去掉事件类型词），并去重。
      const socialKeywords = [...new Set(
        keywords.map(k => k.split(/\s+/).slice(0, 2).join(' '))
      )].slice(0, options.socialMaxKeywords || CONFIG.apify.maxKeywords);
      for (const keyword of socialKeywords) {
        // X/Twitter
        console.error(`[NewsCollector-v2] X搜索: "${keyword}"`);
        try {
          const xResults = await searchApifyX(keyword, {
            from: timeRange.from,
            maxItems: options.socialMax || CONFIG.apify.freeMaxItems
          });
          allResults.push(...xResults.map(item => ({
            title: item.title,
            url: item.url,
            site: item.site,
            passage: item.passage,
            date: item.date,
            searchKeyword: keyword,
            searchSource: '社交-X/Twitter'
          })));
          console.error(`[NewsCollector-v2] X返回 ${xResults.length} 条`);
        } catch (err) {
          console.error(`[NewsCollector-v2] X搜索失败:`, err.message);
        }
        await new Promise(r => setTimeout(r, 1000));

        // Facebook
        console.error(`[NewsCollector-v2] FB搜索: "${keyword}"`);
        try {
          const fbResults = await searchApifyFB(keyword, {
            from: timeRange.from,
            to: timeRange.to,
            maxItems: options.socialMaxFB || CONFIG.apify.freeMaxItemsFB
          });
          allResults.push(...fbResults.map(item => ({
            title: item.title,
            url: item.url,
            site: item.site,
            passage: item.passage,
            date: item.date,
            searchKeyword: keyword,
            searchSource: '社交-Facebook'
          })));
          console.error(`[NewsCollector-v2] FB返回 ${fbResults.length} 条`);
        } catch (err) {
          console.error(`[NewsCollector-v2] FB搜索失败:`, err.message);
        }
        await new Promise(r => setTimeout(r, 1000));
      }
    }
  }

  // 2.6 AI 搜索（Apify google-search-scraper + AI 插件）—— 默认关闭，--ai 开启
  // 把 Perplexity/ChatGPT/Gemini 答案里的引用源拆成独立文档，进入统一的时间筛选/交叉验证。
  // ⚠️ 需 APIFY_TOKEN + 付费 Starter，按量计费；无 token 自动跳过。引用源按其 URL 正常判定可信度。
  if (options.enableAI) {
    const aiEngines = (options.aiEngines && options.aiEngines.length) ? options.aiEngines : CONFIG.apify.aiEngines;
    console.error(`[NewsCollector-v2] === AI 搜索 (${aiEngines.join('/')}) ===`);
    if (!process.env.APIFY_TOKEN) {
      console.error(`[NewsCollector-v2] ⚠️ 未设置 APIFY_TOKEN，跳过 AI 搜索`);
    } else {
      const aiKeywords = [...new Set(keywords)].slice(0, options.aiMaxKeywords || CONFIG.apify.aiMaxKeywords);
      for (const keyword of aiKeywords) {
        console.error(`[NewsCollector-v2] AI搜索: "${keyword}"`);
        try {
          const aiResults = await searchApifyAI(keyword, { engines: aiEngines });
          allResults.push(...aiResults.map(item => ({
            title: item.title,
            url: item.url,
            site: item.site,
            passage: item.passage,
            date: item.date,
            searchKeyword: keyword,
            searchSource: item.searchEngine
          })));
          console.error(`[NewsCollector-v2] AI返回 ${aiResults.length} 条引用源`);
        } catch (err) {
          console.error(`[NewsCollector-v2] AI搜索失败:`, err.message);
        }
        await new Promise(r => setTimeout(r, 1500));
      }
    }
  }

  console.error(`[NewsCollector-v2] 原始结果: ${allResults.length} 条`);

  // 3. 去重（基于URL）
  const seenUrls = new Set();
  const uniqueResults = allResults.filter(doc => {
    const normalized = doc.url.replace(/[?#].*$/, '');
    if (seenUrls.has(normalized)) return false;
    seenUrls.add(normalized);
    return true;
  });
  
  console.error(`[NewsCollector-v2] 去重后: ${uniqueResults.length} 条`);
  
  // 4. 处理每条结果（增加时间范围筛选）
  const processedNews = [];
  const fromDate = parseFlexibleDate(timeRange.from, null) || new Date(timeRange.from);
  const toDate = (() => {
    const d = parseFlexibleDate(timeRange.to, null) || new Date(timeRange.to);
    d.setHours(23, 59, 59, 999); // 含结束日一整天
    return d;
  })();
  // 意图 token：用于"内容与搜索意图一致"判定
  const intentTokens = buildIntentTokens(query, keywords);

  // 预过滤：发布时间早于起始日直接剔除（事件时间≤发布时间，故发布早于起始⟹事件必早于起始，安全）
  const timeFilteredResults = uniqueResults.filter(doc => {
    const publishDate = parseFlexibleDate(doc.date, null);
    if (publishDate && publishDate < fromDate) {
      console.error(`[NewsCollector-v2] 预过滤-跳过过期: ${doc.title?.substring(0, 50)}... (${doc.date})`);
      return false;
    }
    return true;
  });

  console.error(`[NewsCollector-v2] 时间预过滤后: ${timeFilteredResults.length} 条`);

  // 社媒结果是最后追加的，若直接 slice(0,30) 会被前面的新闻挤掉。
  // 因此社媒结果全部保留，再加最多 30 条新闻一起处理。
  const socialDocs = timeFilteredResults.filter(d => (d.searchSource || '').includes('社交'));
  const newsDocs = timeFilteredResults.filter(d => !(d.searchSource || '').includes('社交'));
  const docsToProcess = [...socialDocs, ...newsDocs.slice(0, 30)];

  for (const doc of docsToProcess) {
    try {
      const publishTime = doc.date || new Date().toISOString().split('T')[0];
      const eventTimeRaw = extractEventTimeRaw(doc.passage || '', publishTime);
      const eventTime = eventTimeRaw || publishTime;
      const eventExtracted = !!eventTimeRaw;

      // 解析两个时间
      const publishDate = parseFlexibleDate(publishTime, null);
      const eventDate = parseFlexibleDate(eventTime, publishTime);

      // ⭐ 以"事件发生时间"为准做范围筛选；事件时间不可解析时回退发布时间
      const judgeDate = eventDate || publishDate;
      if (!judgeDate) {
        console.error(`[NewsCollector-v2] 跳过无法解析时间: ${doc.title?.substring(0, 50)}...`);
        continue;
      }
      // ⭐ 双边界：必须 from ≤ 判定时间 ≤ to（修复原先只卡起始、不卡结束的问题）
      if (!inRange(judgeDate, fromDate, toDate)) {
        console.error(`[NewsCollector-v2] 跳过范围外事件: ${doc.title?.substring(0, 50)}... (判定 ${fmtDate(judgeDate)}, 范围 ${timeRange.from}~${timeRange.to})`);
        continue;
      }

      // 两个时间是否都落在范围内（供"真实存在"判定；事件时间须真正从正文提取到才算）
      const eventInRange = eventExtracted && eventDate ? inRange(eventDate, fromDate, toDate) : false;
      const publishInRange = publishDate ? inRange(publishDate, fromDate, toDate) : false;

      // 内容与搜索意图一致性（命中意图 token 占比，软判定，仅用于"确信"分级不做剔除）
      const relevanceScore = computeRelevance(`${doc.title || ''} ${doc.passage || ''}`, intentTokens);
      const intentConsistent = relevanceScore >= 0.12;

      // 验证链接
      const urlCheck = await verifyUrl(doc.url);
      
      // 判断可信度（社媒来源强制为「社交」等级，需人工核实）
      const isSocial = (doc.searchSource || '').includes('社交');
      let credibility = CONFIG.credibility.SINGLE;
      if (isSocial) {
        credibility = CONFIG.credibility.SOCIAL;
      } else if (isOfficialSource(doc.url)) {
        credibility = CONFIG.credibility.OFFICIAL;
      } else if (urlCheck.accessible) {
        credibility = CONFIG.credibility.VERIFIED;
      } else {
        credibility = CONFIG.credibility.DOUBTFUL;
      }
      
      // 处理source字段，确保是字符串
      let sourceName = doc.site || '';
      if (typeof sourceName === 'object') {
        sourceName = sourceName.name || sourceName.title || JSON.stringify(sourceName);
      }
      if (!sourceName || sourceName === '[object Object]') {
        try {
          sourceName = new URL(doc.url).hostname;
        } catch {
          sourceName = '未知来源';
        }
      }
      
      processedNews.push({
        title: doc.title || '无标题',
        url: doc.url,
        eventTime,
        eventExtracted,        // 事件时间是否真正从正文提取（false=回退发布时间）
        publishTime,
        eventInRange,          // 发生时间是否在范围内
        publishInRange,        // 发布时间是否在范围内
        relevanceScore,        // 与意图一致性得分
        intentConsistent,      // 是否与搜索意图一致
        source: sourceName,
        sourceType: isSocial ? 'social' : (isOfficialSource(doc.url) ? 'official' : 'general'),
        sourceRegion: isSocial ? 'social' : (isIntlSource(doc.url) ? 'international' : 'domestic'),
        searchSource: doc.searchSource || 'unknown',
        summary: (doc.passage || '').substring(0, 300),
        verified: urlCheck.accessible,
        credibility: credibility.label,
        credibilityScore: credibility.score,
        credibilityDesc: credibility.desc
      });
    } catch (err) {
      console.error(`[NewsCollector-v2] 处理失败: ${doc.url}`, err.message);
    }
  }
  
  // 5. 排序：官方媒体优先，然后按可信度分数
  processedNews.sort((a, b) => {
    if (b.credibilityScore !== a.credibilityScore) {
      return b.credibilityScore - a.credibilityScore;
    }
    return new Date(b.publishTime) - new Date(a.publishTime);
  });

  // 5.5 事件级去重：合并多账号转发的同一事件，保留可信度最高的版本（可用 --no-event-dedup 关闭）
  let dedupRemoved = 0;
  let finalNews = processedNews;
  if (options.eventDedup !== false) {
    const result = dedupeByEvent(processedNews);
    finalNews = result.news;
    dedupRemoved = result.removed;
    if (dedupRemoved > 0) {
      console.error(`[NewsCollector-v2] 事件级去重: 合并 ${dedupRemoved} 条重复事件，剩余 ${finalNews.length} 条`);
    }
  }

  // 5.6 真实存在（确信）综合判定 —— 需在去重后，因第③条"≥2来源"依赖 sourceCount
  finalNews.forEach(n => { n.realExistence = assessRealExistence(n); });

  // 6. 生成报告
  const report = {
    topic: query,
    collectTime: new Date().toISOString(),
    keywords,
    keywordMeta: keywordMeta || null,
    timeRange: {
      from: timeRange.from,
      to: timeRange.to
    },
    totalFound: allResults.length,
    uniqueCount: uniqueResults.length,
    eventDedupRemoved: dedupRemoved,
    verifiedCount: finalNews.filter(n => n.verified).length,
    domesticCount: finalNews.filter(n => n.sourceRegion === 'domestic').length,
    intlCount: finalNews.filter(n => n.sourceRegion === 'international').length,
    socialCount: finalNews.filter(n => n.sourceRegion === 'social').length,
    news: finalNews,
    summary: generateSummary(finalNews),
    notes: [
      '已集成NewsAPI国际搜索',
      options.enableSocial ? 'Apify社媒(X/Twitter + Facebook)' : null,
      options.enableAI ? `AI搜索(${((options.aiEngines && options.aiEngines.length) ? options.aiEngines : CONFIG.apify.aiEngines).join('/')})` : null
    ].filter(Boolean).join(' + ')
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
  const socialCount = news.filter(n => n.sourceRegion === 'social').length;
  const domesticCount = news.length - intlCount - socialCount;

  let s = `共采集到 ${news.length} 条信息，其中国内来源 ${domesticCount} 条，国际来源 ${intlCount} 条，社交媒体 ${socialCount} 条，官方媒体 ${officialCount} 条，已核验 ${verifiedCount} 条。`;
  if (socialCount > 0) {
    s += ' ⚠️ 社交媒体内容为未核实爆料，仅作线索，请以官方/权威媒体报道为准。';
  }
  return s;
}

/**
 * 清洗表格单元格内容：转义竖线、去换行（避免破坏 Markdown 表格）
 */
function cleanCell(text) {
  return String(text || '').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim();
}


/**
 * 输出Markdown格式报告
 */
function outputMarkdown(report) {
  const lines = [];
  
  lines.push(`# 新闻采集报告（国际增强版）: ${report.topic}`);
  lines.push('');
  lines.push(`**采集时间**: ${report.collectTime}`);
  lines.push(`**关键词**: ${report.keywords.join(', ')}`);
  lines.push(`**时间范围**: ${report.timeRange.from} ~ ${report.timeRange.to}`);
  lines.push(`**结果统计**: 找到 ${report.totalFound} 条，URL去重 ${report.uniqueCount} 条，事件去重合并 ${report.eventDedupRemoved || 0} 条，已核验 ${report.verifiedCount} 条`);
  lines.push(`**来源分布**: 国内 ${report.domesticCount} 条 / 国际 ${report.intlCount} 条 / 社交媒体 ${report.socialCount || 0} 条`);
  lines.push('');
  
  if (report.notes) {
    lines.push(`> 📝 **备注**: ${report.notes}`);
    lines.push('');
  }
  
  lines.push('---');
  lines.push('');

  // 事件汇总表（官媒置顶；7列：序号/事件标题/发生时间/事件具体内容/原链接/是否交叉验证/是否真实存在）
  lines.push('## 事件汇总表');
  lines.push('');
  lines.push('| 序号 | 事件标题 | 发生时间 | 事件具体内容 | 原链接 | 是否交叉验证 | 是否真实存在 |');
  lines.push('|:---:|:---|:---|:---|:---|:---:|:---:|');
  report.news.forEach((item, index) => {
    const title = cleanCell(item.title || '无标题').slice(0, 60);
    const t = (item.eventTime || item.publishTime || '').toString().slice(0, 16);
    const content = cleanCell(item.summary || '').slice(0, 120) || '-';
    const link = item.url ? `[打开](${item.url})` : '-';
    const cross = item.crossVerified ? `✅ 是 (${item.sourceCount}源)` : '⚠️ 单源';
    const real = (item.realExistence && item.realExistence.label) || '⚠️ 待验证';
    lines.push(`| ${index + 1} | ${title} | ${t} | ${content} | ${link} | ${cross} | ${real} |`);
  });
  lines.push('');
  lines.push('> **是否交叉验证** = 多个独立来源报道同一事件(✅是N源 / ⚠️单源)。');
  lines.push('> **是否真实存在(✅确信)** = 同时满足：①链接可访问 ②发布+发生时间均在范围内 ③≥2来源 ④与搜索意图一致；链接打不开记 ❌存疑，部分满足记 ⚠️待验证。');
  lines.push('');

  lines.push('---');
  lines.push('');
  lines.push('## 新闻列表');
  lines.push('');

  // 详情分组：⭐官方媒体置顶，再国际、国内，最后社交
  const renderDetail = (item, index, regionLabel) => {
    lines.push(`#### ${index + 1}. [${item.title}](${item.url})`);
    lines.push(`- **事件时间**: ${item.eventTime}${item.eventExtracted ? '' : '（未从正文提取到，回退发布时间）'}`);
    lines.push(`- **发布时间**: ${item.publishTime}`);
    lines.push(`- **来源**: ${item.source} ${item.credibility}`);
    if (regionLabel) lines.push(`- **来源地区**: ${regionLabel}`);
    lines.push(`- **搜索来源**: ${item.searchSource}`);
    lines.push(`- **可信度**: ${item.credibilityDesc}`);
    lines.push(`- **真实存在**: ${(item.realExistence && item.realExistence.label) || '⚠️ 待验证'}（满足 ${(item.realExistence && item.realExistence.met) || 0}/4 条）`);
    lines.push(`- **摘要**: ${item.summary}`);
    lines.push(`- **链接状态**: ${item.verified ? '✅ 可访问' : '❌ 不可访问'}`);
    lines.push('');
  };

  const officialNews = report.news.filter(n => n.sourceType === 'official');
  const intlNews = report.news.filter(n => n.sourceType !== 'official' && n.sourceRegion === 'international');
  const domesticNews = report.news.filter(n => n.sourceType !== 'official' && n.sourceRegion === 'domestic');
  const socialNews = report.news.filter(n => n.sourceRegion === 'social');

  if (officialNews.length > 0) {
    lines.push('### ⭐ 官方/权威媒体报道');
    lines.push('');
    officialNews.forEach((item, index) => renderDetail(item, index, item.sourceRegion === 'international' ? '🌍 国际' : '🇨🇳 国内'));
  }

  if (intlNews.length > 0) {
    lines.push('### 🌍 国际媒体报道');
    lines.push('');
    intlNews.forEach((item, index) => renderDetail(item, index, '🌍 国际'));
  }

  if (domesticNews.length > 0) {
    lines.push('### 🇨🇳 国内媒体报道');
    lines.push('');
    domesticNews.forEach((item, index) => renderDetail(item, index, '🇨🇳 国内'));
  }

  if (socialNews.length > 0) {
    lines.push('### 📱 社交媒体爆料（未核实，仅作线索）');
    lines.push('');
    socialNews.forEach((item, index) => {
      lines.push(`#### ${index + 1}. [${item.title}](${item.url})`);
      lines.push(`- **发布时间**: ${item.publishTime}`);
      lines.push(`- **来源**: ${item.source} ${item.credibility}`);
      lines.push(`- **搜索来源**: ${item.searchSource}`);
      lines.push(`- **可信度**: ${item.credibilityDesc}`);
      lines.push(`- **内容**: ${item.summary}`);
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
  const keywordStrategy = params['keyword-strategy'] || params.strategy || 'balanced';
  const maxKeywords = parseInt(params['max-keywords']) || 14;
  const disableKeywordAgent = params['disable-keyword-agent'] === 'true';
  const includeLocal = params['include-local'] !== 'false';
  const enableSocial = params['social'] !== 'false' && params['no-social'] !== 'true';
  const socialMax = parseInt(params['social-max']) || CONFIG.apify.freeMaxItems;
  const socialMaxFB = parseInt(params['social-max-fb']) || CONFIG.apify.freeMaxItemsFB;
  const socialMaxKeywords = parseInt(params['social-keywords']) || CONFIG.apify.maxKeywords;
  const eventDedup = params['no-event-dedup'] !== 'true';
  const enableAI = params['ai'] === 'true' || params['enable-ai'] === 'true';
  const aiEngines = (params['ai-engines'] || '').split(',').map(s => s.trim()).filter(Boolean);
  const aiMaxKeywords = parseInt(params['ai-keywords']) || CONFIG.apify.aiMaxKeywords;

  if (!query) {
    console.error('Usage: node collector-v2.cjs --query="搜索主题" [--days=7] [--format=markdown|json] [--social] [--ai]');
    console.error('');
    console.error('选项:');
    console.error('  (社媒 X/Twitter + Facebook 默认开启, 需 APIFY_TOKEN 环境变量, 按量计费)');
    console.error('  --no-social           关闭社媒搜索(或 --social=false)');
    console.error('  --social-max=20       X每个关键词最多抓取条数(免费版上限20)');
    console.error('  --social-max-fb=5     Facebook每个关键词最多抓取条数(免费版上限5)');
    console.error('  --social-keywords=3   社媒搜索使用前N个关键词(控制成本)');
    console.error('  --ai                  开启 AI 搜索(Perplexity/ChatGPT/Gemini, 默认关闭, 需 APIFY_TOKEN + 付费Starter)');
    console.error('  --ai-engines=perplexity,chatgpt,gemini  指定 AI 引擎');
    console.error('  --ai-keywords=2       AI 搜索使用前N个关键词(控制成本)');
    console.error('');
    console.error('示例:');
    console.error('  node collector-v2.cjs --query="非洲 中国公民" --days=7');
    console.error('  node collector-v2.cjs --query="东南亚 中国公民 诈骗" --days=7 --ai');
    console.error('  node collector-v2.cjs --query="Africa Chinese citizen violence" --days=7 --format=json');
    process.exit(1);
  }

  try {
    const report = await collectNewsV2(query, {
      days,
      keywordStrategy,
      maxKeywords,
      disableKeywordAgent,
      includeLocal,
      enableSocial,
      socialMax,
      socialMaxFB,
      socialMaxKeywords,
      eventDedup,
      enableAI,
      aiEngines,
      aiMaxKeywords
    });
    
    if (format === 'json') {
      console.log(outputJSON(report));
    } else {
      console.log(outputMarkdown(report));
    }
  } catch (err) {
    console.error('[NewsCollector-v2] 错误:', err.message);
    process.exit(1);
  }
}

// 如果直接运行此脚本
if (require.main === module) {
  main();
}

// 导出模块供其他脚本使用
module.exports = {
  collectNewsV2,
  generateKeywords,
  verifyUrl,
  extractEventTime,
  isOfficialSource,
  isIntlSource,
  outputMarkdown,
  outputJSON,
  parseFlexibleDate,
  extractEventTimeRaw,
  inRange,
  buildIntentTokens,
  computeRelevance,
  assessRealExistence,
  searchSerpAPIGoogle,
  searchSerpAPIBing,
  searchSerpAPIYandex,
  searchApifyX,
  searchApifyFB,
  searchApifyAI,
  extractAICitations,
  dedupeByEvent,
  CONFIG
};
