// Lấy các bài đã đăng và số liệu từ Buffer, ghi vào data.json cho trang web.
// Chạy trên GitHub Actions. Mã truy cập nằm trong secret BUFFER_API_KEY, không ghi vào file nào.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';

const KEY = process.env.BUFFER_API_KEY;
const ORG = '6b20b1d7e17bb87b75806281';
const MOT_GIO = 3600000;
const CHI_SO = ['reach', 'views', 'impressions', 'reactions', 'comments', 'shares', 'reposts', 'saves', 'clicks'];

if (!KEY) throw new Error('Chưa có secret BUFFER_API_KEY trong phần cài đặt của GitHub.');

const QUERY = `query BaiDaDang($org: OrganizationId!, $after: String) {
  posts(first: 50, after: $after, input: { organizationId: $org, filter: { status: [sent] } }) {
    edges { node {
      id text sentAt channelService externalLink metricsUpdatedAt
      assets { thumbnail mimeType }
      metrics { type value }
    } }
    pageInfo { hasNextPage endCursor }
  }
}`;

async function hoiBuffer(after) {
  const r = await fetch('https://api.buffer.com', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { org: ORG, after } }),
  });
  if (r.status === 401) throw new Error('Buffer từ chối mã truy cập. Mã có thể đã hết hạn: hãy tạo lại rồi cập nhật secret BUFFER_API_KEY.');
  if (!r.ok) throw new Error(`Buffer trả về lỗi ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  if (j.errors?.length) throw new Error('Buffer báo lỗi: ' + j.errors.map((e) => e.message).join('; '));
  return j.data.posts;
}

// Giữ một bản ảnh riêng, vì link ảnh của Buffer có thể hết hạn.
async function layAnh(id, url, daCo) {
  const cu = daCo.find((f) => f.startsWith(id + '.'));
  if (cu) return 'anh/' + cu;
  if (!url) return null;
  try {
    const r = await fetch(url);
    const duoi = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[(r.headers.get('content-type') || '').split(';')[0]];
    if (!r.ok || !duoi) return null;
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length > 5e6) return null;
    await writeFile(`anh/${id}.${duoi}`, b);
    return `anh/${id}.${duoi}`;
  } catch (e) {
    console.warn(`Không tải được ảnh của bài ${id}: ${e.message}`);
    return null;
  }
}

const posts = [];
let after = null;
do {
  const trang = await hoiBuffer(after);
  posts.push(...trang.edges.map((e) => e.node));
  after = trang.pageInfo.hasNextPage ? trang.pageInfo.endCursor : null;
} while (after);

const cu = JSON.parse(await readFile('data.json', 'utf8').catch(() => '{"bai":[]}'));
if (!posts.length && cu.bai.length) throw new Error('Buffer không trả về bài nào. Giữ nguyên dữ liệu cũ.');

await mkdir('anh', { recursive: true });
const daCo = await readdir('anh');
const bai = [];
for (const p of posts) {
  const a = p.assets?.[0];
  // Số lấy ngay sau khi đăng luôn là 0, nên coi như chưa có số liệu.
  const coSo = p.metrics && p.metricsUpdatedAt && p.sentAt && new Date(p.metricsUpdatedAt) - new Date(p.sentAt) >= MOT_GIO;
  bai.push({
    id: p.id,
    kenh: p.channelService,
    loai: !a ? 'Bài chữ' : (a.mimeType || '').startsWith('video') ? 'Video' : 'Ảnh',
    luc: p.sentAt,
    noidung: p.text || '',
    link: p.externalLink || cu.bai.find((x) => x.id === p.id)?.link || null,
    anh: await layAnh(p.id, a?.thumbnail, daCo),
    so: coSo ? Object.fromEntries(p.metrics.filter((m) => CHI_SO.includes(m.type)).map((m) => [m.type, m.value])) : null,
    capso: coSo ? p.metricsUpdatedAt : null,
  });
}
bai.sort((x, y) => String(y.luc).localeCompare(String(x.luc)));
await writeFile('data.json', JSON.stringify({ capnhat: new Date().toISOString(), bai }, null, 1) + '\n');
console.log(`Đã cập nhật ${bai.length} bài, ${bai.filter((b) => b.so).length} bài có số liệu.`);
