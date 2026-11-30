import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { collectFacebook, collectInstagram, collectTikTok, analyze, configurationStatus, exportSheet, readJson, writeJson } from './lib.js';

const port = 3210;
const configFile = 'config.json';
const stateFile = 'data/state.json';
const tokenFile = 'data/tiktok-token.json';
let state = { running: false, lastSuccess: null, lastAttempt: null, error: null, data: null };
let config;

function localDay(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function save() {
  await writeJson(stateFile, { ...state, running: false });
}

async function runSync() {
  if (state.running) return;
  state.running = true;
  state.lastAttempt = new Date().toISOString();
  state.error = null;
  try {
    config = await readJson(configFile);
    if (!/^v\d+\.\d+$/.test(config.metaApiVersion || '')) throw new Error('metaApiVersion trong config.json không hợp lệ');
    const results = [];
    for (const [name, collect] of [['Facebook', collectFacebook], ['Instagram', collectInstagram], ['TikTok', c => collectTikTok(c, tokenFile)]]) {
      try { results.push(await collect(config)); }
      catch (error) { throw new Error(error.message.startsWith(`${name}:`) ? error.message : `${name}: ${error.message}`); }
    }
    const data = { updatedAt: new Date().toISOString(), videos: results.flatMap(r => r.videos), comments: results.flatMap(r => r.comments) };
    if (!data.videos.length) throw new Error('Không có video nào được trả về. Hãy kiểm tra ID tài khoản và quyền truy cập trước khi xuất dữ liệu.');
    data.analysis = await analyze(data.videos, config.google);
    await exportSheet(data, config.google);
    state.data = data;
    state.lastSuccess = new Date().toISOString();
  } catch (error) {
    state.error = error.code === 'ENOENT' && error.path === configFile ? 'Hãy tạo config.json từ config.example.json và hoàn tất thiết lập.' : error.message;
    console.error('Đồng bộ thất bại:', state.error);
  } finally {
    state.running = false;
    try { await save(); } catch (error) { state.error = `Không thể lưu trạng thái bảng điều khiển: ${error.message}`; console.error(state.error); }
  }
}

async function checkSchedule() {
  if (state.running) return;
  try {
    config = await readJson(configFile);
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(config.scheduleTime || '')) throw new Error('Hãy đặt scheduleTime trong config.json theo định dạng HH:MM (24 giờ).');
    const now = new Date();
    const [hour, minute] = config.scheduleTime.split(':').map(Number);
    const due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
    const completedToday = state.lastSuccess && localDay(new Date(state.lastSuccess)) === localDay(now);
    const attemptedRecently = state.lastAttempt && now - new Date(state.lastAttempt) < 60 * 60 * 1000;
    if (now >= due && !completedToday && !attemptedRecently) void runSync();
  } catch (error) {
    state.error = error.code === 'ENOENT' ? 'Hãy tạo config.json từ config.example.json và hoàn tất thiết lập.' : error.message;
  }
}

try {
  const saved = await readJson(stateFile);
  state = { ...state, ...saved, running: false };
} catch (error) {
  if (error.code !== 'ENOENT') console.error('Could not read saved dashboard state:', error.message);
}

const files = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['public/style.css', 'text/css; charset=utf-8']
};
const server = http.createServer(async (req, res) => {
  const host = req.headers.host;
  if (host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) { res.writeHead(403).end('Forbidden'); return; }
  const url = new URL(req.url, `http://${host}`);
  if (url.pathname === '/api/state' && req.method === 'GET') {
    let setup;
    try { setup = configurationStatus(await readJson(configFile)); }
    catch (error) {
      if (error.code !== 'ENOENT') console.error('Không thể đọc cấu hình:', error.message);
      setup = configurationStatus(null);
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify({ ...state, setup }));
    return;
  }
  if (url.pathname === '/api/sync' && req.method === 'POST') {
    if (req.headers.origin !== `http://${host}` || req.headers['content-type'] !== 'application/json') { res.writeHead(403).end('Forbidden'); return; }
    if (state.running) { res.writeHead(409).end('Đang có một lần đồng bộ'); return; }
    void runSync();
    res.writeHead(202, { 'Content-Type': 'application/json' }).end('{"started":true}');
    return;
  }
  if (req.method === 'GET' && files[url.pathname]) {
    try {
      const [path, type] = files[url.pathname];
      const contents = await readFile(path);
      res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'" }).end(contents);
    } catch { res.writeHead(500).end('Could not load application file'); }
    return;
  }
  res.writeHead(404).end('Not found');
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Dashboard: http://localhost:${port}`);
  void checkSchedule();
  setInterval(checkSchedule, 60 * 1000);
});
