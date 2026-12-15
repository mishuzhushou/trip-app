// 行程文本解析器 —— 从小程序 parseTrip 云函数完整移植（Node 版，去掉云依赖）
// 支持：火车/航班订单短信、携程截图版式、纯约车文本兜底、乘机人识别、共享航班合并
// 输出 parseText(text) => [{date, weekday, type:'train'|'flight'|'car', flightNo(航班) / trainNo(火车),
//   depCity, depStation, depTime, arrCity, arrStation, arrTime, seat, raw}]
// 另导出 matchExecName(text, execList) —— 按名单匹配高管（精确→称呼→OCR模糊→乘机人→姓氏）
const U = require('./util');

const TRAIN_RE = /[GCDKTZ]\d{1,4}/;
const FLIGHT_RE = /(?<![A-Z])[A-Z]{2}\d{3,4}(?!\d)/;
const TIME_RE = /\d{1,2}[:：]\d{2}/;
// 共享航班"实际乘坐/实际承运/实承"后面的航班号 = 实际承运航班
const OP_FLIGHT_RE = /实际(?:乘坐|承运)[:：]?\s*([A-Z]{2}\d{3,4})|实承[:：]?\s*([A-Z]{2}\d{3,4})/;
const STATION_STOP = /(身份证|购票成功|经停|检票口|取票号|换座|积分|会员|更新|酒店|民宿|汽车票|机票|明天|今天|待出票|出票|已出|订单|客服|更多|电子乘车码|改签|退票|费用|乘机人|联系人|保险|备注|申请单|查看|旅行|商务|服务|航空|航班|票号|平台|起飞|降落|到达|出发|落地|登机|候机|值机|航站|里程|行李|退改|温馨提示|尊敬的|旅客|乘坐|请您|祝您|行程|到达站|出发站|预订|购票|购买|您好|先生|女士|通知|详情|站台|车厢|报销|凭证|电子客票|开车|终到|返程|以下|具体|餐食|经济舱|公务舱|头等|准点|机型|空客|波音|系列|折扣|分享|登机口|机上|随行|全日空|国航|东航|南航|海航|川航|厦航|深航|山航|吉祥|春秋|联合航空|汉莎|达美|美联航|国泰|港龙|澳洲航空|二等座|一等座|商务座|特等座|硬座|软座|卧铺|硬卧|软卧|动卧|超级经济舱|[一-龥]总|^周[一二三四五六日天]$)/;

// 常见城市前缀：用于把"石家庄正定T2"还原为"正定T2"
const CITY_PREFIX = ['石家庄', '哈尔滨', '乌鲁木齐', '呼和浩特', '鄂尔多斯', '包头', '南宁', '银川', '西宁',
  '深圳', '广州', '上海', '北京', '成都', '杭州', '南京', '武汉', '西安', '重庆', '天津', '苏州', '青岛', '大连',
  '沈阳', '长春', '郑州', '长沙', '济南', '宁波', '福州', '厦门', '合肥', '昆明', '贵阳', '南昌', '太原', '兰州',
  '海口', '三亚', '珠海', '温州', '无锡', '佛山', '东莞', '桂林', '丽江', '烟台', '唐山', '保定', '洛阳', '徐州',
  '常州', '南通', '扬州', '嘉兴', '金华', '绍兴', '台州', '泉州', '漳州', '惠州', '汕头', '湛江', '北海', '柳州',
  '绵阳', '宜昌', '襄阳', '衡阳', '株洲', '赣州', '芜湖', '临沂', '济宁', '新乡', '安阳', '南阳', '三亚', '香港',
  '澳门', '台北', '高雄', '拉萨', '兰州', '大同', '运城', '临汾', '秦皇岛', '廊坊', '邯郸', '邢台', '张家口'];

// 手机状态栏噪声：截图顶部"1:08 5G 5G 55"（55 是电量）会被 OCR 读成"5G5G55"，
// 从中抠出 G55 车次 + 1:08 出发时间，生成一条假行程。解析前整行剔除。
function stripStatusBar(lines) {
  return lines.filter(l => {
    const t = String(l || '').trim();
    // 状态栏时间固定在行首
    if (!/^\d{1,2}[:：]\d{2}\b/.test(t)) return true;
    const rest = t.replace(/^\d{1,2}[:：]\d{2}\s*/, '');
    // 去掉时间后若只剩信号/电量/图标噪声（中文≤1字），判定为状态栏
    if ((rest.match(/[一-龥]/g) || []).length <= 1) return false;
    // "支 5G 5G 55"这类带单个支付图标文字的也算
    if (/^[支微支付信]\s/.test(rest) && (rest.match(/[一-龥]/g) || []).length <= 2) return false;
    return true;
  });
}

// 找车次：排除"石家庄T2"这类航站楼 T\d 误判（T 字头只有后接"次/列"才认）
function findTrain(line) {
  let m; const re = /[GCDKTZ]\d{1,4}/g;
  while ((m = re.exec(line)) !== null) {
    const before = m.index > 0 ? line[m.index - 1] : '';
    const after = line.slice(m.index + m[0].length, m.index + m[0].length + 3);
    if (m[0][0] === 'T' && !/次|列/.test(after)) continue;
    // 车次号后紧跟字母 = OCR 噪声（如手机状态栏"5G G5G"、英文单词），不是真车次
    if (/^[A-Za-z]/.test(after)) continue;
    // 车次号前紧跟数字 = 手机状态栏"5G5G55"这类信号/电量噪声，不是真车次
    if (/\d/.test(before)) continue;
    return { no: m[0], idx: m.index };
  }
  return null;
}

// 12306「购票成功」订单通知/截图专用解析。
// 真实 OCR 版式（按行，同一水平排已被 ocr.js 合并）：
//   1程取票号:D414604135+纪念车票 B检票口
//   12月14日周一 12月14日周-
//   09:32 经停信息 09:41
//   顺德 C7614.9分 广州南        ← 车次在中间，两侧是站名；分隔符是英文点号
//   罗庚南身份证 二等座￥9 靠窗 02车厢14F号
// 车次行是锚点：一次取 车次 + 出发站 + 到达站；紧邻上方取两个时间，块内取日期/座位。
function parsePurchaseNotice(lines) {
  const isNotice = lines.some(l => /购票成功|取票号|电子乘车码/.test(l))
    && lines.some(l => /[GCDKTZ]\d{1,4}\s*[.．·•\-]\s*\d+\s*分/.test(l));
  if (!isNotice) return null;

  // 车次锚点行：站名 + 车次.历时 + 站名（车次也可能在行首或行尾）
  const anchors = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/[GCDKTZ]\d{1,4}\s*[.．·•\-]\s*\d+\s*分/);
    if (m) anchors.push({ i, no: m[0].match(/[GCDKTZ]\d{1,4}/)[0], raw: lines[i] });
  }
  if (!anchors.length) return null;

  const segs = [];
  for (const a of anchors) {
    // 找本块起点：向上的「N程」标记（OCR 里"1程取票号"连写，不能要求程后非中文）
    let start = a.i;
    for (let j = a.i - 1; j >= Math.max(0, a.i - 6); j--) {
      if (/^\d+\s*程/.test(lines[j])) { start = j; break; }
    }
    // 块终点：下一个「N程」标记
    let end = lines.length;
    for (let j = a.i + 1; j < lines.length; j++) {
      if (/^\d+\s*程/.test(lines[j])) { end = j; break; }
    }
    const block = lines.slice(start, end);
    const seg = blankSeg();
    seg.trainNo = a.no; seg.type = 'train';

    // 站名：从锚点行按车次切成左右两段，各取一个站点 token
    const at = a.raw.indexOf(a.no);
    const before = a.raw.slice(0, at);
    const after = a.raw.slice(at + a.no.length).replace(/^[.．·•\-]\s*\d+\s*分/, '');
    const depTok = lastStation(before) || lookStation(lines, a.i, -1);
    const arrTok = firstStation(after) || lookStation(lines, a.i, +1);
    if (depTok) { const s = splitStation(depTok); seg.depCity = s.city; seg.depStation = s.station; }
    if (arrTok) { const s = splitStation(arrTok); seg.arrCity = s.city; seg.arrStation = s.station; }

    // 时间：锚点行向上最近的一行，含两个 HH:MM（09:32 … 09:41）
    for (let j = a.i - 1; j >= start; j--) {
      const ts = lines[j].match(/\d{1,2}[:：]\d{2}/g) || [];
      if (ts.length >= 2) {
        seg.depTime = U.normalizeTime(ts[0]);
        seg.arrTime = U.normalizeTime(ts[1]);
        break;
      }
      if (ts.length === 1 && !seg.depTime) seg.depTime = U.normalizeTime(ts[0]);
    }
    // 站名兜底：锚点行没抓到时，从时间行下方/上方找
    if (!seg.depCity || !seg.arrCity) {
      for (let j = a.i - 1; j >= start; j--) {
        const ps = pickTokens(lines[j]).filter(t => !/周[一二三四五六日天]|经停|信息/.test(t));
        if (ps.length >= 2) {
          if (!seg.depCity) { const s = splitStation(ps[0]); seg.depCity = s.city; seg.depStation = s.station; }
          if (!seg.arrCity) { const s = splitStation(ps[1]); seg.arrCity = s.city; seg.arrStation = s.station; }
          break;
        }
      }
    }

    // 日期：块内任意 "12月14日"
    for (let j = start; j < end; j++) {
      const dm = lines[j].match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}月\d{1,2}日?/);
      if (dm) { seg.date = U.normalizeDate(dm[0]); break; }
    }
    if (!seg.date) seg.date = firstDateAnywhere(lines);
    if (seg.date) seg.weekday = U.weekdayOf(seg.date);

    // 座位：块内首个「X车厢Y号」
    for (const l of block) {
      const sm = l.match(/(\d{1,2}\s*车\s*厢?\s*[,，]?\s*[0-9A-Za-z]{1,4}\s*号?)/);
      if (sm) { seg.seat = sm[1].replace(/\s/g, '').replace(/[,，]/g, ''); break; }
    }
    segs.push(seg);
  }
  return segs.length ? segs : null;
}

function parse(text) {
  const lines = stripStatusBar(String(text || '').split(/[\n\r]+/).map(s => s.trim()).filter(Boolean));
  // 12306「购票成功」多程票：优先走专用解析，避免摘要句/取票号被误判成行程
  const notice = parsePurchaseNotice(lines);
  if (notice) {
    notice.sort((a, b) => ((a.date || '') + (a.depTime || '')).localeCompare((b.date || '') + (b.depTime || '')));
    return notice;
  }
  const inline = [];
  lines.forEach((l, i) => {
    if (TIME_RE.test(l) && (FLIGHT_RE.test(l) || !!findTrain(l))) {
      const s = parseLine(l);
      if (s) { s._ln = i; inline.push(s); }
    }
  });
  let segs = inline.length ? inline : parseOrderLayout(lines);

  // 兜底补抓：火车座位（X车厢X号/无座）与日期常在车次行的相邻行
  for (const s of segs) {
    const base = (s._ln !== undefined) ? s._ln : -1;
    if (s.type === 'train' && !s.seat) {
      for (let j = Math.max(0, base - 1); j <= Math.min(lines.length - 1, base + 3); j++) {
        const sm = lines[j].match(/(\d{1,2}\s*车\s*厢?\s*[,，]?\s*[0-9A-Za-z]{1,4}\s*号?|\d{1,2}\s*车\s*厢?\s*\d{1,3}\s*号?|无座)/);
        if (sm) { s.seat = sm[0].replace(/\s/g, '').replace(/[,，]/g, '').replace(/[（）()]/g, ''); break; }
      }
    }
    if (!s.date) {
      for (let j = Math.max(0, base - 2); j <= Math.min(lines.length - 1, base + 2); j++) {
        const dm = lines[j].match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}月\d{1,2}日?/);
        if (dm) { s.date = U.normalizeDate(dm[0]); break; }
      }
      if (!s.date) s.date = firstDateAnywhere(lines);
    }
    if (s.date && !s.weekday) s.weekday = U.weekdayOf(s.date);
    delete s._ln;
  }

  // 订单截图里同一"时间行"常被多个车次行同时向上抓到（表现为每段都填一样的出发/到达时间）。
  // 只保留距该时间行最近的一段，其余清空时间，交回用户在确认页核对填写，避免"看似填好其实全错"。
  const byTime = new Map();
  for (const s of segs) {
    if (!s.depTime || !s.arrTime) continue;
    const k = s.depTime + '|' + s.arrTime;
    if (!byTime.has(k)) byTime.set(k, []);
    byTime.get(k).push(s);
  }
  for (const group of byTime.values()) {
    if (group.length < 2) continue;
    let best = group[0];
    for (const s of group) if ((s._tdist == null ? 99 : s._tdist) < (best._tdist == null ? 99 : best._tdist)) best = s;
    for (const s of group) if (s !== best) { s.depTime = ''; s.arrTime = ''; }
  }
  for (const s of segs) delete s._tdist;

  // 共享航班合并（同一日期/时间/起讫的多个航班号 → "CZ1401(实承NS3204)"一条）
  segs = mergeCodeshare(segs, text);
  segs = dedup(segs);
  segs.sort((a, b) => ((a.date || '') + (a.depTime || '')).localeCompare((b.date || '') + (b.depTime || '')));
  return segs;
}

// 手写行程快路径：识别秘书手敲/聊天粘贴的逗号分隔字段格式，例如
//   "王一伟，12月16日，23:05-01:30(+)，白云T3-港口T2"
// 特征：字段用逗号分隔；时间范围用 - 连接；到达跨天用 (+)/(+1)/次日；地点对用 -/→/到 连接，无"前往"字样。
// 命中后直接返回约车段；不命中返回 null，交回 parseCar 原逻辑，避免影响既有约车文本解析。
function parseHandwritten(text, execName) {
  const flat = String(text || '').trim();
  if (!flat) return null;
  const fields = flat.split(/[，,；;]+/).map(s => s.trim()).filter(Boolean);
  let date = '', depTime = '', arrTime = '', nextDay = false, from = '', to = '';

  for (const f of fields) {
    // 日期字段（12月16日 / 2026-12-16 / 明天 / 周三）
    if (!date) {
      const dm = f.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}月\d{1,2}日?/);
      if (dm) date = U.normalizeDate(dm[0]);
      else if (/(今天|明天|后天|周[一二三四五六日天])/.test(f)) date = resolveWeekday(f);
    }
    // 时间范围字段：23:05-01:30(+) / 23:05至01:30 / 23:05~01:30
    // 注意：不 continue——时间可能与地点同处一个字段（无逗号分隔时），需继续往下提取地点
    const tr = f.match(/(\d{1,2})[:：](\d{2})\s*[-~—–至到]\s*(\d{1,2})[:：](\d{2})([^，,；;]*)/);
    if (tr && !depTime) {
      depTime = U.normalizeTime(tr[1] + ':' + tr[2]);
      arrTime = U.normalizeTime(tr[3] + ':' + tr[4]);
      if (/\(\s*\+\s*\d?\s*\)|\+\s*1|次日|隔天/.test(tr[5] || '')) nextDay = true;
    } else if (!depTime) {
      // 单一时间字段
      const tm = f.match(/(\d{1,2})[:：](\d{2})/);
      if (tm) depTime = U.normalizeTime(tm[1] + ':' + tm[2]);
    }
    // 地点对字段：白云T3-港口T2 / 白云T3→港口T2 / 白云T3到港口T2
    if (!from) {
      let body = f.replace(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/g, '')
        .replace(/\d{1,2}月\d{1,2}日?/g, '')
        // 整段时间范围（含 +1/次日 跨天标记）整体剔除
        .replace(/\d{1,2}[:：]\d{2}\s*[-~—–至到]\s*\d{1,2}[:：]\d{2}\s*[\(\)（）+\d次日隔天\s]*/g, ' ')
        .replace(/\d{1,2}[:：]\d{2}/g, ' ')
        .replace(/[\(\)（）]/g, ' ')
        .replace(/\+\s*\d*/g, ' ');
      if (execName) body = body.split(execName).join('');
      // 去掉可能残留的称呼前缀（李总/王工/张秘书等）
      body = body.replace(/[\u4e00-\u9fa5]{1,3}(总|工|经理|秘书|董|主任|部长|处|科)/g, '');
      body = body.replace(/^[从由，,。.、\s\-—–]+/, '').trim();
      // 方向词优先；否则用 -/→/至/到 分隔
      let pair = null;
      const dirWord = body.match(/^(.{1,14}?)(?:出发前往|出发去|前往|去往|出发|去|到|至)(.{1,14}?)$/);
      if (dirWord) pair = [dirWord[1], dirWord[2]];
      else {
        const dash = body.match(/^(.{1,14}?)\s*[-—–→~]\s*(.{1,14}?)$/);
        if (dash) pair = [dash[1], dash[2]];
      }
      if (pair) {
        const a = pair[0].replace(/^[从由，,。.、\s]+/, '').replace(/[，,。.、\s]+$/, '').trim();
        const b = pair[1].replace(/^[从由，,。.、\s]+/, '').replace(/[，,。.、\s]+$/, '').trim();
        // 两边都得像是地点（含航站楼/机场/站/码头/港口/酒店/路/区，或 2-10 字中文）
        const placeLike = s => /T\d|机场|站$|码头|港口|酒店|宾馆|路|区$|大厦|广场|中心/.test(s) || /^[\u4e00-\u9fa5]{2,10}$/.test(s);
        if (a && b && placeLike(a) && placeLike(b) && a !== b) { from = a; to = b; }
      }
    }
  }

  if (!from || !to || !depTime) return null;
  const dispArr = arrTime ? (nextDay ? '次日' + arrTime : arrTime) : '';
  return {
    seg: {
      date: date || '', weekday: date ? U.weekdayOf(date) : '', type: 'car',
      flightNo: '', trainNo: '',
      depCity: from, depStation: '', depTime: depTime,
      arrCity: to, arrStation: '', arrTime: dispArr, seat: ''
    },
    hint: { needCar: true, carType: '临时', carFrom: from, carDest: to, carTime: depTime }
  };
}

// 纯约车兜底：识别"日期 + 姓名 + 时间 + 出发地前往目的地"这类无航班/车次的临时用车
function parseCar(text, execName) {
  const hw = parseHandwritten(text, execName);
  if (hw) return hw;
  const flat = (text || '').replace(/\s/g, '');
  if (!flat) return null;
  let dm = flat.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/) || flat.match(/(\d{1,2})月(\d{1,2})日?/);
  let date = dm ? U.normalizeDate(dm[0]) : resolveWeekday(flat);
  const tm = flat.match(/(\d{1,2})[:：](\d{2})/);
  const time = tm ? U.normalizeTime(tm[1] + ':' + tm[2]) : '';
  if (!time) return null;
  let body = flat
    .replace(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/g, '')
    .replace(/(\d{1,2})月(\d{1,2})日?/g, '')
    .replace(/(今天|明天|后天|周[一二三四五六日])/g, '')
    .replace(/(\d{1,2})[:：](\d{2})/g, '');
  if (execName) body = body.split(execName).join('');
  const dirs = ['出发前往', '出发去', '前往', '出发', '去往', '去', '到'];
  let from = '', to = '';
  for (const d of dirs) {
    const i = body.indexOf(d);
    if (i > 0) { from = body.slice(0, i); to = body.slice(i + d.length); break; }
  }
  from = (from || '').replace(/^[从由，,。.、\s]+/, '').trim();
  to = (to || '').replace(/^[从由，,。.、\s]+/, '').replace(/[，,。.、\s]+$/, '').trim();
  if (!from || !to) return null;
  return {
    seg: {
      date: date || '', weekday: date ? U.weekdayOf(date) : '', type: 'car',
      flightNo: '', depCity: from, depStation: '', depTime: time,
      arrCity: to, arrStation: '', arrTime: '', seat: ''
    },
    hint: { needCar: true, carType: '临时', carFrom: from, carDest: to, carTime: time }
  };
}

// 把"今天/明天/后天/周X"解析为具体日期（相对今天）
function resolveWeekday(flat) {
  const t = U.todayStr();
  const m = flat.match(/(今天|明天|后天|周[一二三四五六日])/);
  if (!m) return '';
  const w = m[1];
  if (w === '今天') return t;
  if (w === '明天') return U.addDays(t, 1);
  if (w === '后天') return U.addDays(t, 2);
  const map = { 日: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const target = map[w.charAt(1)];
  if (target === undefined) return '';
  const d = U.parseDate(t);
  let off = (target - d.getDay() + 7) % 7;
  if (off === 0) off = 7;   // 本周已过则取下周
  return U.addDays(t, off);
}

// 共享航班（实际承运）合并为一条："CZ1401(实承NS3204)"
function mergeCodeshare(segs, text) {
  const flat = (text || '').replace(/\s/g, '');
  const ops = [];
  const re = /实际(?:乘坐|承运)[:：]?([A-Z]{2}\d{3,4})|实承[:：]?([A-Z]{2}\d{3,4})/g;
  let m;
  while ((m = re.exec(flat)) !== null) ops.push(m[1] || m[2]);

  const out = [];
  for (const s of segs) {
    if (s.type !== 'flight' || !s.flightNo) { out.push(s); continue; }
    const key = [s.date, s.depTime, s.arrTime, s.depCity, s.arrCity].join('|');
    const twinIdx = out.findIndex(t => t.type === 'flight' &&
      [t.date, t.depTime, t.arrTime, t.depCity, t.arrCity].join('|') === key);
    if (twinIdx < 0) { out.push(s); continue; }
    const twin = out[twinIdx];
    if (twin.flightNo === s.flightNo) continue;         // 完全重复（dedup 兜底）
    const twinIsOp = ops.indexOf(twin.flightNo) >= 0;
    const sIsOp = ops.indexOf(s.flightNo) >= 0;
    let main, other;
    if (twinIsOp && !sIsOp) { main = s; other = twin; out[twinIdx] = s; }
    else { main = twin; other = s; }
    if (main.flightNo.indexOf('实承') < 0) {
      main.flightNo = `${main.flightNo}(实承${other.flightNo})`;
    }
  }
  return out;
}

function dedup(segs) {
  const seen = new Set(), out = [];
  for (const s of segs) {
    const k = [s.date, s.flightNo, s.depTime, s.arrTime, s.depCity, s.arrCity].join('|');
    if (seen.has(k)) continue;
    seen.add(k); out.push(s);
  }
  return out;
}

function blankSeg() {
  return { date: '', weekday: '', flightNo: '', trainNo: '', type: '',
    depCity: '', depStation: '', depTime: '', arrCity: '', arrStation: '', arrTime: '', seat: '' };
}

// 订单/截图版式：车次/航班所在行为锚点，向上找时间与日期，行内拆出发/到达，向下找座位
function parseOrderLayout(lines) {
  const segs = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const flightM = line.match(FLIGHT_RE);
    const trainM = flightM ? null : findTrain(line);
    if (!trainM && !flightM) continue;
    if (TIME_RE.test(line)) continue; // 车次/航班与时间同行的交给逐行解析

    const seg = blankSeg();
    if (trainM) { seg.trainNo = trainM.no; seg.type = 'train'; }
    else { seg.flightNo = flightM[0]; seg.type = 'flight'; }

    if (trainM) {
      const before = line.slice(0, trainM.idx !== undefined ? trainM.idx : 0);
      const after = line.slice((trainM.idx !== undefined ? trainM.idx : 0) + trainM.no.length)
        .replace(/^[·•\s]*\d+(?:时\d+分)?分?/, '');
      const depTok = lastStation(before) || lookStation(lines, i, -1);
      const arrTok = firstStation(after) || lookStation(lines, i, +1);
      if (depTok) { const s = splitStation(depTok); seg.depCity = s.city; seg.depStation = s.station; }
      if (arrTok) { const s = splitStation(arrTok); seg.arrCity = s.city; seg.arrStation = s.station; }
      for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
        const times = lines[j].match(/\d{1,2}[:：]\d{2}/g) || [];
        if (times.length >= 2 && !seg.depTime) {
          seg.depTime = U.normalizeTime(times[0]);
          seg.arrTime = U.normalizeTime(times[1]);
          seg._tdist = i - j;   // 车次行距该时间行的行数，供"共用时间行"消歧
        }
        const dm = lines[j].match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}月\d{1,2}日?/);
        if (dm && !seg.date) seg.date = U.normalizeDate(dm[0]);
      }
      if (!seg.date) seg.date = firstDateAnywhere(lines);
      for (let j = i + 1; j <= Math.min(lines.length - 1, i + 3); j++) {
        const sm = lines[j].match(/(\d{1,2}\s*车\s*厢?\s*[,，]?\s*[0-9A-Za-z]{1,4}\s*号?|无座)/);
        if (sm) { seg.seat = sm[0].replace(/\s/g, '').replace(/[,，]/g, '').replace(/[（）()]/g, ''); break; }
      }
    } else {
      // 航班：出发 = 航班号上方最近的"时间行"，到达 = 下方最近的"时间行"
      let depIdx = nearestTimeRow(lines, i, -1, 4);
      let arrIdx = nearestTimeRow(lines, i, +1, 4);
      // 航班号上方没有时间行时：下方第一个时间行 = 出发，再下一个 = 到达
      if (depIdx < 0 && arrIdx >= 0) {
        const second = nearestTimeRow(lines, arrIdx, +1, 4);
        if (second >= 0) { depIdx = arrIdx; arrIdx = second; }
      }
      if (depIdx >= 0) {
        const row = lines[depIdx];
        seg.depTime = U.normalizeTime(row.match(/\d{1,2}[:：]\d{2}/)[0]);
        const st = stationFromRow(row) || stationFromRow(lines[depIdx + 1] || '') || stationFromRow(lines[depIdx - 1] || '');
        if (st) { const s = splitStation(st); seg.depCity = s.city; seg.depStation = s.station; }
      }
      if (arrIdx >= 0) {
        const row = lines[arrIdx];
        const tm = row.match(/\d{1,2}[:：]\d{2}/);
        seg.arrTime = U.normalizeTime(tm[0]);
        const st = stationFromRow(row) || stationFromRow(lines[arrIdx + 1] || '') || stationFromRow(lines[arrIdx - 1] || '');
        if (st) { const s = splitStation(st); seg.arrCity = s.city; seg.arrStation = s.station; }
      }
      if (!seg.depTime) {
        for (let j = i - 1; j >= Math.max(0, i - 4) && !seg.depTime; j--) {
          const t = lines[j].match(/\d{1,2}[:：]\d{2}/); if (t) seg.depTime = U.normalizeTime(t[0]);
        }
      }
      if (!seg.arrTime) {
        for (let j = i + 1; j <= Math.min(lines.length - 1, i + 4) && !seg.arrTime; j++) {
          const t = lines[j].match(/\d{1,2}[:：]\d{2}/); if (t) seg.arrTime = U.normalizeTime(t[0]);
        }
      }
      for (let j = i - 1; j >= Math.max(0, i - 4) && !seg.date; j--) {
        const dm = lines[j].match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}月\d{1,2}日?/);
        if (dm) seg.date = U.normalizeDate(dm[0]);
      }
      if (!seg.date) seg.date = firstDateAnywhere(lines);
    }
    if (seg.date) seg.weekday = U.weekdayOf(seg.date);
    segs.push(seg);
  }
  return segs;
}

function nearestTimeRow(lines, i, dir, max) {
  for (let j = i + dir; j >= 0 && j < lines.length && Math.abs(j - i) <= max; j += dir) {
    if (TIME_RE.test(lines[j])) return j;
  }
  return -1;
}

function firstDateAnywhere(lines) {
  for (const raw of lines) {
    const l = protectTimeRange(raw);   // 防止把时间段里的"10-12"当成日期
    const dm = l.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}月\d{1,2}日?/);
    if (dm) return U.normalizeDate(dm[0]);
  }
  return '';
}

function stationFromRow(row) {
  const s = row.replace(/\d{1,2}[:：]\d{2}/g, ' ').replace(/\s+/g, '');
  return pickPlace(s);
}

function pickPlace(s) {
  const tokens = (s.match(/[一-龥]{2,10}(?:T\d+|机场|站)?|T\d+/g) || []).map(clean).map(stripLeadVerb).filter(isStationToken);
  return bestPlace(tokens);
}

function stripLeadVerb(t) { return (t || '').replace(/^[到往飞去]/, ''); }

function bestPlace(tokens) {
  if (!tokens.length) return '';
  const suff = tokens.filter(t => /(T\d+|机场|站)$/.test(t));
  if (suff.length) return suff[suff.length - 1];
  return tokens[tokens.length - 1];
}

function isStationToken(t) {
  return t && t.length >= 2 && t.length <= 16 && !STATION_STOP.test(t);
}
function lastStation(s) {
  const tokens = pickTokens(s);
  return tokens.length ? tokens[tokens.length - 1] : '';
}
function firstStation(s) {
  const tokens = pickTokens(s);
  return tokens.length ? tokens[0] : '';
}
function pickTokens(s) {
  return ((s || '').match(/[一-龥]{2,10}(?:T\d+|机场|站)?/g) || []).map(clean).map(stripLeadVerb).filter(isStationToken);
}
function lookStation(lines, i, dir) {
  for (let j = i + dir; j >= 0 && j < lines.length && Math.abs(j - i) <= 2; j += dir) {
    const tokens = pickTokens(lines[j]);
    if (tokens.length) return dir < 0 ? tokens[tokens.length - 1] : tokens[0];
  }
  return '';
}

// 保护"10:10-12:30"这类时间段，防止"10-12"被当成 10月12日
// 同时保留到达时间后面紧跟的跨天标记 (+)/(+1)，供后续识别
function protectTimeRange(line) {
  return String(line || '').replace(
    /(\d{1,2}[:：]\d{2})\s*[-—–~～至到]\s*(\d{1,2}[:：]\d{2})(\s*[\(（]?\s*\+\s*\d?\s*\)）?|\s*次日|\s*隔天)?/g,
    '$1至$2$3'
  );
}

// 判断时间片段是否带"次日/+N"跨天标记：(+)、(+1)、（+1）、+1、次日、隔天
function hasNextDayMark(tail) {
  return /[（(]\s*\+\s*\d?\s*[)）]|\+\s*\d|次日|隔天/.test(String(tail || ''));
}

// 单行解析：支持 "日期，航班/车次，出发地站点(时间)→到达地站点(时间)"、
// "杭州-深圳，2026-11-13萧山T4--宝安T3，南方航空CZ3798航班，14:55萧山T4起飞17:20抵达" 等
function parseLine(rawLine) {
  const line = protectTimeRange(rawLine);
  const seg = blankSeg();

  let dm = line.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/)
        || line.match(/\d{1,2}月\d{1,2}日?/)
        || line.match(/(?<!\d)\d{1,2}[-/]\d{1,2}(?!\d)/);
  if (dm) {
    seg.date = U.normalizeDate(dm[0]);
    seg.weekday = seg.date ? U.weekdayOf(seg.date) : '';
  }

  const flightM = line.match(FLIGHT_RE);
  const train = flightM ? null : findTrain(line);
  if (flightM) {
    seg.flightNo = flightM[0]; seg.type = 'flight';
    const op = line.replace(/\s/g, '').match(OP_FLIGHT_RE);
    if (op) seg.flightNo = `${seg.flightNo}(实承${op[1] || op[2]})`;
  }
  else if (train) { seg.trainNo = train.no; seg.type = 'train'; }

  // 座位：火车"X车厢X号 / 无座"；机票仅在明确写了"座位"时才取
  if (seg.type === 'train') {
    const seatM = line.match(/((?:二等|一等|商务|特等|高级?|动卧|硬|软)?座?\s*[（(]?\s*\d{1,2}\s*车\s*厢?\s*[,，]?\s*[0-9A-Za-z]{1,4}\s*号?|无座)/);
    if (seatM) seg.seat = seatM[0].replace(/\s/g, '').replace(/[,，]/g, '').replace(/[（）()]/g, '');
    // 只写席别不写车厢（如"二等座"）：直接取席别
    if (!seg.seat) {
      const c = line.match(/(二等座|一等座|商务座|特等座|无座|硬座|软座|硬卧|软卧|动卧)/);
      if (c) seg.seat = c[1];
    }
  } else {
    const seatM = line.match(/(?:座位|seat)[^0-9A-Za-z]{0,4}([0-9]{1,2}[A-Fa-f]|[A-Fa-f]\d{1,2})/);
    if (seatM) seg.seat = seatM[1].toUpperCase();
    // 机票短信常见"（经济舱，费用xxx）"：直接取舱位
    if (!seg.seat) {
      const cabin = line.match(/(超级经济舱|经济舱|公务舱|头等舱|商务舱)/);
      if (cabin) seg.seat = cabin[1];
    }
  }

  // 时间范围版式（如南航短信"12月10日 09:15-11:30，广州白云T2-南京禄口T1"）：
  // 第一个时间是出发、第二个是到达。protectTimeRange 已把短横线转成"至"，这里直接取一对。
  // 到达时间后若带 (+)/(+1)/次日/隔天，到达时间写为"次日HH:MM"（比 (+1) 更直观）。
  const rangeM = line.match(/(\d{1,2}[:：]\d{2})\s*[至到]\s*(\d{1,2}[:：]\d{2})(\s*[（(]?\s*\+\s*\d?\s*[)）]?|\s*次日|\s*隔天)?/);
  if (rangeM) {
    seg.depTime = U.normalizeTime(rangeM[1]);
    seg.arrTime = U.normalizeTime(rangeM[2]);
    if (rangeM[3] && hasNextDayMark(rangeM[3])) seg.arrTime = '次日' + seg.arrTime;
  }

  let body = cleanBody(line);

  const parts = body.split(/→|->|－|—|–|-|-->/);
  if (parts.length >= 2) {
    const left = sideInfo(parts.slice(0, parts.length - 1).join(' '));
    const right = sideInfo(parts[parts.length - 1]);
    // 时间范围（09:15-11:30）已经给出更可靠的起讫时间，不再被单侧时间覆盖
    if (left.time && !seg.depTime) seg.depTime = left.time;
    if (right.time && !seg.arrTime) seg.arrTime = right.time;
    if (left.place) { const s = splitStation(left.place); seg.depCity = s.city; seg.depStation = s.station; }
    if (right.place) { const s = splitStation(right.place); seg.arrCity = s.city; seg.arrStation = s.station; }
  }

  // 没有箭头：按出现顺序取前两个时间 + 前两个地点
  if (!seg.depTime && !seg.arrTime) {
    const times = (body.match(/\d{1,2}[:：]\d{2}/g) || []);
    if (times.length >= 2) { seg.depTime = U.normalizeTime(times[0]); seg.arrTime = U.normalizeTime(times[1]); }
    else if (times.length === 1) seg.depTime = U.normalizeTime(times[0]);
  }
  if (!seg.depCity && !seg.arrCity) {
    const ps = pickTokens(body.replace(/\d{1,2}[:：]\d{2}/g, ' '));
    const pick = pickPair(ps);
    if (pick && pick[0]) {
      const a = splitStation(pick[0]);
      seg.depCity = a.city; seg.depStation = a.station;
      if (pick[1]) { const b = splitStation(pick[1]); seg.arrCity = b.city; seg.arrStation = b.station; }
    }
  }

  // 机票"起飞/抵达"版式（如 携程短信）："14:55萧山T4起飞17:20抵达" +
  // 头部机场配对"萧山T4--宝安T3"。起飞时间=出发、抵达时间=到达，机场对=起讫。
  // 此版式下不再信任按短横线拆分出的地点（会把到达机场误当出发地）。
  if (seg.type === 'flight' && /起飞|降落|落地|抵达/.test(line)) {
    const flat = clean(line);
    const to = flat.match(/(\d{1,2}[:：]\d{2})([一-龥A-Za-z0-9]{0,10}?)起飞/);
    const ld = flat.match(/(\d{1,2}[:：]\d{2})([一-龥A-Za-z0-9]{0,10}?)?(?:抵达|降落|落地|到达)/);
    if (to) {
      seg.depTime = U.normalizeTime(to[1]);
      const st = splitStation(to[2] || '');
      if (st.city) { seg.depCity = st.city; seg.depStation = st.station; }
    }
    if (ld) {
      seg.arrTime = U.normalizeTime(ld[1]);
      const st = splitStation(ld[2] || '');
      if (st.city) { seg.arrCity = st.city; seg.arrStation = st.station; }
    }
    // 起讫机场兜底（起飞点未识别 / 抵达点未写明时，取机场对的首尾）
    const pair = flat.match(/([一-龥]{2,8}T\d+)[-—–~]{1,2}([一-龥]{2,8}T\d+)/);
    if (pair) {
      const a = splitStation(pair[1]), b = splitStation(pair[2]);
      if (!seg.depCity && a.city) { seg.depCity = a.city; seg.depStation = a.station; }
      if (!ld || !splitStation(ld[2] || '').city) {
        if (b.city) { seg.arrCity = b.city; seg.arrStation = b.station; }
      }
    }
  }

  // 统一兜底：到达时间还没带"次日"前缀、但整行出现 (+)/次日/隔天 标记时写成"次日HH:MM"，
  // 覆盖起飞/抵达、箭头、无箭头等 rangeM 未命中的版式。
  if (seg.arrTime && !/^次日/.test(seg.arrTime) && hasNextDayMark(line)) {
    seg.arrTime = '次日' + U.normalizeTime(seg.arrTime);
  }

  if (!seg.flightNo && !seg.trainNo && !seg.depTime && !seg.depCity) return null; // 非行程行
  return seg;
}

// 清洗掉日期/车次/航班号/座位/星期/长数字等噪声
function cleanBody(line) {
  return (line || '')
    // 费用/票价/总价等金额串（如"费用784-50371142"）：整段清掉，否则残留的短横线会把起讫地拆错
    .replace(/(?:费用|票价|总价|合计|金额|含税|订单金额)\s*[:：]?\s*[¥￥]?\s*\d[\d,.\-—–~]*/g, ' ')
    .replace(/[一-龥]{2,4}\s*[（(]\s*证件号码[：:]?\s*\d{0,}\s*[）)]?/g, ' ')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\d{5,}/g, ' ')
    .replace(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/g, ' ')
    .replace(/\d{1,2}月\d{1,2}日?/g, ' ')
    .replace(/(?<!\d)\d{1,2}[-/]\d{1,2}(?!\d)/g, ' ')
    .replace(/(?<![一-龥])([A-Z]{2}\d{3,4}|[GCDKTZ]\d{1,4})\b/g, ' ')
    .replace(/周[一二三四五六日天]/g, ' ')
    .replace(/\d{1,2}\s*车\s*厢?\s*[0-9A-Za-z]{1,4}\s*号?/g, ' ')
    .replace(/无座/g, ' ');
}

function pickPair(ps) {
  if (!ps.length) return null;
  const suff = ps.filter(t => /(T\d+|机场|站)$/.test(t));
  const pool = suff.length >= 2 ? suff : ps;
  if (pool.length === 1) return [pool[0], null];
  const a = pool[0], b = pool[pool.length - 1];
  return a === b ? [a, null] : [a, b];
}

// 起讫对的一侧只含一个地点时与 bestPlace 等价；含多个时取"第一个"，
// 例如左半段"广州白云T2 南京禄口T1"（费用串被清掉后仍连在一起）必须取广州白云T2，不能取最后一个
function firstPlace(s) {
  const tokens = (s.match(/[一-龥]{2,10}(?:T\d+|机场|站)?|T\d+/g) || []).map(clean).map(stripLeadVerb).filter(isStationToken);
  if (!tokens.length) return '';
  const suff = tokens.filter(t => /(T\d+|机场|站)$/.test(t));
  return suff.length ? suff[0] : tokens[0];
}
function sideInfo(side) {
  const tm = side.match(/\d{1,2}[:：]\d{2}/);
  const place = firstPlace(side.replace(/\d{1,2}[:：]\d{2}/g, ' '));
  return { time: tm ? U.normalizeTime(tm[0]) : '', place };
}

// "石家庄正定T2" -> {city:'正定', station:'T2'}；"石家庄站" -> {city:'石家庄', station:'站'}
function splitStation(s) {
  if (!s) return { city: '', station: '' };
  const raw = String(s).trim();
  let head = raw, tail = '';
  let m = raw.match(/^(.*?)(T\d+)$/);
  if (m) { head = m[1]; tail = m[2].toUpperCase(); }
  else {
    m = raw.match(/^(.*?)(机场|站)$/);
    if (m) { head = m[1]; tail = m[2]; }
  }
  if (tail) {
    // "南京禄口T1" -> 南京 / 禄口T1；"广州白云机场" -> 广州 / 白云机场；"广州南站" -> 广州 / 南站
    // 城市名之后必须还有站名内容才拆（"白云T2""广州南"这类已去前缀/本身就是站名的不受影响）
    const need = tail === '站' ? 1 : 2;
    for (const c of CITY_PREFIX) {
      if (head.length > c.length && head.indexOf(c) === 0 && head.length - c.length >= need) {
        return { city: c, station: head.slice(c.length).replace(/(国际)?机场$/, '') + tail };
      }
    }
    return { city: trimCity(head), station: tail };
  }
  return { city: trimCity(raw), station: '' };
}

// 去掉城市前缀与"机场"后缀，让话术显示"萧山T4 / 宝安T3 / 广州南"
function trimCity(name) {
  let n = (name || '').trim();
  if (!n) return '';
  for (const c of CITY_PREFIX) {
    if (n.length > c.length && n.indexOf(c) === 0 && n.length - c.length >= 2) n = n.slice(c.length);
  }
  n = n.replace(/(国际)?机场$/, '');
  return n;
}

function clean(s) { return (s || '').replace(/\s/g, ''); }

// ---------- 高管匹配 ----------
const KEY_STRONG = /(乘机人|乘车人|登机人)/;
const KEY_ANY = /(乘机人|乘车人|登机人|旅客|乘客|出行人)/;

function passengerName(text) {
  return grabNameAfter(text, KEY_STRONG) || grabNameAfter(text, KEY_ANY);
}

function grabNameAfter(text, KEY) {
  const lines = String(text || '').split(/[\n\r]+/);
  for (let i = 0; i < lines.length; i++) {
    if (!KEY.test(lines[i])) continue;
    const parts = [lines[i].replace(/^.*?(乘机人|乘车人|登机人|旅客|乘客|出行人)/, '')];
    for (let j = i + 1; j <= Math.min(lines.length - 1, i + 2); j++) parts.push(lines[j]);
    for (const p of parts) {
      const c = firstChineseName(p);
      if (c) return c;
    }
  }
  return '';
}

const NAME_BAD_HEAD = /^[出待已票订购乘联身申备值退改签付款经头公舱座食信手编日时周星总副请祝]/;

function firstChineseName(s) {
  const c = ((s || '').replace(/\s/g, '').match(/[一-龥]{2,4}/) || [''])[0];
  if (!c) return '';
  if (NAME_BAD_HEAD.test(c)) return '';
  if (/(成人|儿童|婴儿|证件|身份证|票号|座位|联系人|手机|电话|经济|经济舱|头等|公务|其他|信息|申请单|备注|保险|出票|订单|餐食|机型|空客|波音|准点|随行|登机|值机)/.test(c)) return '';
  return c;
}

// 宽容匹配：OCR 可能认错 1 个字；多位候选无法判定时返回空，交由人工选择
function fuzzyMatchExec(flat, list) {
  const cands = new Set();
  for (const e of list) {
    const n = (e.name || '').replace(/\s/g, '');
    if (n.length < 2 || n.length > 4) continue;
    for (let i = 0; i + n.length <= flat.length; i++) {
      let diff = 0;
      for (let k = 0; k < n.length; k++) if (flat[i + k] !== n[k]) diff++;
      if (diff === 0) return e.name;      // 精确命中
      if (diff === 1) cands.add(e.name);
    }
  }
  return cands.size === 1 ? [...cands][0] : '';
}

// 按名单匹配高管：精确姓名（长的优先）→ 称呼 → OCR 模糊 → 乘机人 → "X总"姓氏 → 乘机人姓名
function matchExecName(text, execList) {
  try {
    const flat = String(text || '').replace(/\s/g, '');
    const list = (execList || []).filter(e => e.name && e.active !== false).sort((a, b) => b.name.length - a.name.length);
    for (const e of list) {
      if (e.name && flat.indexOf(e.name) >= 0) return e.name;
    }
    for (const e of list) {
      if (e.title && e.title.length >= 2 && flat.indexOf(e.title) >= 0) return e.name;
    }
    const fz = fuzzyMatchExec(flat, list);
    if (fz) return fz;
    const pn = passengerName(text);
    if (pn) {
      for (const e of list) {
        if (e.name && (e.name.indexOf(pn) === 0 || pn.indexOf(e.name) === 0)) return e.name;
      }
    }
    const m = flat.match(/([一-龥]{1,2})总/);
    if (m) {
      const cands = list.filter(e => e.name && e.name.indexOf(m[1]) === 0);
      if (cands.length === 1) return cands[0].name;
      return m[1];
    }
    if (pn) return pn;
  } catch (e) {}
  return '';
}

// 对外主入口：解析 + 高管匹配 + 纯约车兜底
// execList 传入高管名单时可自动识别乘机人，纯约车文本会剔除姓名再拆起讫
function parseText(text, execList) {
  const execName = matchExecName(text, execList || []);
  let segs = parse(text);
  let carHint = null;
  if (!segs.length) {
    const c = parseCar(text, execName);
    if (c) { segs = [c.seg]; carHint = c.hint; }
  }
  return { segments: segs.map(s => Object.assign({ raw: String(text || '') }, s)), execName, carHint };
}

module.exports = { parseText, parse, parseCar, matchExecName, passengerName };
