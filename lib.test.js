import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectFacebook, collectInstagram, collectTikTok, analyze, configurationStatus, exportSheet, readJson } from './lib.js';

function reply(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('configuration status reports missing values without exposing secrets', () => {
  const status = configurationStatus({
    scheduleTime: '09:00',
    metaApiVersion: 'v27.0',
    facebook: { pageId: 'page', pageAccessToken: 'secret' },
    instagram: { accountId: '', accessToken: '' },
    tiktok: {},
    google: {}
  });
  assert.equal(status.find(item => item.name === 'Facebook').complete, true);
  assert.deepEqual(status.find(item => item.name === 'Instagram').missing, ['accountId', 'accessToken']);
  assert.doesNotMatch(JSON.stringify(status), /secret/);
});

test('Meta collection follows pagination, preserves unavailable views and collects top-level comments', async t => {
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  global.fetch = async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('/page/feed')) return reply({ data: [{ id: 'post', message: 'A video', attachments: { data: [{ media_type: 'video_inline', target: { id: 'vid' } }] } }] });
    if (url.pathname.endsWith('/vid/video_insights')) return reply({ data: [{ name: 'total_video_views', values: [{ value: 42 }] }] });
    if (url.pathname.endsWith('/post/comments')) return reply({ data: [{ message: 'hello' }] });
    if (url.pathname.endsWith('/ig/media') && !url.searchParams.has('after')) return reply({ data: [{ id: 'igvid', media_type: 'VIDEO', caption: 'Hi' }], paging: { next: 'https://graph.facebook.com/v27.0/ig/media?after=next' } });
    if (url.pathname.endsWith('/ig/media')) return reply({ data: [{ id: 'photo', media_type: 'IMAGE' }] });
    if (url.pathname.endsWith('/igvid/insights')) return reply({ data: [] });
    if (url.pathname.endsWith('/igvid/comments')) return reply({ data: [{ text: 'nice' }] });
    throw new Error(`Unexpected request: ${url}`);
  };
  const config = { metaApiVersion: 'v27.0', facebook: { pageId: 'page', pageAccessToken: 'token' }, instagram: { accountId: 'ig', accessToken: 'token' } };
  const fb = await collectFacebook(config);
  const ig = await collectInstagram(config);
  assert.equal(fb.videos[0].views, 42);
  assert.equal(fb.comments[0].text, 'hello');
  assert.equal(ig.videos.length, 1);
  assert.equal(ig.videos[0].views, null);
  assert.equal(ig.comments[0].text, 'nice');
});

test('TikTok rotates refresh token and sends large video IDs without loss of precision', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'social-insights-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  let commentBody;
  global.fetch = async (input, options) => {
    const url = String(input);
    if (url.endsWith('/v2/oauth/token/')) {
      return reply(options.body.get('grant_type') === 'refresh_token' ? { access_token: 'user', refresh_token: 'rotated' } : { access_token: 'research' });
    }
    if (url.includes('/v2/video/list/')) return reply({ data: { videos: [{ id: '7250000000000000123', create_time: 1700000000, view_count: 7 }], has_more: false }, error: { code: 'ok' } });
    if (url.includes('/v2/research/video/comment/list/')) { commentBody = options.body; return reply({ data: { comments: [{ text: 'Great' }], has_more: false }, error: { code: 'ok' } }); }
    throw new Error(`Unexpected request: ${url}`);
  };
  const tokenFile = join(dir, 'token.json');
  const data = await collectTikTok({ tiktok: { clientKey: 'key', clientSecret: 'secret', refreshToken: 'old', researchClientKey: 'rk', researchClientSecret: 'rs' } }, tokenFile);
  assert.match(commentBody, /"video_id":7250000000000000123/);
  assert.equal(data.videos[0].id, '7250000000000000123');
  assert.equal(data.comments[0].text, 'Great');
  assert.equal((await readJson(tokenFile)).refreshToken, 'rotated');
});

test('Gemini receives only video fields, never viewer comment text', async t => {
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  let sent;
  global.fetch = async (url, options) => { sent = JSON.parse(options.body); return reply({ candidates: [{ content: { parts: [{ text: 'Try tutorials.' }] } }] }); };
  const result = await analyze([{ id: '1', platform: 'TikTok', description: 'Tutorial', views: 10, comments: ['private viewer comment'] }], { geminiApiKey: 'key', geminiModel: 'model' });
  assert.equal(result, 'Try tutorials.');
  assert.doesNotMatch(JSON.stringify(sent), /private viewer comment/);
  assert.match(JSON.stringify(sent), /Tutorial/);
  assert.match(sent.contents[0].parts[0].text, /trả lời hoàn toàn bằng tiếng Việt/);
});

test('Sheets snapshot uses one atomic batch and treats external text as literal text', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'social-insights-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const credentialPath = join(dir, 'account.json');
  await writeFile(credentialPath, JSON.stringify({ client_email: 'test@example.com', private_key: privateKey }));
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  const batches = [];
  global.fetch = async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') return reply({ access_token: 'token' });
    if (url.includes('?fields=')) return reply({ sheets: ['Videos', 'Comments', 'Analysis'].map((title, sheetId) => ({ properties: { title, sheetId, gridProperties: { rowCount: 1, columnCount: 26 } } })) });
    if (url.endsWith(':batchUpdate')) { batches.push(JSON.parse(options.body)); return reply({}); }
    throw new Error(`Unexpected request: ${url}`);
  };
  await exportSheet({ updatedAt: 'today', analysis: 'analysis', videos: [{ platform: 'TikTok', id: '123', description: '=1+1', views: null }], comments: [{ platform: 'TikTok', videoId: '123', text: '=IMPORTXML()', published: '' }] }, { spreadsheetId: 'id', serviceAccountFile: credentialPath });
  assert.equal(batches.length, 1);
  const updates = batches[0].requests.filter(r => r.updateCells);
  assert.equal(updates.length, 3);
  assert.deepEqual(updates[0].updateCells.rows[1].values[2].userEnteredValue, { stringValue: '=1+1' });
  assert.deepEqual(updates[1].updateCells.rows[1].values[2].userEnteredValue, { stringValue: '=IMPORTXML()' });
  assert.equal(batches[0].requests.filter(r => r.appendDimension).length, 3);
});
