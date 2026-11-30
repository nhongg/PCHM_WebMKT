const $ = id => document.getElementById(id);
const format = value => value == null ? '—' : new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const setupLabels = {
  scheduleTime: 'Giờ đồng bộ',
  metaApiVersion: 'Phiên bản Meta API',
  pageId: 'ID Trang Facebook',
  pageAccessToken: 'Token Trang Facebook',
  accountId: 'ID tài khoản Instagram',
  accessToken: 'Token Instagram',
  clientKey: 'Client Key TikTok',
  clientSecret: 'Client Secret TikTok',
  refreshToken: 'Refresh Token TikTok',
  researchClientKey: 'Research Client Key',
  researchClientSecret: 'Research Client Secret',
  spreadsheetId: 'ID Google Sheet',
  serviceAccountFile: 'Tệp service account',
  geminiApiKey: 'API Key Gemini',
  geminiModel: 'Tên mô hình Gemini'
};
function cell(text, className) {
  const el = document.createElement('td');
  el.textContent = text;
  if (className) el.className = className;
  return el;
}
function renderSetup(services) {
  const panel = $('setup-panel');
  const list = $('setup-list');
  if (!services?.length || services.every(service => service.complete)) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  list.replaceChildren();
  for (const service of services) {
    const item = document.createElement('div');
    item.className = `setup-item ${service.complete ? 'complete' : ''}`;
    const heading = document.createElement('div');
    heading.className = 'setup-item-heading';
    const name = document.createElement('strong');
    name.textContent = service.name;
    const badge = document.createElement('span');
    badge.className = 'setup-state';
    badge.textContent = service.complete ? 'ĐÃ CẤU HÌNH' : 'CHƯA XONG';
    heading.append(name, badge);
    const detail = document.createElement('p');
    detail.textContent = service.complete
      ? 'Thông tin bắt buộc đã có.'
      : `Thiếu: ${service.missing.map(field => setupLabels[field] || field).join(', ')}.`;
    item.append(heading, detail);
    list.append(item);
  }
}
function render(state) {
  const data = state.data;
  renderSetup(state.setup);
  $('sync').disabled = state.running;
  $('sync').textContent = state.running ? 'Đang đồng bộ…' : '↻  Đồng bộ ngay';
  $('status').className = `notice ${state.error ? 'error' : data ? 'success' : ''}`;
  $('status').textContent = state.running ? 'Đang đồng bộ. Quá trình này có thể mất vài phút.' : state.error ? `Lỗi: ${state.error}` : data ? `Đồng bộ lần cuối lúc ${new Date(state.lastSuccess).toLocaleString('vi-VN')}. Tự động đồng bộ hằng ngày khi ứng dụng đang chạy.` : 'Hoàn tất các mục cấu hình bên dưới, sau đó đồng bộ các tài khoản.';
  if (!data) return;
  $('total-videos').textContent = format(data.videos.length);
  $('total-views').textContent = data.videos.some(v => v.views != null) ? format(data.videos.reduce((sum, v) => sum + (v.views ?? 0), 0)) : '—';
  $('total-comments').textContent = format(data.comments.length);
  $('analysis-text').textContent = data.analysis;
  $('analysis-text').classList.remove('empty');
  $('video-count').textContent = `${format(data.videos.length)} VIDEO`;
  const list = $('video-list');
  list.replaceChildren();
  const sorted = [...data.videos].sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  for (const video of sorted) {
    const row = document.createElement('tr');
    const title = document.createElement('td');
    const link = document.createElement('a');
    const safeUrl = (() => { try { const u = new URL(video.url); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } })();
    link.textContent = video.description || `Video ${video.id}`;
    if (safeUrl) { link.href = safeUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; }
    title.append(link);
    row.append(title, cell(video.platform, 'platform'), cell(format(video.views)), cell(format(video.likes)), cell(format(video.commentCount)));
    list.append(row);
  }
}
async function refresh() {
  try {
    const response = await fetch('/api/state', { cache: 'no-store' });
    if (!response.ok) throw new Error('Không thể tải trạng thái bảng điều khiển');
    render(await response.json());
  } catch (error) { $('status').className = 'notice error'; $('status').textContent = error.message; }
}
$('sync').addEventListener('click', async () => {
  $('sync').disabled = true;
  try {
    const response = await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!response.ok) throw new Error(await response.text());
  } catch (error) { $('status').className = 'notice error'; $('status').textContent = error.message; }
  await refresh();
});
refresh();
setInterval(refresh, 3000);
