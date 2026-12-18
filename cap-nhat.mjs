// Lấy bài đã đăng, bài đang hẹn và số liệu từ Buffer, ghi vào data.json cho trang web.
// Chạy trên GitHub Actions. Mã truy cập nằm trong secret BUFFER_API_KEY, không ghi vào file nào.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';

const KEY = process.env.BUFFER_API_KEY;
const ORG = '6b20b1d7e17bb87b75806281';
// Chỉ lấy 3 kênh đang dùng từ 18/12/2026: Instagram mincharie.22, Threads mincharie.22, Facebook Min Charie.
// Bài của trang Facebook cũ không tính nữa.
const KENH_DUNG = ['6b24b092b77058c0400883f9', '6b24b05bb77058c040087f36', '6b24b033b77058c040087adf'];
const MOT_GIO = 3600000;

if (!KEY) throw new Error('Chưa có secret BUFFER_API_KEY trong phần cài đặt của GitHub.');

// Loại bài (story hay bài thường) nằm trong metadata. Nếu Buffer không nhận phần này thì lấy lại không có nó.
const META = 'metadata { __typename ... on InstagramPostMetadata { type } ... on FacebookPostMetadata { type } }';
const Q_DANG = `query BaiDaDang($org: OrganizationId!, $after: String) {
  posts(first: 50, after: $after, input: { organizationId: $org, filter: { status: [sent] } }) {
    edges { node {
      id text sentAt channelId channelService externalLink metricsUpdatedAt
      assets { thumbnail mimeType }
      metrics { type value }
      ${META}
    } }
    pageInfo { hasNextPage endCursor }
  }
}`;

const Q_HEN = `query BaiDangHen($org: OrganizationId!, $after: String) {
  posts(first: 50, after: $after, input: { organizationId: $org, filter: { status: [scheduled] } }) {
    edges { node { id dueAt channelId channelService ${META} } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const laStory = (p) => p.metadata?.type === 'story';

async function hoiBuffer(query, after) {
  const r = await fetch('https://api.buffer.com', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { org: ORG, after } }),
  });
  if (r.status === 401) throw new Error('Buffer từ chối mã truy cập. Mã có thể đã hết hạn: hãy tạo lại rồi cập nhật secret BUFFER_API_KEY.');
  if (!r.ok) throw new Error(`Buffer trả về lỗi ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  if (j.errors?.length) throw new Error('Buffer báo lỗi: ' + j.errors.map((e) => e.message).join('; '));
  return j.data.posts;
}

async function layHetMot(query) {
  const ds = [];
  let after = null;
  do {
    const trang = await hoiBuffer(query, after);
    ds.push(...trang.edges.map((e) => e.node));
    after = trang.pageInfo.hasNextPage ? trang.pageInfo.endCursor : null;
  } while (after);
  return ds;
}

async function layHet(query) {
  try {
    return await layHetMot(query);
  } catch (e) {
    if (/từ chối mã/.test(e.message)) throw e;
    console.warn('Không lấy được loại bài, lấy lại không có phần này: ' + e.message);
    return layHetMot(query.replace(META, ''));
  }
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

const cu = JSON.parse(await readFile('data.json', 'utf8').catch(() => '{"bai":[]}'));
const tatCa = await layHet(Q_DANG);
const posts = tatCa.filter((p) => KENH_DUNG.includes(p.channelId));
// Buffer không trả bài nào trong khi trước đó đã có bài của kênh mới: nhiều khả năng lỗi tạm, giữ dữ liệu cũ.
if (!tatCa.length && cu.bai.some((x) => KENH_DUNG.includes(x.kenhId))) throw new Error('Buffer không trả về bài nào. Giữ nguyên dữ liệu cũ.');

// Bài đang hẹn chỉ để trang biết bài nào đã nạp vào Buffer; lỗi ở đây không làm hỏng phần số liệu.
let hen = cu.hen || [];
try {
  hen = (await layHet(Q_HEN))
    .filter((p) => KENH_DUNG.includes(p.channelId))
    .map((p) => ({ id: p.id, kenh: p.channelService, luc: p.dueAt, ...(laStory(p) && { story: true }) }))
    .sort((x, y) => String(x.luc).localeCompare(String(y.luc)));
} catch (e) {
  console.warn('Không lấy được danh sách bài đang hẹn, giữ danh sách cũ: ' + e.message);
}

await mkdir('anh', { recursive: true });
const daCo = await readdir('anh');
const bai = [];
for (const p of posts) {
  const a = p.assets?.[0];
  // Số lấy ngay sau khi đăng luôn là 0, nên coi như chưa có số liệu.
  const coSo = p.metrics?.length && p.metricsUpdatedAt && p.sentAt && new Date(p.metricsUpdatedAt) - new Date(p.sentAt) >= MOT_GIO;
  bai.push({
    id: p.id,
    kenh: p.channelService,
    kenhId: p.channelId,
    ...((laStory(p) || cu.bai.find((x) => x.id === p.id)?.story) && { story: true }),
    loai: !a ? 'Bài chữ' : (a.mimeType || '').startsWith('video') ? 'Video' : p.assets.length > 1 ? 'Nhiều ảnh' : 'Ảnh',
    luc: p.sentAt,
    noidung: p.text || '',
    link: p.externalLink || cu.bai.find((x) => x.id === p.id)?.link || null,
    anh: await layAnh(p.id, a?.thumbnail, daCo),
    so: coSo ? Object.fromEntries(p.metrics.filter((m) => Number.isFinite(m.value)).map((m) => [m.type, m.value])) : null,
    capso: coSo ? p.metricsUpdatedAt : null,
  });
}
bai.sort((x, y) => String(y.luc).localeCompare(String(x.luc)));
await writeFile('data.json', JSON.stringify({ capnhat: new Date().toISOString(), bai, hen }, null, 1) + '\n');
console.log(`Đã cập nhật ${bai.length} bài đã đăng (${bai.filter((b) => b.so).length} bài có số liệu), ${hen.length} bài đang hẹn.`);
