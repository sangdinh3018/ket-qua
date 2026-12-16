// Soạn báo cáo hằng ngày từ data.json và lịch trong index.html, rồi gửi qua Telegram.
// Chạy trên GitHub Actions. Mã bot nằm trong secret TELEGRAM_BOT_TOKEN, người nhận trong TELEGRAM_CHAT_ID.
// Chạy thử trên máy, chỉ in ra, không gửi: node bao-cao.mjs --xem
import { readFile, writeFile } from 'node:fs/promises';

const XEM = process.argv.includes('--xem');
const TOKEN = process.env.TELEGRAM_BOT_TOKEN, CHAT = process.env.TELEGRAM_CHAT_ID;
const TRANG = 'https://sangdinh3018.github.io/ket-qua/';
const MUI = 'Asia/Ho_Chi_Minh';

if (!XEM && (!TOKEN || !CHAT)) {
  console.log('Chưa có secret TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID, bỏ qua báo cáo.');
  process.exit(0);
}

const { capnhat, bai } = JSON.parse(await readFile('data.json', 'utf8'));
const html = await readFile('index.html', 'utf8');

// Lịch: mỗi dòng trong khối const LICH là một bài dạng JSON.
const khoiLich = html.match(/const LICH = \[\n([\s\S]*?)\n\];/);
if (!khoiLich) throw new Error('Không thấy khối LICH trong index.html.');
const LICH = khoiLich[1].split(',\n').map((d) => JSON.parse(d));

// Số đọc trực tiếp trên Facebook (khối const FB), dùng như trang: số nào mới hơn thì lấy.
const khoiFB = html.match(/const FB = \{luc: '([^']+)', so: \{\n([\s\S]*?)\n\}\};/);
const FB = { luc: khoiFB?.[1], so: {} };
for (const [, id, s] of (khoiFB?.[2] || '').matchAll(/'([0-9a-f]{24})': \{([^}]*)\}/g)) {
  FB.so[id] = Object.fromEntries(s.split(',').map((x) => x.split(':')).map(([k, v]) => [k, Number(v)]));
}
for (const b of bai) {
  if (FB.so[b.id] && (!b.so || !b.capso || new Date(FB.luc) > new Date(b.capso))) b.so = { ...b.so, ...FB.so[b.id] };
}

const phan = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: MUI, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
const ngayVN = (d) => { const p = phan(d); return `${p.year}-${p.month}-${p.day}`; };
const gioVN = (d) => { const p = phan(d); return `${p.hour}:${p.minute}`; };
const ngayNgan = (s) => s.slice(8, 10) + '/' + s.slice(5, 7);
const so = (n) => new Intl.NumberFormat('vi-VN').format(n);
const lam = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nguoiXem = (b) => (b.so ? (b.so.reach ?? b.so.views ?? 0) : 0);
const tuongTac = (b) => (b.so ? ['reactions', 'comments', 'shares', 'reposts'].reduce((t, k) => t + (b.so[k] || 0), 0) : 0);
const lucLich = (r) => new Date(`${r.ngay}T${r.gio}:00+07:00`);
const KENH = { facebook: 'Facebook', tiktok: 'TikTok', instagram: 'Instagram', threads: 'Threads' };

// Ghép bài trên Buffer với lịch như trang: cùng link, hoặc cùng kênh và lệch không quá 30 phút.
const lichCua = (b) => LICH.find((r) => (r.link && b.link === r.link) || (b.kenh === r.kenh.toLowerCase() && Math.abs(new Date(b.luc) - lucLich(r)) <= 18e5));
const tenBai = (b) => { const r = lichCua(b); return r ? `${r.ma} · ${r.chude}` : (b.noidung.split('\n')[0] || 'Bài không có chữ'); };
const dongSo = (b) => b.so
  ? `👀 ${so(nguoiXem(b))} người xem · ❤️ ${so(b.so.reactions || 0)} · 💬 ${so(b.so.comments || 0)} · ↗️ ${so(b.so.shares || 0)}`
  : 'Chưa có số liệu (bài mới thường có số sau khoảng một ngày)';

const bayGio = new Date(), homNay = ngayVN(bayGio);
const mai = ngayVN(new Date(bayGio.getTime() + 864e5));
const dong = [`<b>📊 Min Charie: báo cáo ngày ${ngayNgan(homNay)}</b>`, `Số liệu cập nhật lúc ${gioVN(new Date(capnhat))} ${ngayNgan(ngayVN(new Date(capnhat)))}`, ''];

// Bài đã lên hôm nay.
const daDang = bai.filter((b) => ngayVN(new Date(b.luc)) === homNay).sort((x, y) => String(x.luc).localeCompare(String(y.luc)));
dong.push(`<b>✅ Hôm nay đã đăng: ${daDang.length} bài</b>`);
for (const b of daDang) {
  dong.push(`• ${gioVN(new Date(b.luc))} ${KENH[b.kenh] || b.kenh} · ${lam(tenBai(b))}`);
  dong.push(`   ${dongSo(b)}`);
  if (b.link) dong.push(`   <a href="${lam(b.link)}">Mở bài</a>`);
}
if (!daDang.length) dong.push('• Chưa có bài nào lên hôm nay.');

// Bài trong lịch hôm nay mà chưa thấy lên.
const len = new Set(bai.map((b) => lichCua(b)?.ma).filter(Boolean));
const sot = LICH.filter((r) => r.ngay === homNay && !len.has(r.ma) && r.tt !== 'Đã đăng' && lucLich(r) < bayGio);
if (sot.length) {
  dong.push('', `<b>⚠️ Trong lịch hôm nay nhưng chưa lên: ${sot.length} bài</b>`);
  for (const r of sot) dong.push(`• ${r.gio} ${r.kenh} · ${lam(r.ma)} · ${lam(r.tt)}`);
}

// Tổng tất cả bài và thay đổi so với báo cáo trước.
const truoc = JSON.parse(await readFile('bao-cao.json', 'utf8').catch(() => 'null'));
const tong = { xem: bai.reduce((s, b) => s + nguoiXem(b), 0), tt: bai.reduce((s, b) => s + tuongTac(b), 0), bai: bai.length };
const doi = (k) => (truoc && truoc[k] != null && tong[k] !== truoc[k] ? ` (${tong[k] > truoc[k] ? '+' : ''}${so(tong[k] - truoc[k])})` : '');
dong.push('', `<b>📈 Tổng ${so(tong.bai)} bài đã đăng</b>`, `👀 ${so(tong.xem)} người xem${doi('xem')} · 💬 ${so(tong.tt)} tương tác${doi('tt')}`);
if (truoc) dong.push(`<i>So với báo cáo ngày ${ngayNgan(truoc.ngay)}</i>`);
const top = bai.filter((b) => b.so).sort((x, y) => nguoiXem(y) - nguoiXem(x))[0];
if (top) dong.push(`🏆 Nhiều người xem nhất: ${lam(tenBai(top))} (${so(nguoiXem(top))})`);

// Lịch ngày mai.
const ngayMai = LICH.filter((r) => r.ngay === mai).sort((x, y) => x.gio.localeCompare(y.gio));
dong.push('', `<b>📅 Ngày mai ${ngayNgan(mai)}: ${ngayMai.length} bài</b>`);
for (const r of ngayMai) dong.push(`• ${r.gio} ${r.kenh} · ${lam(r.ma)} · ${lam(r.tt)}`);
if (!ngayMai.length) dong.push('• Không có bài nào trong lịch.');
const canDuyet = ngayMai.filter((r) => ['Chờ duyệt', 'Cần kiểm tra ảnh', 'Cần sửa'].includes(r.tt)).length;
if (canDuyet) dong.push(`👉 ${canDuyet} bài cần bạn duyệt trước khi đăng.`);

dong.push('', `🔗 <a href="${TRANG}">Xem chi tiết trên trang kết quả</a>`);
let tin = dong.join('\n');
if (tin.length > 4000) tin = tin.slice(0, 3990) + '\n…';

if (XEM) {
  console.log(tin);
  process.exit(0);
}

const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chat_id: CHAT, text: tin, parse_mode: 'HTML', disable_web_page_preview: true }),
});
const j = await r.json().catch(() => ({}));
if (!j.ok) {
  if (r.status === 401) throw new Error('Telegram từ chối mã bot. Kiểm tra lại secret TELEGRAM_BOT_TOKEN.');
  if (r.status === 403 || r.status === 400) throw new Error(`Telegram không gửi được (${j.description || r.status}). Bạn cần mở bot và bấm Start, và kiểm tra TELEGRAM_CHAT_ID.`);
  throw new Error(`Telegram báo lỗi ${r.status}: ${j.description || ''}`);
}
await writeFile('bao-cao.json', JSON.stringify({ ngay: homNay, ...tong }) + '\n');
console.log('Đã gửi báo cáo qua Telegram.');
