/**
 * server.js — 心栖校园 (MindCampus) 本地免安装轻量服务
 * 负责：静态文件托管、.env 环境变量读取、POST /api/chat 代理转发与危机兜底
 * 特性：纯原生 Node.js（无需执行 npm install，直接 node server.js 开箱即跑）
 * 作者：吴磊
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { getChatResponse, MAX_BODY_BYTES } = require('./lib/chat.cjs');

// 1. 原生解析 .env 文件（无需安装 dotenv 依赖）
function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      content.split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
          const idx = trimmed.indexOf('=');
          const key = trimmed.substring(0, idx).trim();
          const val = trimmed.substring(idx + 1).trim().replace(/^["']|["']$/g, '');
          if (!process.env[key]) {
            process.env[key] = val;
          }
        }
      });
      console.log('✅ 已成功从 .env 加载环境变量配置');
    } catch (err) {
      console.warn('⚠️ 读取 .env 失败:', err.message);
    }
  } else {
    console.log('💡 未检测到 .env 文件，可在需要接入真实 DeepSeek Key 时创建');
  }
}

loadEnv();

const PORT = parseInt(process.env.PORT || '3000', 10);

const STATIC_FILES = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/assets/site.css', 'text/css; charset=utf-8'],
  ['/assets/campus-lakeside.webp', 'image/webp'],
  ['/assets/fonts/instrument-sans-latin.woff2', 'font/woff2'],
  ['/assets/fonts/source-serif-4-latin.woff2', 'font/woff2'],
  ...['store', 'module-chat', 'module-diary', 'module-tools', 'glass-motion'].map(name =>
    ['/js/' + name + '.js', 'application/javascript; charset=utf-8'])
]);

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

async function handleChatApi(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: '请使用 POST' });
    return;
  }

  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.resume();
        sendJson(res, 413, { error: '消息过长' });
        return;
      }
      chunks.push(chunk);
    }
  } catch {
    return;
  }

  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {
    sendJson(res, 400, { error: '请求 JSON 无效' });
    return;
  }
  const result = await getChatResponse(body);
  sendJson(res, result.status, result.body);
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(req.url.split('?')[0]); } catch {
    res.writeHead(400).end();
    return;
  }

  if (pathname === '/api/chat') {
    await handleChatApi(req, res);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  const type = STATIC_FILES.get(pathname);
  if (!type) {
    res.writeHead(404).end('404 Not Found');
    return;
  }

  try {
    const content = await fs.promises.readFile(path.join(__dirname, pathname.slice(1)));
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': content.length });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch {
    res.writeHead(404).end('404 Not Found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('心栖校园已启动 http://localhost:' + PORT);
});
