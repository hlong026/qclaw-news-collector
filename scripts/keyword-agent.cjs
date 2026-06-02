#!/usr/bin/env node
/**
 * 关键词拆解Agent - 专业情报搜索关键词生成系统
 * 
 * 专为国安/情报部门设计，支持：
 * 1. 多维度需求解析（地区、目标、事件类型、时间）
 * 2. 专业术语映射（安全事故、诉讼、暴力事件等）
 * 3. 多语言关键词生成（中/英/当地语言）
 * 4. 搜索策略优化（广度→深度→精准）
 */

// ============ 专业领域知识库 ============

const DOMAIN_KNOWLEDGE = {
  // 地区别名映射（洲名→regionKey）
  regionAliases: {
    '非洲': 'africa', 'Africa': 'africa',
    '东南亚': 'southeast_asia', 'Southeast Asia': 'southeast_asia',
    '中东': 'middle_east', 'Middle East': 'middle_east',
    '拉美': 'latin_america', '拉丁美洲': 'latin_america', 'Latin America': 'latin_america',
    '南亚': 'south_asia', 'South Asia': 'south_asia'
  },

  // 语言代码→本地语言键名映射
  langCodeToLocalKey: {
    'fr': 'french', 'sw': 'swahili', 'ar': 'arabic',
    'th': 'thai', 'my': 'burmese', 'vi': 'vietnamese',
    'tl': 'tagalog', 'id': 'indonesian', 'ms': 'malay',
    'fa': 'persian', 'he': 'hebrew',
    'es': 'spanish', 'pt': 'portuguese',
    'hi': 'hindi', 'ur': 'urdu', 'bn': 'bengali'
  },

  // 事件类型分类及关键词映射
  eventTypes: {
    // 暴力安全事件
    violence: {
      cn: ['暴力', '袭击', '遇袭', '攻击', '冲突', '枪战', '绑架', '被绑', '劫持', '恐袭', '爆炸', '纵火', '抢劫', '遭抢', '械斗', '骚乱', '暴动', '遇害', '被杀', '遭劫'],
      en: ['violence', 'attack', 'assault', 'conflict', 'shooting', 'kidnapping', 'hijack', 'terrorist', 'explosion', 'arson', 'robbery', 'riot', 'unrest', 'raid'],
      // 非洲本地语言（斯瓦希里语、法语、阿拉伯语等）
      local: {
        swahili: ['uvamizi', 'mapigano', 'mlipuko', 'wizi'], // 袭击、冲突、爆炸、抢劫
        french: ['attaque', 'violence', 'explosion', 'enlèvement'], // 袭击、暴力、爆炸、绑架
        arabic: ['هجوم', 'عنف', 'انفجار', 'اختطاف'] // 袭击、暴力、爆炸、绑架
      }
    },
    
    // 诉讼法律事件
    lawsuit: {
      cn: ['诉讼', '起诉', '遭诉', '审判', '判决', '逮捕', '被逮捕', '拘留', '被拘', '引渡', '司法', '法庭', '案件', '罪名', '服刑', '保释'],
      en: ['lawsuit', 'trial', 'court', 'arrest', 'detention', 'extradition', 'judicial', 'sentence', 'charge', 'indictment', 'prosecution', 'verdict'],
      local: {
        swahili: ['korti', 'kesi', 'kukamatwa', 'hukumu'],
        french: ['procès', 'tribunal', 'arrestation', 'détention'],
        arabic: ['محاكمة', 'اعتقال', 'حكم', 'قضية']
      }
    },
    
    // 安全事故
    accident: {
      cn: ['事故', '遇难', '伤亡', '失踪', '被困', '塌方', '火灾', '车祸', '沉船', '坠机', '中毒', '泄漏', '遭灾', '被埋'],
      en: ['accident', 'casualty', 'missing', 'trapped', 'collapse', 'fire', 'crash', 'sinking', 'poisoning', 'leak', 'disaster', 'emergency'],
      local: {
        swahili: ['ajali', 'kufa', 'kupotea', 'mot'],
        french: ['accident', 'décès', 'disparu', 'incendie'],
        arabic: ['حادث', 'وفاة', 'مفقود', 'حريق']
      }
    },
    
    // 政治外交事件
    political: {
      cn: ['外交', '领事', '撤侨', '保护', '交涉', '抗议', '制裁', '驱逐', '断交', '危机'],
      en: ['diplomatic', 'consular', 'evacuation', 'protection', 'protest', 'sanction', 'expulsion', 'crisis', 'detention'],
      local: {
        swahili: ['kidiplomasia', 'ulinzi', 'dharura'],
        french: ['diplomatique', 'consulaire', 'évacuation', 'crise'],
        arabic: ['دبلوماسي', 'قنصلي', 'إجلاء', 'أزمة']
      }
    },
    
    // 经济商业事件
    economic: {
      cn: ['制裁', '冻结', '查封', '罚款', '违约', '破产', '抗议', '罢工', '抵制', '查扣'],
      en: ['sanction', 'freeze', 'seal', 'fine', 'breach', 'bankruptcy', 'protest', 'strike', 'boycott', 'seizure'],
      local: {
        swahili: ['viko', 'faini', 'mgomo'],
        french: ['sanction', 'amende', 'grève', 'saisie'],
        arabic: ['عقوبات', 'غرامة', 'إضراب', 'مصادرة']
      }
    }
  },
  
  // 地区映射（国家→地区→语言）
  regions: {
    // 非洲
    africa: {
      countries: ['尼日利亚', '南非', '肯尼亚', '埃塞俄比亚', '坦桑尼亚', '刚果金', '刚果布', '赞比亚', '安哥拉', '加纳', '乌干达', '摩洛哥', '阿尔及利亚', '突尼斯', '利比亚', '埃及', '苏丹', '南苏丹', '津巴布韦', '博茨瓦纳', '纳米比亚', '莫桑比克', '马达加斯加', '塞内加尔', '科特迪瓦', '喀麦隆'],
      enCountries: ['Nigeria', 'South Africa', 'Kenya', 'Ethiopia', 'Tanzania', 'DRC', 'Congo', 'Zambia', 'Angola', 'Ghana', 'Uganda', 'Morocco', 'Algeria', 'Tunisia', 'Libya', 'Egypt', 'Sudan', 'South Sudan', 'Zimbabwe', 'Botswana', 'Namibia', 'Mozambique', 'Madagascar', 'Senegal', 'Ivory Coast', 'Cameroon'],
      languages: ['en', 'fr', 'sw', 'ar'],
      primaryLang: 'en'
    },
    
    // 东南亚
    southeast_asia: {
      countries: ['泰国', '缅甸', '柬埔寨', '老挝', '越南', '菲律宾', '马来西亚', '印尼', '新加坡'],
      enCountries: ['Thailand', 'Myanmar', 'Cambodia', 'Laos', 'Vietnam', 'Philippines', 'Malaysia', 'Indonesia', 'Singapore'],
      languages: ['en', 'th', 'my', 'vi', 'tl', 'id', 'ms'],
      primaryLang: 'en'
    },
    
    // 中东
    middle_east: {
      countries: ['伊朗', '伊拉克', '叙利亚', '黎巴嫩', '约旦', '以色列', '巴勒斯坦', '沙特', '阿联酋', '卡塔尔', '科威特', '巴林', '阿曼', '也门'],
      enCountries: ['Iran', 'Iraq', 'Syria', 'Lebanon', 'Jordan', 'Israel', 'Palestine', 'Saudi Arabia', 'UAE', 'Qatar', 'Kuwait', 'Bahrain', 'Oman', 'Yemen'],
      languages: ['en', 'ar', 'fa', 'he'],
      primaryLang: 'en'
    },
    
    // 拉美
    latin_america: {
      countries: ['墨西哥', '巴西', '阿根廷', '智利', '秘鲁', '哥伦比亚', '委内瑞拉', '厄瓜多尔', '玻利维亚', '乌拉圭', '巴拉圭', '古巴', '多米尼加'],
      enCountries: ['Mexico', 'Brazil', 'Argentina', 'Chile', 'Peru', 'Colombia', 'Venezuela', 'Ecuador', 'Bolivia', 'Uruguay', 'Paraguay', 'Cuba', 'Dominican Republic'],
      languages: ['en', 'es', 'pt'],
      primaryLang: 'en'
    },
    
    // 南亚
    south_asia: {
      countries: ['印度', '巴基斯坦', '孟加拉', '斯里兰卡', '尼泊尔', '不丹', '马尔代夫', '阿富汗'],
      enCountries: ['India', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Bhutan', 'Maldives', 'Afghanistan'],
      languages: ['en', 'hi', 'ur', 'bn'],
      primaryLang: 'en'
    }
  },
  
  // 目标对象映射
  targets: {
    citizen: {
      cn: ['中国公民', '华人', '华侨', '留学生', '游客', '务工人员', '工程师', '企业人员'],
      en: ['Chinese citizen', 'Chinese national', 'overseas Chinese', 'Chinese student', 'Chinese tourist', 'Chinese worker', 'Chinese engineer', 'Chinese expatriate'],
      codes: ['citizen', 'national', 'overseas', 'student', 'tourist', 'worker']
    },
    enterprise: {
      cn: ['中资企业', '中国企业', '国企', '央企', '民营企业', '投资项目', '工程承包', '矿业公司'],
      en: ['Chinese company', 'Chinese enterprise', 'SOE', 'state-owned', 'private enterprise', 'Chinese investment', 'Chinese contractor', 'mining company'],
      codes: ['company', 'enterprise', 'soe', 'investment', 'contractor']
    },
    facility: {
      cn: ['大使馆', '领事馆', '项目部', '工地', '工厂', '矿区', '营地', '商铺'],
      en: ['embassy', 'consulate', 'project site', 'construction site', 'factory', 'mine', 'camp', 'shop'],
      codes: ['embassy', 'consulate', 'site', 'factory', 'mine']
    }
  }
};

// ============ 关键词生成策略 ============

class KeywordAgent {
  constructor(options = {}) {
    this.strategy = options.strategy || 'balanced'; // 'broad' | 'balanced' | 'precise'
    this.maxKeywords = options.maxKeywords || 14;  // 14 allows cn:6 en:6 local:2
    this.includeLocal = options.includeLocal !== false; // 默认包含本地语言
    this.languagePriority = options.languagePriority || ['cn', 'en']; // 语言优先级
  }
  
  /**
   * 解析用户需求
   * @param {string} query - 用户原始需求
   * @returns {Object} 解析结果
   */
  parseRequirement(query) {
    const result = {
      original: query,
      region: null,        // 地区
      country: null,       // 具体国家
      target: null,        // 目标对象（公民/企业/设施）
      eventTypes: [],      // 事件类型
      timeRange: null,     // 时间范围
      keywords: []         // 提取的关键词
    };
    
    // 1. 识别地区（先检查洲/地区别名，再查具体国家）
    for (const [alias, regionKey] of Object.entries(DOMAIN_KNOWLEDGE.regionAliases)) {
      if (query.includes(alias)) {
        result.region = regionKey;
        result.regionName = alias;  // 保留用户使用的地区名
        result.keywords.push(alias);
        console.error(`[KeywordAgent] 识别地区别名: "${alias}" -> ${regionKey}`);
        break;
      }
    }
    
    // 如果只识别了地区但没识别具体国家，尝试匹配国家名
    if (result.region) {
      const regionData = DOMAIN_KNOWLEDGE.regions[result.region];
      for (const country of regionData.countries) {
        if (query.includes(country)) {
          result.country = country;
          result.keywords.push(country);
          break;
        }
      }
      if (!result.country) {
        for (const country of regionData.enCountries) {
          if (query.toLowerCase().includes(country.toLowerCase())) {
            result.country = country;
            result.keywords.push(country);
            break;
          }
        }
      }
    } else {
      // 没有识别到地区别名，遍历所有地区查国家名
      for (const [regionKey, regionData] of Object.entries(DOMAIN_KNOWLEDGE.regions)) {
        for (const country of regionData.countries) {
          if (query.includes(country)) {
            result.region = regionKey;
            result.country = country;
            result.keywords.push(country);
            break;
          }
        }
        if (!result.country) {
          for (const country of regionData.enCountries) {
            if (query.toLowerCase().includes(country.toLowerCase())) {
              result.region = regionKey;
              result.country = country;
              result.keywords.push(country);
              break;
            }
          }
        }
        if (result.region) break;
      }
    }
    
    // 2. 识别目标对象（支持复合匹配）
    const targetPatterns = [
      { targetKey: 'enterprise', patterns: ['中资', '中企', '国企', '央企', '中国企业', '中国公司', '中资企业', '中资矿业', '中资公司'] },
      { targetKey: 'citizen', patterns: ['中国公民', '华人', '华侨', '留学生', '游客', '务工', '工程师', '中国游客', '中国工人', '中国籍'] },
      { targetKey: 'facility', patterns: ['大使馆', '领事馆', '使馆', '项目部', '工地', '矿区', '工厂', '营地'] }
    ];
    
    for (const { targetKey, patterns } of targetPatterns) {
      for (const pattern of patterns) {
        if (query.includes(pattern)) {
          result.target = targetKey;
          result.keywords.push(pattern);
          break;
        }
      }
      if (result.target) break;
    }
    
    // 如果复合模式没匹配到，回退到原有详细匹配
    if (!result.target) {
      for (const [targetKey, targetData] of Object.entries(DOMAIN_KNOWLEDGE.targets)) {
        for (const cnTerm of targetData.cn) {
          if (query.includes(cnTerm)) {
            result.target = targetKey;
            result.keywords.push(cnTerm);
            break;
          }
        }
        if (!result.target) {
          for (const enTerm of targetData.en) {
            if (query.toLowerCase().includes(enTerm.toLowerCase())) {
              result.target = targetKey;
              result.keywords.push(enTerm);
              break;
            }
          }
        }
        if (result.target) break;
      }
    }
    
    // 3. 识别事件类型（精确匹配+常见变体已内置到词表）
    for (const [eventKey, eventData] of Object.entries(DOMAIN_KNOWLEDGE.eventTypes)) {
      let matched = false;
      for (const cnTerm of eventData.cn) {
        if (query.includes(cnTerm)) {
          result.eventTypes.push(eventKey);
          result.keywords.push(cnTerm);
          matched = true;
          break;
        }
      }
      if (!matched) {
        for (const enTerm of eventData.en) {
          if (query.toLowerCase().includes(enTerm.toLowerCase())) {
            result.eventTypes.push(eventKey);
            result.keywords.push(enTerm);
            break;
          }
        }
      }
    }
    
    // 4. 识别时间范围
    const timePatterns = [
      { regex: /(\d+)\s*天/, days: 1 },
      { regex: /(\d+)\s*周/, days: 7 },
      { regex: /(\d+)\s*个月/, days: 30 },
      { regex: /近一周/, days: 7 },
      { regex: /近一月/, days: 30 },
      { regex: /近三天/, days: 3 },
      { regex: /最近一周/, days: 7 },
      { regex: /最近一个月/, days: 30 }
    ];
    
    for (const pattern of timePatterns) {
      const match = query.match(pattern.regex);
      if (match) {
        if (match[1]) {
          result.timeRange = parseInt(match[1]) * pattern.days;
        } else {
          result.timeRange = pattern.days;
        }
        break;
      }
    }
    
    // 5. 如果没有识别到事件类型，根据上下文推断
    if (result.eventTypes.length === 0) {
      // 如果提到"安全"，默认包含暴力事件和事故
      if (query.includes('安全') || query.includes('safety') || query.includes('security')) {
        result.eventTypes.push('violence', 'accident');
      }
      // 如果提到"法律"或"司法"，默认包含诉讼
      if (query.includes('法律') || query.includes('司法') || query.includes('legal') || query.includes('judicial')) {
        result.eventTypes.push('lawsuit');
      }
    }
    
    return result;
  }
  
  /**
   * 生成搜索关键词
   * @param {Object} parsed - 解析结果
   * @returns {Array} 关键词列表
   */
  generateKeywords(parsed) {
    const regionData = parsed.region ? DOMAIN_KNOWLEDGE.regions[parsed.region] : null;
    const targetData = parsed.target ? DOMAIN_KNOWLEDGE.targets[parsed.target] : null;
    const eventTypes = parsed.eventTypes.length > 0 ? parsed.eventTypes : ['violence', 'lawsuit', 'accident'];
    
    // 多桶分配：保证中英文均衡
    const buckets = { cn: [], en: [], local: [] };
    // 如果指定了具体国家，将其排在首位；同时构建英文名映射
    const priorityCountry = parsed.country;
    let priorityEnCountry = priorityCountry;
    // 如果中文国家名在地区列表里，找到对应的英文名
    if (priorityCountry && regionData) {
      const idx = regionData.countries.indexOf(priorityCountry);
      if (idx >= 0 && idx < regionData.enCountries.length) {
        priorityEnCountry = regionData.enCountries[idx];
      }
    }
    
    const topCountries = regionData 
      ? (priorityCountry 
          ? [priorityCountry, ...regionData.countries.filter(c => c !== priorityCountry).slice(0, 1)]
          : regionData.countries.slice(0, 2))
      : [];
    const topEnCountries = regionData
      ? (priorityCountry
          ? [priorityEnCountry, ...regionData.enCountries.filter(c => c !== priorityEnCountry).slice(0, 1)]
          : regionData.enCountries.slice(0, 2))
      : [];
    const cnTarget = targetData ? targetData.cn[0] : '';
    const enTarget = targetData ? targetData.en[0] : '';
    
    if (parsed.region) {
      // ===== 中文关键词 =====
      if (this.languagePriority.includes('cn')) {
        // 维度1: 具体国家+目标+事件（精准）
        for (const eType of eventTypes) {
          const evt = DOMAIN_KNOWLEDGE.eventTypes[eType];
          for (const country of topCountries.slice(0, 2)) {
            buckets.cn.push(`${country} ${cnTarget} ${evt.cn[0]}`);
            buckets.cn.push(`${country} ${cnTarget} ${evt.cn[1] || evt.cn[0]}`);
          }
        }
        
        // 维度2: 地区泛化搜索
        const regionName = parsed.regionName || topCountries[0];
        for (const eType of eventTypes) {
          const evt = DOMAIN_KNOWLEDGE.eventTypes[eType];
          buckets.cn.push(`${regionName} ${cnTarget} ${evt.cn[0]}`);
          buckets.cn.push(`${cnTarget} ${regionName}遇袭`);
          buckets.cn.push(`${regionName} ${cnTarget} 遭${evt.cn[1] || evt.cn[0]}`);
        }
        
        // 维度3: 反向视角（涉及中国公民的事件）
        buckets.cn.push(`${cnTarget} 海外 安全`);
        buckets.cn.push(`外交部 ${regionName} ${cnTarget}`);
        buckets.cn.push(`使馆 提醒 ${regionName}`);
      }
      
      // ===== 英文关键词 =====
      if (this.languagePriority.includes('en')) {
        for (const eType of eventTypes) {
          const evt = DOMAIN_KNOWLEDGE.eventTypes[eType];
          for (const country of topEnCountries.slice(0, 2)) {
            buckets.en.push(`${evt.en[0]} ${enTarget} ${country}`);
            buckets.en.push(`${enTarget} ${evt.en[1] || evt.en[0]} ${country}`);
            // 更口语化的搜索
            buckets.en.push(`${evt.en[0]} against ${enTarget} in ${country}`);
          }
        }
        
        // 泛化英文搜索
        const regionEnName = parsed.region === 'africa' ? 'Africa' : 
          parsed.region === 'southeast_asia' ? 'Southeast Asia' :
          parsed.region === 'middle_east' ? 'Middle East' : '';
        if (regionEnName) {
          for (const eType of eventTypes) {
            const evt = DOMAIN_KNOWLEDGE.eventTypes[eType];
            buckets.en.push(`${evt.en[0]} ${enTarget} ${regionEnName}`);
            buckets.en.push(`${enTarget} ${evt.en[1] || evt.en[0]} ${regionEnName}`);
          }
        }
        
        // 国际媒体常用表达
        buckets.en.push(`${enTarget} killed ${parsed.regionName || 'Africa'}`);
        buckets.en.push(`${enTarget} arrested ${parsed.regionName || 'Africa'}`);
        buckets.en.push(`${enTarget} kidnapped ${parsed.regionName || 'Africa'}`);
        buckets.en.push(`${enTarget} missing ${parsed.regionName || 'Africa'}`);
      }
      
      // ===== 本地语言关键词 =====
      if (this.includeLocal && regionData && regionData.languages) {
        const localLangs = regionData.languages.filter(l => !['en'].includes(l));
        for (const eType of eventTypes) {
          const evt = DOMAIN_KNOWLEDGE.eventTypes[eType];
          if (!evt.local) continue;
          for (const langCode of localLangs.slice(0, 2)) {
            // 通过映射表查找本地语言键名
            const localKey = DOMAIN_KNOWLEDGE.langCodeToLocalKey[langCode] || langCode;
            const terms = evt.local[localKey];
            if (terms) {
              buckets.local.push(`${terms[0]} ${enTarget}`);
            }
          }
        }
      }
    }
    
    // 去重并分配配额：中:英:本地 = 5:5:2（至少保证本地语言有2个配额）
    const cnUnique = [...new Set(buckets.cn)];
    const enUnique = [...new Set(buckets.en)];
    const localUnique = [...new Set(buckets.local)];
    
    // 本地语言优先分配
    const localQuota = Math.min(localUnique.length, Math.max(2, Math.floor(this.maxKeywords * 0.15)));
    const remainingForOthers = this.maxKeywords - localQuota;
    const cnQuota = Math.min(cnUnique.length, Math.ceil(remainingForOthers * 0.55));
    const enQuota = Math.min(enUnique.length, remainingForOthers - cnQuota);
    
    const result = [
      ...cnUnique.slice(0, cnQuota),
      ...enUnique.slice(0, enQuota),
      ...localUnique.slice(0, localQuota)
    ];
    
    console.error(`[KeywordAgent] 配额分配: cn=${cnQuota}/${cnUnique.length} en=${enQuota}/${enUnique.length} local=${localQuota}/${localUnique.length}`);
    
    return result;
  }
  
  /**
   * 生成组合
   */
  _generateCombinations(arr1, arr2, arr3) {
    const result = [];
    for (const a of arr1) {
      for (const b of arr2) {
        for (const c of arr3) {
          result.push([a, b, c]);
        }
      }
    }
    return result;
  }
  
  /**
   * 根据初步结果优化关键词
   * @param {Array} initialResults - 初步搜索结果
   * @param {Object} parsed - 原始解析结果
   * @returns {Array} 优化后的关键词
   */
  optimizeKeywords(initialResults, parsed) {
    const optimization = {
      add: [],      // 需要添加的关键词
      remove: [],   // 需要移除的关键词
      adjust: []    // 需要调整的关键词
    };
    
    // 分析初步结果
    const resultAnalysis = this._analyzeResults(initialResults);
    
    // 如果结果太少，放宽条件
    if (resultAnalysis.total < 5) {
      optimization.add.push('放宽地区范围');
      optimization.add.push('增加同义词');
    }
    
    // 如果结果太多但相关性低，收紧条件
    if (resultAnalysis.total > 50 && resultAnalysis.relevance < 0.3) {
      optimization.adjust.push('增加更具体的事件词');
      optimization.adjust.push('限定目标对象');
    }
    
    // 如果缺少国际来源
    if (resultAnalysis.intlSources < 3) {
      optimization.add.push('增加英文关键词');
      optimization.add.push('使用国际媒体术语');
    }
    
    return optimization;
  }
  
  /**
   * 分析搜索结果
   */
  _analyzeResults(results) {
    return {
      total: results.length,
      relevance: 0.5, // 简化计算
      intlSources: results.filter(r => r.sourceType === 'intl').length,
      officialSources: results.filter(r => r.sourceType === 'official').length
    };
  }
  
  /**
   * 主入口：从需求到关键词
   * @param {string} query - 用户需求
   * @returns {Object} 完整结果
   */
  process(query) {
    console.error(`[KeywordAgent] 解析需求: "${query}"`);
    
    // 1. 解析需求
    const parsed = this.parseRequirement(query);
    console.error(`[KeywordAgent] 解析结果:`, JSON.stringify(parsed, null, 2));
    
    // 2. 生成关键词
    const keywords = this.generateKeywords(parsed);
    console.error(`[KeywordAgent] 生成 ${keywords.length} 个关键词`);
    keywords.forEach((kw, i) => console.error(`  ${i+1}. ${kw}`));
    
    return {
      parsed,
      keywords,
      strategy: this.strategy,
      metadata: {
        region: parsed.region,
        target: parsed.target,
        eventTypes: parsed.eventTypes,
        timeRange: parsed.timeRange,
        languages: this.languagePriority
      }
    };
  }
}

// ============ 命令行接口 ============

function main() {
  const args = process.argv.slice(2);
  let query = '';
  let strategy = 'balanced';
  let maxKeywords = 14;
  
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--query' || args[i] === '-q') {
      query = args[i + 1];
      i++;
    } else if (args[i] === '--strategy' || args[i] === '-s') {
      strategy = args[i + 1];
      i++;
    } else if (args[i] === '--max' || args[i] === '-m') {
      maxKeywords = parseInt(args[i + 1]);
      i++;
    }
  }
  
  if (!query) {
    console.log('用法: node keyword-agent.cjs --query="非洲 中国公民 暴力事件" [--strategy=broad|balanced|precise] [--max=14]');
    console.log('\n示例:');
    console.log('  node keyword-agent.cjs --query="非洲 中国公民 暴力事件"');
    console.log('  node keyword-agent.cjs --query="东南亚 中资企业 安全事故" --strategy=precise');
    console.log('  node keyword-agent.cjs --query="中东 华人 诉讼" --strategy=broad --max=20');
    process.exit(1);
  }
  
  const agent = new KeywordAgent({ strategy, maxKeywords });
  const result = agent.process(query);
  
  // 输出JSON格式结果
  console.log(JSON.stringify(result, null, 2));
}

// 如果直接运行
if (require.main === module) {
  main();
}

// 导出模块
module.exports = { KeywordAgent, DOMAIN_KNOWLEDGE };
