// Soạn báo cáo hằng ngày từ data.json và lịch trong index.html, rồi gửi qua Telegram.
// Chạy trên GitHub Actions. Mã bot nằm trong secret TELEGRAM_BOT_TOKEN, người nhận trong TELEGRAM_CHAT_ID.
// Chạy thử trên máy, chỉ in ra, không gửi: node bao-cao.mjs --xem
import { readFile, writeFile } from 'node:fs/promises';

const XEM = process.argv.includes('--xem');
const TOKEN = process.env.TELEGRAM_BOT_TOKEN, CHAT = process.env.TELEGRAM_CHAT_ID;
const TRANG = 'https://sangdinh3018.github.io/ket-qua/';
const MUI = 'Asia/Ho_Chi_Minh';
// Đổi số này khi đổi cách tính tổng, để báo cáo không so với số tính theo cách cũ.
const BAN = 3;

if (!XEM && (!TOKEN || !CHAT)) {
  console.log('Chưa có secret TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID, bỏ qua báo cáo.');
  process.exit(0);
}

const data = JSON.parse(await readFile('data.json', 'utf8'));
const capnhat = data.capnhat, bai = data.bai || [], hen = data.hen || [];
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
const lay = (b, ...k) => { if (!b.so) return 0; for (const x of k) if (Number.isFinite(b.so[x])) return b.so[x]; return 0; };
const nguoiXem = (b) => lay(b, 'reach', 'views', 'impressions');
const tuongTac = (b) => (b.so ? ['likes', 'reactions', 'comments', 'replies', 'shares', 'reposts', 'quotes'].reduce((t, k) => t + (b.so[k] || 0), 0) : 0);
const lucLich = (r) => new Date(`${r.ngay}T${r.gio}:00+07:00`);
const KENH = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads' };

// Ghép bài trên Buffer với lịch như trang: cùng kênh và lệch không quá 30 phút.
// Story chỉ ghép với story, bài chính chỉ ghép với bài chính.
const laStory = (b) => !!b.story || /\/stories\//.test(b.link || '');
const khop = (r, ds) => ds.find((x) => x.kenh === r.kenh.toLowerCase() && laStory(x) === !!r.story && Math.abs(new Date(x.luc) - lucLich(r)) <= 18e5);
const lichCua = (b) => LICH.find((r) => khop(r.kenh === 'Story' ? { ...r, kenh: 'Instagram', story: true } : r, [b]));
const tenBai = (b) => { const r = lichCua(b); return r ? r.chude : (b.noidung.split('\n').find((x) => x.trim()) || 'Bài không có chữ'); };
// Story xét theo kênh Instagram (Buffer đăng story lên cả Instagram và Facebook).
const trangThai = (r) => {
  const x = r.kenh === 'Story' ? { ...r, kenh: 'Instagram', story: true } : r;
  return khop(x, bai) ? 'đã lên' : khop(x, hen) ? 'Buffer đã hẹn' : r.kenh === 'Story' ? 'story chưa nạp, cần mở Claude nạp' : 'CHƯA NẠP vào Buffer';
};
const dongSo = (b) => b.so
  ? `👀 ${so(nguoiXem(b))} người xem · ❤️ ${so(lay(b, 'likes', 'reactions'))} · 💬 ${so(lay(b, 'replies', 'comments'))} · ↗️ ${so(lay(b, 'shares', 'reposts'))}`
  : 'Chưa có số liệu (bài mới thường có số sau khoảng một ngày)';

const bayGio = new Date(), homNay = ngayVN(bayGio);
// Báo cáo sáng (trước 12 giờ): tổng kết hôm qua, lịch hôm nay. Báo cáo tối: tổng kết hôm nay, lịch ngày mai.
const SANG = Number(phan(bayGio).hour) < 12;
const ngayXem = SANG ? ngayVN(new Date(bayGio.getTime() - 864e5)) : homNay;
const mai = SANG ? homNay : ngayVN(new Date(bayGio.getTime() + 864e5));
const tenXem = SANG ? 'Hôm qua' : 'Hôm nay', tenKe = SANG ? 'Hôm nay' : 'Ngày mai';
const dong = [`<b>📊 Min Charie: báo cáo ${SANG ? 'sáng' : 'tối'} ${ngayNgan(homNay)}</b>`, `Số liệu cập nhật lúc ${gioVN(new Date(capnhat))} ${ngayNgan(ngayVN(new Date(capnhat)))}`, ''];

// Bài đã lên trong ngày được tổng kết.
// Story chỉ đếm gộp một dòng, để tin không quá dài.
const caNgay = bai.filter((b) => ngayVN(new Date(b.luc)) === ngayXem).sort((x, y) => String(x.luc).localeCompare(String(y.luc)));
const daDang = caNgay.filter((b) => !laStory(b)), storyNgay = caNgay.filter(laStory);
dong.push(`<b>✅ ${tenXem} ${ngayNgan(ngayXem)} đã đăng: ${daDang.length} bài</b>`);
if (storyNgay.length) dong.push(`📸 Story đã lên: ${storyNgay.length} (Instagram ${storyNgay.filter((b) => b.kenh === 'instagram').length} · Facebook ${storyNgay.filter((b) => b.kenh === 'facebook').length})`);
for (const b of daDang) {
  dong.push(`• ${gioVN(new Date(b.luc))} ${KENH[b.kenh] || b.kenh} · ${lam(tenBai(b))}`);
  dong.push(`   ${dongSo(b)}`);
  if (b.link) dong.push(`   <a href="${lam(b.link)}">Mở bài</a>`);
}
if (!daDang.length) dong.push('• Không có bài nào lên.');

// Bài trong lịch của ngày đó, đến giờ trước lần lấy số liệu mà chưa thấy lên (Story chị đăng tay nên không tính).
// So với giờ lấy số chứ không phải giờ gửi, để bài vừa đến giờ sau lần lấy số không bị báo nhầm.
const sot = LICH.filter((r) => r.ngay === ngayXem && r.kenh !== 'Story' && !khop(r, bai) && lucLich(r) < new Date(new Date(capnhat).getTime() - 6e5));
if (sot.length) {
  dong.push('', `<b>⚠️ Trong lịch ${tenXem.toLowerCase()} nhưng chưa lên: ${sot.length} bài</b>`);
  for (const r of sot) dong.push(`• ${r.gio} ${r.kenh} · ${lam(r.chude)}`);
}

// Tổng các bài trong tuần của lịch (Buffer còn giữ bài cũ của tài khoản, không tính vào đây) và thay đổi so với báo cáo trước.
const NGAY = LICH.map((r) => r.ngay).sort();
const TU = new Date(`${NGAY[0]}T00:00:00+07:00`), DEN = new Date(new Date(`${NGAY[NGAY.length - 1]}T00:00:00+07:00`).getTime() + 864e5);
const tuan = bai.filter((b) => !laStory(b) && new Date(b.luc) >= TU && new Date(b.luc) < DEN);
let truoc = JSON.parse(await readFile('bao-cao.json', 'utf8').catch(() => 'null'));
if (truoc && (truoc.ban !== BAN || truoc.tu !== NGAY[0])) truoc = null;
const tong = { xem: tuan.reduce((s, b) => s + nguoiXem(b), 0), tt: tuan.reduce((s, b) => s + tuongTac(b), 0), bai: tuan.length };
const doi = (k) => (truoc && truoc[k] != null && tong[k] !== truoc[k] ? ` (${tong[k] > truoc[k] ? '+' : ''}${so(tong[k] - truoc[k])})` : '');
dong.push('', `<b>📈 Tuần ${ngayNgan(NGAY[0])}–${ngayNgan(NGAY[NGAY.length - 1])}: ${so(tong.bai)} bài đã đăng</b>`, `👀 ${so(tong.xem)} người xem${doi('xem')} · 💬 ${so(tong.tt)} tương tác${doi('tt')}`);
if (truoc) dong.push(`<i>So với báo cáo ngày ${ngayNgan(truoc.ngay)}</i>`);
const top = tuan.filter((b) => b.so).sort((x, y) => nguoiXem(y) - nguoiXem(x))[0];
if (top) dong.push(`🏆 Nhiều người xem nhất: ${KENH[top.kenh] || top.kenh} · ${lam(tenBai(top))} (${so(nguoiXem(top))})`);

// Lịch ngày kế tiếp, kèm bài đó đã nạp vào Buffer chưa.
const ngayMai = LICH.filter((r) => r.ngay === mai).sort((x, y) => x.gio.localeCompare(y.gio));
dong.push('', `<b>📅 ${tenKe} ${ngayNgan(mai)}: ${ngayMai.length} bài</b>`);
for (const r of ngayMai) dong.push(`• ${r.gio} ${r.kenh} · ${lam(r.chude)} · ${trangThai(r)}`);
if (!ngayMai.length) dong.push('• Không có bài nào trong lịch.');
const storyMai = hen.filter((h) => laStory(h) && ngayVN(new Date(h.luc)) === mai);
if (storyMai.length) dong.push(`📸 Buffer đang hẹn ${storyMai.length} story (Instagram ${storyMai.filter((h) => h.kenh === 'instagram').length} · Facebook ${storyMai.filter((h) => h.kenh === 'facebook').length})`);
const chuaNap = ngayMai.filter((r) => r.kenh !== 'Story' && !khop(r, bai) && !khop(r, hen)).length;
if (chuaNap) dong.push(`👉 ${chuaNap} bài chưa nạp vào Buffer: cần chị duyệt nội dung trước.`);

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
await writeFile('bao-cao.json', JSON.stringify({ ngay: homNay, ban: BAN, tu: NGAY[0], ...tong }) + '\n');
console.log('Đã gửi báo cáo qua Telegram.');
