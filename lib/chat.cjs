/** 本地服务与 Vercel 共用的对话处理（基于吴磊原实现）。 */

const CRISIS_KEYWORDS = [
  '自杀', '自残', '割腕', '跳楼', '服毒', '不想活了', '结束生命',
  '活着没意思', '离开这个世界', '吃安眠药', '上吊', '想死', '绝望厌世',
  '去死', '轻生', '杀了我', '想要死掉', '准备跳下去', '伤害自己', '活不下去'
];

function checkCrisis(text) {
  if (!text || typeof text !== 'string') return false;
  const lower = text.toLowerCase();
  return CRISIS_KEYWORDS.some(kw => lower.includes(kw));
}

function getCrisisSafetyResponse() {
  return {
    source: "crisis",
    isCrisis: true,
    emotion: "危机求助",
    emotionLevel: 5,
    scene: "紧急心理危机干预",
    steps: [
      "风险识别：检测到高危心理危机或自伤冲动",
      "暂停自动对话，优先查看人工求助渠道",
      "资源对接：查看专业心理援助热线"
    ],
    reply: "我能深切感受到你此刻承受的痛苦和重量，但请务必记住你的生命无比珍贵。AI 无法替代真实世界中专业老师与医生的关怀，请立刻拨打 12355 或全国统一心理援助热线 12356，允许专业倾听者在这个艰难时刻陪你一起渡过。",
    recommendedTool: {
      type: "none",
      title: "请优先拨打紧急求助电话",
      desc: "寻求现实生活中的老师或医生支持"
    },
    dailyQuote: "黑夜再漫长，也请给明天的太阳一个升起的机会。"
  };
}

// 兜底回复（用于未配置 API Key 或网络波动时的优雅演示）
function getFallbackResponse(userMessage) {
  let emotion = "学业焦虑";
  let toolType = "breathing";
  let toolTitle = "做 1 分钟 4-7-8 呼吸减压";
  let toolDesc = "先让紧绷的身体与神经慢下来";

  if (userMessage.includes("宿舍") || userMessage.includes("室友") || userMessage.includes("朋友")) {
    emotion = "人际困扰";
    toolType = "cbt";
    toolTitle = "尝试 CBT 思维转念练习";
    toolDesc = "重新审视自己对他人的认知预设";
  } else if (userMessage.includes("实习") || userMessage.includes("找工作") || userMessage.includes("offer") || userMessage.includes("未来")) {
    emotion = "未来迷茫";
    toolType = "cbt";
    toolTitle = "尝试认知重构小练习";
    toolDesc = "打破“同辈比较”的自我内耗思维";
  }

  return {
    source: "demo",
    isCrisis: false,
    emotion: emotion,
    emotionLevel: 3,
    scene: "校园生活与成长挑战",
    steps: [
      "情绪识别：捕捉到困惑与压力信号",
      "场景定位：高校日常学业与人际作息压力",
      "认知疏导：温柔共情接纳 + 建议自助减压工具"
    ],
    reply: "听起来这段经历确实让你感到不轻松。大学生面对繁重的课业、人际与未来的不确定性，感到紧绷是非常正常的生理与心理反应。请允许自己先停下来喘口气，今天哪怕只向前挪动一小步，也已经非常了不起了。",
    recommendedTool: {
      type: toolType,
      title: toolTitle,
      desc: toolDesc
    },
    dailyQuote: "允许自己做一片随风舒展的落叶，不必时时刻刻紧绷。"
  };
}

const SYSTEM_PROMPT = `你是一位面向中国大学生的非诊断型 AI 心理情绪支持专家「心栖伙伴」。
你的职责：
1. 用温柔、平等、接纳、无说教的口吻倾听大学生的苦恼（如期末考试绩点压力、考研考公、秋招春招就业迷茫、宿舍生活人际摩擦、情感恋爱等）。
2. 绝对不做任何医学或精神病理诊断，严禁使用“抑郁症”、“焦虑症”、“双相”等临床诊断词汇。
3. 融入认知行为疗法（CBT）轻量化引导与共情倾听技巧，帮助同学识别认知扭曲，引导自我接纳。
4. 如果用户表达当下自伤意图或紧迫人身危险，返回 isCrisis: true。其他回复必须输出严格符合规范的 JSON（不要包含 Markdown 代码块）。

JSON 字段要求：
{
  "isCrisis": false,
  "emotion": "2-4字情绪标签，如'学业焦虑'、'人际烦躁'、'自我怀疑'、'考研压力'",
  "emotionLevel": 1至5的整数（1最轻微，5最强烈）,
  "scene": "简短场景概括，如'期末考试周绩点焦虑'、'宿舍作息不和'",
  "steps": [
    "第一步分析：情绪识别",
    "第二步分析：场景归因",
    "第三步分析：CBT认知策略"
  ],
  "reply": "100-180字之间温和共情的中文回复，认可对方感受并给出轻量积极转念引导",
  "recommendedTool": {
    "type": "breathing" | "cbt" | "none",
    "title": "建议尝试的具体工具标题",
    "desc": "一句话理由"
  },
  "dailyQuote": "不超过20字的治愈寄语金句"
}`;

const MAX_BODY_BYTES = 80 * 1024;

function prepareMessages(body) {
  if (!Array.isArray(body?.messages) || body.messages.length > 12) return null;
  const messages = body.messages;
  const valid = messages.every(message =>
    (message?.role === 'user' || message?.role === 'assistant') &&
    typeof message.content === 'string' && message.content.trim() &&
    message.content.length <= 2000
  );
  if (!valid || messages.at(-1)?.role !== 'user') return null;
  return messages.slice(-10).map(({ role, content }) => ({ role, content: content.trim() }));
}

async function getChatResponse(body) {
  const messages = prepareMessages(body);
  if (!messages) return { status: 400, body: { error: '请提供有效的对话消息' } };

  const userText = messages.at(-1).content;
  if (checkCrisis(userText)) return { status: 200, body: getCrisisSafetyResponse() };

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey || apiKey === 'your_deepseek_api_key_here') {
    return { status: 200, body: getFallbackResponse(userText) };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8500);
  try {
    const upstream = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + apiKey
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: 'deepseek-flash',
        thinking: { type: 'disabled' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          ...messages.filter(message => message.role !== 'user' || !checkCrisis(message.content))
        ],
        response_format: { type: 'json_object' },
        temperature: 0.7,
        max_tokens: 800
      })
    });
    if (!upstream.ok) {
      console.warn('[chat] DeepSeek 返回 HTTP', upstream.status);
      return { status: 200, body: getFallbackResponse(userText) };
    }

    const data = await upstream.json();
    const result = JSON.parse(data.choices?.[0]?.message?.content || '');
    if (result?.isCrisis === true) return { status: 200, body: getCrisisSafetyResponse() };
    if (typeof result?.reply !== 'string' || !result.reply.trim()) {
      throw new Error('invalid-reply');
    }
    return { status: 200, body: { ...result, source: 'deepseek' } };
  } catch (error) {
    console.warn('[chat] AI 回复不可用，使用演示应答', controller.signal.aborted ? 'timeout' : 'upstream');
    return { status: 200, body: getFallbackResponse(userText) };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { getChatResponse, MAX_BODY_BYTES };
