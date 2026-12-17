/* ============================================================
 * module-chat.js
 * 「心栖校园（MindCampus）」AI 情绪陪伴对话模块
 * 负责人：符冰雅
 *
 * 运行环境：纯 HTML5 + Tailwind CSS (CDN) + 原生 JavaScript
 * 渲染容器：<section id="tab-chat">（由 index.html 提供）
 * 可选依赖：window.AppStore（所有调用均已做存在性判断，可独立调试）
 *
 * 核心功能：
 *   1. 欢迎区 + 4 个大学生高频倾诉场景快捷卡片
 *   2. AI 结构化思考过程可视化（情绪标签/场景徽章 + 可折叠步骤条 + 正文 + 推荐工具卡）
 *   3. 前端高危词前置拦截 -> 危机援助弹窗
 *   4. /api/chat 失败时自动降级为内置模拟数据，保证离线演示不白屏
 *   5. 输入框回车发送 / Shift+Enter 换行 / 一键清空 / 发送防连点
 * ============================================================ */

(function () {
  'use strict';

  /* ------------------------------------------------------------
   * 一、常量与配置
   * ------------------------------------------------------------ */
  var API_URL = '/api/chat';

  // 大学生高频倾诉场景快捷卡片
  var SCENE_CARDS = [
    { icon: 'book', hint: '担心复习不完', title: '期末复习', text: '期末复习进度落后，怕挂科影响绩点' },
    { icon: 'people', hint: '想和室友好好沟通', title: '宿舍相处', text: '宿舍作息不同步，又不好意思开口沟通' },
    { icon: 'case', hint: '还没想好下一步', title: '升学与实习', text: '看到同学都拿到实习或保研，我很焦虑迷茫' },
    { icon: 'cloud', hint: '最近总提不起劲', title: '情绪低落', text: '莫名其妙提不起劲，觉得自己什么都做不好' }
  ];

  // 接口等待阶段文案（用于优雅的动态加载态）
  var LOADING_STEPS = ['已发送', '等待回复', '正在准备回应'];

  /* ------------------------------------------------------------
   * 二、全局对象引用（做存在性判断，支持独立调试）
   * ------------------------------------------------------------ */
  var AppStore = (typeof window !== 'undefined' && window.AppStore && typeof window.AppStore === 'object')
    ? window.AppStore
    : null;

  function storeGetChatHistory() {
    if (AppStore && typeof AppStore.getChatHistory === 'function') {
      try { return AppStore.getChatHistory(); } catch (e) { return []; }
    }
    return [];
  }
  function storeSaveChatHistory(list) {
    if (AppStore && typeof AppStore.saveChatHistory === 'function') {
      try { AppStore.saveChatHistory(list); } catch (e) { /* 忽略 */ }
    }
  }
  function storeCheckLocalCrisis(text) {
    if (AppStore && typeof AppStore.checkLocalCrisis === 'function') {
      try { return !!AppStore.checkLocalCrisis(text); } catch (e) { return false; }
    }
    return false;
  }
  function storeOpenCrisisModal() {
    if (AppStore && typeof AppStore.openCrisisModal === 'function') {
      try { AppStore.openCrisisModal('detected'); return true; } catch (e) { return false; }
    }
    return false;
  }
  function storeSwitchTab(tabId) {
    if (AppStore && typeof AppStore.switchTab === 'function') {
      try { AppStore.switchTab(tabId); return true; } catch (e) { return false; }
    }
    return false;
  }

  /* ------------------------------------------------------------
   * 三、模块状态
   * ------------------------------------------------------------ */
  var messages = [];       // 本地对话记录（含结构化的 AI 回复）
  var isSending = false;   // 发送中防连点标志
  var currentRequest = null;
  var confirmTimer = null;
  var composing = false;
  var loadingTimer = null; // 加载动画定时器
  var container = null;    // <section id="tab-chat">
  var messagesEl = null;   // 消息列表容器
  var inputEl = null;      // 输入框
  var sendBtn = null;
  var clearBtn = null;      // 发送按钮

  /* ------------------------------------------------------------
   * 四、工具函数
   * ------------------------------------------------------------ */
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function scrollToBottom() {
    if (container.classList.contains('hidden')) return;
    requestAnimationFrame(function () {
      if (!container.classList.contains('hidden')) {
        document.getElementById('mc-composer-end').scrollIntoView({ block: 'end' });
      }
    });
  }

  /* ------------------------------------------------------------
   * 五、离线演示兜底：内置模拟 JSON
   *    当 /api/chat 调用失败（如未配 API Key）时使用，
   *    保证页面不白屏、能完整演示结构化渲染效果。
   * ------------------------------------------------------------ */
  var FALLBACK_SCENES = [
    {
      keys: ['期末', '复习', '挂科', '绩点', '考试', '考不好', '不及格', '背书'],
      data: {
        isCrisis: false,
        emotion: '学业焦虑',
        emotionLevel: 4,
        scene: '期末与绩点压力',
        steps: [
          '情绪识别：检测到高频紧张、失控与自我怀疑',
          '场景匹配：高校考试周学业压力典型情境',
          '策略调用：共情接纳 + 拆分最小复习目标 + 4-7-8 呼吸降噪'
        ],
        reply: '听起来，期末的复习进度让你现在有点喘不过气来。担心挂科、怕影响绩点，这种紧绷是很多同学在考试周都会经历的，它说明你其实很在乎、也很想做好。我们不妨先把“复习不完”这件大事，拆成一个今天就能完成的、很小的一步——比如只整理某一章的重点。允许自己先完成最小的一步，你已经在努力了。',
        recommendedTool: { type: 'breathing', title: '试着做 1 分钟 4-7-8 呼吸训练', desc: '先让紧绷的身体慢下来，再回到书桌前' },
        dailyQuote: '允许自己今天只完成最小的一步，你已经很努力了。'
      }
    },
    {
      keys: ['宿舍', '作息', '室友', '舍友', '睡眠', '熄灯', '吵'],
      data: {
        isCrisis: false,
        emotion: '人际困扰',
        emotionLevel: 3,
        scene: '宿舍作息与人际边界',
        steps: [
          '情绪识别：检测到憋闷、委屈与不敢表达的顾虑',
          '场景匹配：宿舍作息不同步引发的边界困扰',
          '策略调用：情绪安抚 + 非暴力沟通三步法引导'
        ],
        reply: '作息不同步又不好意思开口，这种憋在心里的小委屈，时间久了确实会累积成疲惫。你不是在“找麻烦”，你只是在照顾自己的睡眠和状态，这是完全正当的需要。可以试试非暴力沟通的方式：先讲事实（“最近我睡得比较早”），再讲感受（“有点担心休息不好”），最后提一个具体的小请求。很多时候，温和地说出来，对方反而更容易配合。',
        recommendedTool: { type: 'cbt', title: '用 CBT 转念，放下“说了会尴尬”的担心', desc: '把脑海里的预判拆开看一看' },
        dailyQuote: '温和而清楚地表达需求，是善待自己也善待他人。'
      }
    },
    {
      keys: ['实习', '保研', 'offer', '同学', '就业', '秋招', '比较', '羡慕', '迷茫'],
      data: {
        isCrisis: false,
        emotion: '就业迷茫',
        emotionLevel: 4,
        scene: '同辈比较与职业规划压力',
        steps: [
          '情绪识别：检测到焦虑、迷茫与比较带来的自我怀疑',
          '场景匹配：实习/保研/秋招阶段的同辈压力',
          '策略调用：正常化感受 + 聚焦自身节奏 + 具体行动建议'
        ],
        reply: '看到身边的同学陆续有了着落，自己却还在迷茫，这种感觉真的很不好受。但每个人的起点、节奏和机会都不同，用别人的“高光时刻”来对照自己的“进行时”，往往会放大焦虑。与其盯着别人，不如回到自己身上：你真正想要的方向是什么？哪怕还不清晰，也可以先迈出一小步——改一版简历、投一份实习、和一位学长聊聊。一步步走，路会慢慢清晰。',
        recommendedTool: { type: 'cbt', title: '用 CBT 转念，把“我落后了”重新写一遍', desc: '识别比较带来的认知偏差' },
        dailyQuote: '你的人生有自己的时区，不必和任何人抢跑。'
      }
    },
    {
      keys: ['提不起劲', '做不好', '没意思', '低落', '难受', '崩溃', '累', '无意义', '什么都'],
      data: {
        isCrisis: false,
        emotion: '情绪低落',
        emotionLevel: 4,
        scene: '情绪疲惫与自我价值感',
        steps: [
          '情绪识别：检测到持续低能量与自我否定倾向',
          '场景匹配：情绪疲惫期的动力低谷',
          '策略调用：去病理化安抚 + 降低自我要求 + 温柔行动提示'
        ],
        reply: '莫名提不起劲、觉得自己什么都做不好，这种状态本身就很消耗人。请先别急着责怪自己“不够努力”——情绪的低谷和身体的疲惫一样，需要被照顾，而不是被批评。今天可以先不要求自己“振作”，只做一件很小、很轻的事：出门晒晒太阳、喝一杯温水、把乱糟糟的桌子收拾一小块。你的价值从来不取决于“做得好不好”，而在于你这个人本身。',
        recommendedTool: { type: 'breathing', title: '做一次 4-7-8 呼吸，给情绪一个出口', desc: '什么都不用想，只跟着呼吸的节奏' },
        dailyQuote: '你不需要今天就好起来，只需要今天温柔地陪着自己。'
      }
    }
  ];

  var FALLBACK_GENERIC = {
    isCrisis: false,
    emotion: '情绪波动',
    emotionLevel: 3,
    scene: '校园日常情绪困扰',
    steps: [
      '情绪识别：捕捉到你此刻的烦闷与疲惫',
      '场景匹配：校园生活中的常见情绪困扰',
      '策略调用：共情陪伴 + 情绪命名 + 呼吸降噪'
    ],
    reply: '谢谢你愿意把此刻的感受说出来，这本身就是很勇敢的一步。情绪没有对错，它会来，也会慢慢过去。此刻如果觉得累，就先不要急着解决什么，允许自己停下来喘口气。我会一直在这里陪着你，你可以再多说一点，我们一起慢慢理一理。',
    recommendedTool: { type: 'breathing', title: '做一次 4-7-8 呼吸，让紧绷慢下来', desc: '跟随呼吸的节奏，给自己一分钟安静' },
    dailyQuote: '情绪会来，也会过去，而你并不孤单。'
  };

  function buildFallbackReply(userText) {
    var text = String(userText || '');
    for (var i = 0; i < FALLBACK_SCENES.length; i++) {
      var scene = FALLBACK_SCENES[i];
      for (var j = 0; j < scene.keys.length; j++) {
        if (text.indexOf(scene.keys[j]) !== -1) {
          return scene.data;
        }
      }
    }
    return FALLBACK_GENERIC;
  }

  /* ------------------------------------------------------------
   * 六、界面渲染
   * ------------------------------------------------------------ */

  function icon(name) {
    return '<svg class="icon" aria-hidden="true"><use href="#icon-' + name + '"/></svg>';
  }

  function sceneButtons() {
    return SCENE_CARDS.map(function (scene) {
      return '<button type="button" class="mc-scene-btn" data-scene="' + escapeHtml(scene.text) + '">' +
        '<span class="mc-scene-icon">' + icon(scene.icon) + '</span>' +
        '<span class="action-copy"><strong>' + scene.title + '</strong><small>' + scene.hint + '</small></span>' +
        icon('return') + '</button>';
    }).join('');
  }

  function renderUserMessage(content) {
    var el = document.createElement('div');
    el.className = 'mc-bubble mc-user-bubble';
    el.textContent = content; // 用 textContent 防 XSS
    messagesEl.appendChild(el);
  }

  function renderCrisisTip() {
    var el = document.createElement('div');
    el.className = 'mc-crisis-tip';
    el.innerHTML = '如果你此刻需要支持，可以先联系身边可信任的人。' +
      '<button type="button" data-reopen-help>查看人工求助方式</button>';
    messagesEl.appendChild(el);
  }

  // 渲染纯文本的 AI 消息（兼容 store.js 初始欢迎语等只有 content 字段的记录）
  function renderPlainAssistant(content) {
    var el = document.createElement('div');
    el.className = 'mc-bubble mc-ai-bubble';
    el.textContent = content;
    messagesEl.appendChild(el);
  }

  function renderAssistantMessage(data) {
    var el = document.createElement('div');
    el.className = 'mc-bubble mc-ai-bubble';

    var stepsHtml = (Array.isArray(data.steps) && data.steps.length)
      ? '<details class="mc-steps">' +
          '<summary>回应要点</summary>' +
          '<ol>' + data.steps.map(function (s) { return '<li>' + escapeHtml(s) + '</li>'; }).join('') + '</ol>' +
        '</details>'
      : '';

    var toolHtml = '';
    var tool = data.recommendedTool;
    if (tool && (tool.type === 'breathing' || tool.type === 'cbt')) {
      toolHtml =
        '<div class="mc-tool-card">' +
          '<div>' +
            '<div class="mc-tool-title">' + escapeHtml(tool.title || '推荐自助小练习') + '</div>' +
            '<div class="mc-tool-desc">' + escapeHtml(tool.desc || '') + '</div>' +
          '</div>' +
          '<button type="button" class="mc-tool-btn" data-tool-type="' + escapeHtml(tool.type) + '">去练习 →</button>' +
        '</div>';
    }

    var quoteHtml = data.dailyQuote
      ? '<p class="mc-quote">“' + escapeHtml(data.dailyQuote) + '”</p>'
      : '';

    el.innerHTML =
      '<div style="margin-bottom:4px;">' +
        '<span class="mc-badge mc-badge-emotion">' + escapeHtml(data.emotion || '情绪') + '</span> ' +
        '<span class="mc-badge mc-badge-scene">' + escapeHtml(data.scene || '校园日常') + '</span>' +
      '</div>' +
      (data.isFallback || data.source === 'demo' ? '<span class="mc-source">演示应答 · 当前未取得 AI 回复</span>' : '') +
      '<p class="mc-reply">' + escapeHtml(data.reply || '') + '</p>' +
      stepsHtml +
      toolHtml +
      quoteHtml;

    messagesEl.appendChild(el);
  }

  // 渲染优雅的三阶段加载态
  function renderLoading() {
    var el = document.createElement('div');
    el.className = 'mc-bubble mc-ai-bubble';
    el.id = 'mc-loading-bubble';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-label', '正在等待回复');
    var rows = LOADING_STEPS.map(function (s, i) {
      return '<div class="mc-loading-row' + (i === 0 ? ' active' : '') + '" data-step="' + i + '">' +
        '<span class="mc-dot"></span><span>' + s + '</span>' +
        (i < LOADING_STEPS.length - 1 ? '<span style="margin-left:auto; color:#ddd;">⋯</span>' : '') +
      '</div>';
    }).join('');
    el.innerHTML = rows;
    messagesEl.appendChild(el);
    scrollToBottom();

    // 循环切换三个阶段的文案
    var step = 0;
    loadingTimer = setInterval(function () {
      step = (step + 1) % LOADING_STEPS.length;
      var rowsEl = el.querySelectorAll('.mc-loading-row');
      rowsEl.forEach(function (row, idx) {
        if (idx === step) { row.classList.add('active'); } else { row.classList.remove('active'); }
      });
    }, 900);
  }

  function removeLoading() {
    if (loadingTimer) { clearInterval(loadingTimer); loadingTimer = null; }
    var bubble = document.getElementById('mc-loading-bubble');
    if (bubble && bubble.parentNode) { bubble.parentNode.removeChild(bubble); }
  }

  function renderAll(scroll) {
    var hasMessages = messages.length > 0;
    container.querySelector('.mc-hero').hidden = hasMessages;
    container.querySelector('.mc-welcome').hidden = hasMessages;
    container.querySelector('.mc-thread-head').hidden = !hasMessages;
    container.querySelector('.mc-chat-card').classList.toggle('mc-conversation', hasMessages);
    container.querySelector('.mc-layout').classList.toggle('mc-active-layout', hasMessages);
    clearBtn.hidden = !hasMessages;
    messagesEl.hidden = !hasMessages;
    messagesEl.innerHTML = hasMessages
      ? '<details class="mc-quick"><summary>换个话题</summary><div class="mc-scene-grid">' + sceneButtons() + '</div></details>'
      : '';

    messages.forEach(function (message) {
      if (message.role === 'user') {
        renderUserMessage(message.content);
      } else if (message.isCrisisLocal || message.isCrisis) {
        renderCrisisTip();
      } else if (message.reply) {
        renderAssistantMessage(message);
      } else if (message.content) {
        renderPlainAssistant(message.content);
      }
    });
    if (scroll) scrollToBottom();
  }

  /* ------------------------------------------------------------
   * 七、发送逻辑
   * ------------------------------------------------------------ */
  function setSending(sending) {
    isSending = sending;
    sendBtn.disabled = sending;
    sendBtn.setAttribute('aria-label', sending ? '等待回复' : '发送');
    sendBtn.setAttribute('aria-busy', String(sending));
  }

  function send(text) {
    if (isSending) return;
    text = String(text || '').trim().slice(0, 1500);
    if (!text) return;

    inputEl.value = '';
    resizeInput();
    resetConfirmation();

    if (storeCheckLocalCrisis(text)) {
      messages.push({ role: 'user', content: text });
      messages.push({ role: 'assistant', isCrisisLocal: true });
      storeSaveChatHistory(messages);
      renderAll(true);
      storeOpenCrisisModal();
      return;
    }

    messages.push({ role: 'user', content: text });
    storeSaveChatHistory(messages);
    renderAll(true);
    setSending(true);
    renderLoading();

    var payload = messages.filter(function (message, index) {
      if (message.role === 'user') {
        var next = messages[index + 1];
        return !(next && (next.isCrisisLocal || next.isCrisis)) && !storeCheckLocalCrisis(message.content);
      }
      return !message.isCrisisLocal && !message.isCrisis && (message.reply || message.content);
    }).slice(-10).map(function (message) {
      return { role: message.role, content: String(message.reply || message.content || '').trim().slice(0, 1500) };
    }).filter(function (message) { return message.content; });

    callApi(payload, text);
  }

  async function callApi(payloadMessages, rawText) {
    var controller = new AbortController();
    currentRequest = controller;
    var timeout = setTimeout(function () { controller.abort(); }, 15000);
    var data;
    try {
      var response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: payloadMessages }),
        signal: controller.signal
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      data = await response.json();
      if (data?.isCrisis !== true && (typeof data?.reply !== 'string' || !data.reply.trim())) {
        throw new Error('Invalid reply');
      }
    } catch (error) {
      data = { ...buildFallbackReply(rawText), source: 'demo' };
    } finally {
      clearTimeout(timeout);
    }
    if (currentRequest !== controller) return;
    currentRequest = null;
    removeLoading();
    setSending(false);

    var message = {
      role: 'assistant',
      isCrisis: data.isCrisis === true,
      emotion: data.emotion,
      emotionLevel: data.emotionLevel,
      scene: data.scene,
      steps: Array.isArray(data.steps) ? data.steps : [],
      reply: data.reply,
      recommendedTool: data.recommendedTool,
      dailyQuote: data.dailyQuote,
      source: data.source
    };
    messages.push(message);
    storeSaveChatHistory(messages);
    renderAll(document.activeElement !== inputEl);
    if (message.isCrisis && !container.classList.contains('hidden')) storeOpenCrisisModal();
  }

  function resizeInput() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 132) + 'px';
  }

  function resetConfirmation() {
    clearTimeout(confirmTimer);
    confirmTimer = null;
    clearBtn.setAttribute('aria-pressed', 'false');
    clearBtn.textContent = '清空对话';
  }

  /* ------------------------------------------------------------
   * 八、事件绑定与初始化
   * ------------------------------------------------------------ */
  function bindEvents() {
    container.addEventListener('click', function (event) {
      var scene = event.target.closest('[data-scene]');
      if (scene) {
        inputEl.value = scene.dataset.scene;
        resizeInput();
        inputEl.focus();
        return;
      }
      if (event.target.closest('[data-reopen-help]')) {
        storeOpenCrisisModal();
        return;
      }
      var tool = event.target.closest('[data-tool-type]');
      if (tool) {
        if (tool.dataset.toolType === 'cbt' && window.ToolsModule) {
          window.ToolsModule.focusCbt();
        } else if (window.ToolsModule) {
          window.ToolsModule.focusBreathing();
        } else {
          storeSwitchTab('tools');
        }
      }
    });

    document.getElementById('mc-form').addEventListener('submit', function (event) {
      event.preventDefault();
      if (!composing) send(inputEl.value);
    });
    inputEl.addEventListener('compositionstart', function () { composing = true; });
    inputEl.addEventListener('compositionend', function () { composing = false; });
    inputEl.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || event.shiftKey || composing || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      send(inputEl.value);
    });
    inputEl.addEventListener('input', resizeInput);

    clearBtn.addEventListener('click', function () {
      if (!messages.length) return;
      if (!confirmTimer) {
        clearBtn.setAttribute('aria-pressed', 'true');
        clearBtn.textContent = '确认清空';
        confirmTimer = setTimeout(resetConfirmation, 5000);
        return;
      }
      resetConfirmation();
      var request = currentRequest;
      currentRequest = null;
      if (request) request.abort();
      removeLoading();
      setSending(false);
      messages = [];
      inputEl.value = '';
      storeSaveChatHistory(messages);
      renderAll();
      resizeInput();
      window.scrollTo(0, 0);
      container.querySelector('.mc-hero h1').focus({ preventScroll: true });
    });
  }

  function init() {
    container = document.getElementById('tab-chat');
    if (!container) return;
    container.innerHTML =
      '<div class="mc-layout">' +
        '<div class="mc-chat-card">' +
          '<div class="mc-hero">' +
            '<img src="assets/campus-lakeside.webp" width="1440" height="810" alt="阳光洒过校园湖边的树荫小路" fetchpriority="high">' +
            '<div class="mc-hero-copy">' +
              '<h1 tabindex="-1">今天，你还好吗？</h1>' +
              '<p>期末的压力、宿舍的小事，或是说不清的心情，都可以聊聊。</p>' +
            '</div>' +
          '</div>' +
          '<header class="mc-thread-head" hidden><h1>AI 陪伴</h1></header>' +
          '<div id="mc-messages" class="mc-messages" role="log" aria-label="对话消息" hidden></div>' +
          '<form id="mc-form" class="mc-input-bar">' +
            '<div class="mc-form-row glass">' +
              '<textarea id="mc-input" class="mc-chat-input" rows="1" maxlength="1500" enterkeyhint="send" aria-label="写下此刻的感受" placeholder="写下此刻的感受…"></textarea>' +
              '<button type="submit" id="mc-send" class="mc-send-btn" aria-label="发送">' + icon('up') + '</button>' +
            '</div>' +
            '<div class="mc-input-meta"><p>' + icon('lock') +
              '<span>对话可能由 DeepSeek 处理，请勿填写个人信息。</span></p>' +
              '<button type="button" id="mc-clear" class="mc-clear-btn" aria-pressed="false" hidden>清空对话</button>' +
            '</div>' +
          '</form>' +
          '<div id="mc-composer-end" aria-hidden="true"></div>' +
        '</div>' +
        '<section class="mc-welcome"><h2>从一个话题聊起</h2>' +
          '<div class="mc-scene-grid">' + sceneButtons() + '</div>' +
        '</section>' +
        '<aside class="mc-side-card" aria-label="其他情绪支持方式">' +
          '<h2>照顾自己</h2>' +
          '<div class="mc-actions">' +
            '<button type="button" class="mc-side-action" data-tab="diary">' +
              '<span class="mc-scene-icon">' + icon('edit') + '</span>' +
              '<span class="action-copy"><strong>写情绪日记</strong><small>记录心情，回看变化</small></span>' + icon('next') +
            '</button>' +
            '<button type="button" class="mc-side-action" data-tool-type="breathing">' +
              '<span class="mc-scene-icon">' + icon('wind') + '</span>' +
              '<span class="action-copy"><strong>做一轮呼吸练习</strong><small>跟随 4-7-8 节奏放松</small></span>' + icon('next') +
            '</button>' +
          '</div>' +
        '</aside>' +
      '</div>';

    messagesEl = document.getElementById('mc-messages');
    inputEl = document.getElementById('mc-input');
    sendBtn = document.getElementById('mc-send');
    clearBtn = document.getElementById('mc-clear');

    var history = storeGetChatHistory().filter(function (message) {
      return message && (message.role === 'user' || message.role === 'assistant');
    });
    if (history.some(function (message) { return message.role === 'user'; })) messages = history;

    bindEvents();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
