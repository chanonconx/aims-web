import { loadPages, type Page } from '../services/documents.ts';
import { previewBatch, type ImportMode } from '../services/import.ts';
import { loadLines, type Line } from '../services/inspection.ts';
import { cite, isThai, type Turn } from './context.ts';

/**
 * Rule-based answers for when no AI key is configured or the AI service is down. It understands a limited set of
 * questions and only ever repeats stored values, so it is narrow but cannot invent anything.
 */

const FIELDS: { keys: RegExp; name: [en: string, th: string]; value: (l: Line) => unknown; unit?: string }[] = [
  { keys: /วัสดุ|material/i, name: ['Material', 'วัสดุ'], value: (l) => l.material },
  { keys: /เริ่มใช้|เข้าใช้งาน|เมื่อไร|เมื่อไหร่|วันไหน|\bwhen\b|in-?\s?service|enter(ed)?\s+service|start(ed)?\b/i, name: ['In-service date', 'วันที่เริ่มใช้งาน'], value: (l) => l.inservice_date },
  { keys: /ขนาดท่อ|ขนาด|pipe size|\bsize\b/i, name: ['Pipe size', 'ขนาดท่อ'], value: (l) => l.pipe_size, unit: 'inch' },
  { keys: /สถานที่|ที่ตั้ง|อยู่ที่ไหน|location|where/i, name: ['Location', 'สถานที่'], value: (l) => l.location },
  { keys: /ต้นทาง|มาจากไหน|\bfrom\b/i, name: ['From', 'ต้นทาง'], value: (l) => l.from_location },
  { keys: /ปลายทาง|ไปไหน|ไปที่ไหน|destination|\bfrom\b.*\bto\b|where.*\bto\b/i, name: ['To', 'ปลายทาง'], value: (l) => l.to_location },
  { keys: /เลขที่แบบ|แบบเลขที่|หมายเลขแบบ|drawing/i, name: ['Drawing number', 'เลขที่แบบ'], value: (l) => l.drawing_number },
  { keys: /บริการ|(?<!in[- ]?)(?<!enter )(?<!entered )(?<!into )\bservice\b(?! date)/i, name: ['Service', 'Service'], value: (l) => l.service },
  { keys: /ความหนา(ขั้นต่ำ)?ที่ต้องการ|ความหนาขั้นต่ำ|required/i, name: ['Required thickness', 'ความหนาที่ต้องการ'], value: (l) => fixed(l.calculation.required_thickness), unit: 'mm' },
  { keys: /design thickness/i, name: ['Design thickness', 'Design thickness'], value: (l) => fixed(l.calculation.design_thickness), unit: 'mm' },
  { keys: /structural/i, name: ['Structural thickness', 'Structural thickness'], value: (l) => fixed(l.calculation.structural_thickness), unit: 'mm' },
  { keys: /เส้นผ่านศูนย์กลาง|outside diameter|\bOD\b/i, name: ['Actual outside diameter', 'เส้นผ่านศูนย์กลางภายนอก'], value: (l) => l.calculation.actual_outside_diameter, unit: 'mm' },
  { keys: /design pressure|ความดันออกแบบ/i, name: ['Design pressure', 'ความดันออกแบบ'], value: (l) => l.design_pressure, unit: 'psi' },
  { keys: /operating pressure|ความดันใช้งาน/i, name: ['Operating pressure', 'ความดันใช้งาน'], value: (l) => l.operating_pressure, unit: 'psi' },
  { keys: /design temp|อุณหภูมิออกแบบ/i, name: ['Design temperature', 'อุณหภูมิออกแบบ'], value: (l) => l.design_temperature, unit: '°C' },
  { keys: /operating temp|อุณหภูมิใช้งาน/i, name: ['Operating temperature', 'อุณหภูมิใช้งาน'], value: (l) => l.operating_temperature, unit: '°C' },
  { keys: /อายุ(การใช้งาน)?(ที่)?(คง)?เหลือ|ใช้ได้อีก|remaining life/i, name: ['Lowest remaining life', 'อายุคงเหลือต่ำสุด'], value: (l) => fixed(l.min_remaining_life, 1), unit: 'years' },
  { keys: /สถานะ|status/i, name: ['Status', 'สถานะ'], value: (l) => l.status },
  { keys: /cml|จุดวัด/i, name: ['Number of CMLs', 'จำนวน CML'], value: (l) => l.cmls.length },
  { keys: /test ?point|\btp\b/i, name: ['Number of test points', 'จำนวน Test point'], value: (l) => l.cmls.flatMap((c) => c.test_points).length },
];
const fixed = (v: number | null, digits = 2) => (v === null ? null : v.toFixed(digits));

const GREETING = /^\s*(สวัสดี|หวัดดี|ดีครับ|ดีค่ะ|hi|hello|hey|help|ช่วยอะไรได้บ้าง|ทำอะไรได้บ้าง|what can you do)[\s\S]{0,20}$/i;
const DOCUMENT = /เอกสาร|ไฟล์|document|\bfile\b|pdf|\bapi\b|\brbi\b|deliverable/i;
const MAX_ROWS = 20;

/** Lines named in full, or by a final number that only one line has ("01110"). */
function namedLines(text: string, lines: Line[]): Line[] {
  const lower = text.toLowerCase();
  const full = lines.filter((l) => lower.includes(l.line_number.toLowerCase()));
  if (full.length) return full;
  const tails = new Set(lower.match(/(?<![\w-])\d{4,}(?![\w-])/g));
  return [...tails].flatMap((n) => {
    const hits = lines.filter((l) => l.line_number.split('-').at(-1) === n);
    return hits.length === 1 ? hits : [];
  });
}
const table = (head: string[], rows: unknown[][]) =>
  [head, head.map(() => '---'), ...rows.slice(0, MAX_ROWS).map((r) => r.map((v) => v ?? '-'))].map((r) => `| ${r.join(' | ')} |`).join('\n');

export async function answerBasic(turn: Turn, history: { role: string; content: string }[] = []): Promise<string> {
  const m = turn.message;
  const say: Say = (en, thai) => (isThai(m) ? thai : en);
  if (turn.batch && turn.batch.status === 'uploaded') return importAnswer(turn, say);

  const help = say(
    'I can answer about:\n- a line: "What material is line 3-GC-J4N-10018?"\n- a CML or test point: "Thickness of CML 1 TP 4 on 01007"\n- comparisons: "Which line has the shortest remaining life?"\n- an uploaded PDF\n- importing an attached .xlsx or .csv file',
    'ถามได้เกี่ยวกับ\n- Line: "Line 3-GC-J4N-10018 ใช้วัสดุอะไร"\n- CML หรือ Test point: "ความหนา CML 1 TP 4 ของ 01007"\n- เปรียบเทียบ: "Line ไหนอายุคงเหลือน้อยที่สุด"\n- ไฟล์ PDF ที่อัปโหลด\n- นำเข้าข้อมูลจากไฟล์ .xlsx หรือ .csv ที่แนบมา');
  if (GREETING.test(m)) return `${say('Hello.', 'สวัสดีครับ')} ${help}`;

  const lines = await loadLines(turn.db);
  const pages = await loadPages(turn.db);
  let named = namedLines(m, lines);
  const lineLike = m.match(/\b\d+(?:\.\d+)?-[A-Z]{2}-\w+-\d+\b/i);
  if (!named.length && lineLike) return say(`Line ${lineLike[0]} was not found in the system.`, `ไม่พบ Line ${lineLike[0]} ในระบบ`);
  if (!named.length && (DOCUMENT.test(m) || pages.some((p) => m.toLowerCase().includes(p.filename.toLowerCase().replace(/\.pdf$/, ''))))) {
    return documentAnswer(turn, pages, say);
  }

  if (!named.length) {
    const overall = fleetAnswer(turn, lines, say);
    if (overall) return overall;
    // A follow-up such as "and its material?" is about the line mentioned last.
    const asks = FIELDS.some((f) => f.keys.test(m)) || /ความหนา|thickness|กัดกร่อน|corrosion/i.test(m);
    const previous = asks ? history.findLast((h) => namedLines(h.content, lines).length === 1) : undefined;
    if (previous) named = namedLines(previous.content, lines);
  }
  if (named.length) {
    return named.map((l) => {
      cite(turn, { type: 'database', label: l.line_number, line_id: l.id });
      return `**${l.line_number}**\n${lineAnswer(l, m, say)}`;
    }).join('\n\n');
  }
  return `${say('No information was found for this question.', 'ไม่พบข้อมูลสำหรับคำถามนี้')}\n\n${help}`;
}

function lineAnswer(line: Line, message: string, say: Say): string {
  const m = message.toLowerCase().replaceAll(line.line_number.toLowerCase(), '');
  const cmlNo = Number(m.match(/(?:cml|จุดวัด)\s*(?:ที่|no\.?|number|#)?\s*(\d+)/)?.[1]);
  const tpNo = Number(m.match(/(?:\btp|test ?point)\s*(?:ที่|no\.?|number|#)?\s*(\d+)/)?.[1]);
  const angle = Number(m.match(/(\d+)\s*(?:°|องศา|deg)/)?.[1] ?? NaN);
  const cml = line.cmls.find((c) => c.cml_number === cmlNo);
  if (cmlNo && !cml) return say(`CML ${cmlNo} was not found on this line.`, `ไม่พบ CML ${cmlNo} ใน Line นี้`);

  const aboutReadings = /ความหนา(?!ที่ต้องการ|ขั้นต่ำ)|(?<!required |design |structural )thickness|กัดกร่อน|corrosion|ล่าสุด|latest|reading/.test(m);
  if (cml || tpNo || !Number.isNaN(angle) || aboutReadings) {
    const points = (cml ? [cml] : line.cmls).flatMap((c) => c.test_points.map((t) => ({ c, t })))
      .filter(({ t }) => (!tpNo || t.tp_number === tpNo) && (Number.isNaN(angle) || t.tp_description === angle));
    const title = cml ? `CML ${cml.cml_number}: ${cml.cml_description ?? '-'}, ${say('required thickness', 'ความหนาที่ต้องการ')} ${fixed(cml.required_thickness) ?? '-'} mm\n\n` : '';
    if (!points.length) return title + say('There are no matching thickness readings.', 'ไม่พบผลวัดความหนาที่ตรงกับคำถาม');
    if (points.length === 1) {
      const { c, t } = points[0];
      return `CML ${c.cml_number}, TP ${t.tp_number} (${t.tp_description ?? '-'}°)\n\n${table([say('Date', 'วันที่ตรวจ'), say('Thickness (mm)', 'ความหนา (mm)')], t.readings.map((r) => [r.inspection_date, r.actual_thickness]))}\n\n` +
        `${say('Corrosion rate', 'อัตราการกัดกร่อน')}: ${fixed(t.governing_rate, 3) ?? '-'} ${say('mm/year', 'mm/ปี')}, ${say('remaining life', 'อายุคงเหลือ')}: ${fixed(t.remaining_life, 1) ?? '-'} ${say('years', 'ปี')}`;
    }
    return title + table(['CML', 'TP', say('Position', 'ตำแหน่ง'), say('Latest (mm)', 'ล่าสุด (mm)'), say('Rate (mm/yr)', 'อัตรา (mm/ปี)'), say('Life (yr)', 'อายุ (ปี)')],
      points.map(({ c, t }) => [c.cml_number, t.tp_number, t.tp_description === null ? null : `${t.tp_description}°`, fixed(t.last_thickness), fixed(t.governing_rate, 3), fixed(t.remaining_life, 1)])) +
      (points.length > MAX_ROWS ? `\n\n${say(`Showing ${MAX_ROWS} of ${points.length}. Name a CML to narrow it down.`, `แสดง ${MAX_ROWS} จาก ${points.length} จุด ระบุ CML เพื่อดูเฉพาะจุด`)}` : '');
  }
  if (/cml|จุดวัด/.test(m) && /อะไรบ้าง|ใดบ้าง|รายการ|list|which|what/.test(m) && line.cmls.length) {
    return line.cmls.map((c) => `- CML ${c.cml_number}: ${c.cml_description ?? '-'}`).join('\n');
  }
  const asked = FIELDS.filter((f) => f.keys.test(m));
  const summary = FIELDS.filter((f) => /Material|Pipe size|Location|In-service|CMLs|Required|Lowest|Status/.test(f.name[0]));
  return (asked.length ? asked : summary).map((f) => {
    const v = f.value(line);
    return `- ${say(f.name[0], f.name[1])}: ${v === null || v === undefined ? say('no data', 'ไม่มีข้อมูล') : `${v}${f.unit ? ` ${f.unit === 'years' ? say('years', 'ปี') : f.unit}` : ''}`}`;
  }).join('\n');
}

/** Questions about several lines: ranking, filters and counts. Null when the message is not one of these. */
function fleetAnswer(turn: Turn, lines: Line[], say: Say): string | null {
  const m = turn.message;
  const cited = (text: string) => { cite(turn, { type: 'database', label: 'Piping list' }); return text; };
  const list = (found: Line[], what: string) => cited(found.length
    ? `${say(`${found.length} line(s) match ${what}:`, `พบ ${found.length} Line ที่ตรงกับ ${what}:`)}\n${found.map((l) => `- ${l.line_number}`).join('\n')}`
    : say(`No line matches ${what}.`, `ไม่พบ Line ที่ตรงกับ ${what}`));

  const points = lines.flatMap((l) => l.cmls.flatMap((c) => c.test_points.map((t) => ({ l, c, t }))));
  const least = /น้อย(ที่)?สุด|ต่ำ(ที่)?สุด|สั้น(ที่)?สุด|บาง(ที่)?สุด|lowest|shortest|least|thinnest|minimum/i.test(m);
  const most = /มาก(ที่)?สุด|สูง(ที่)?สุด|เร็ว(ที่)?สุด|highest|fastest|most|maximum/i.test(m);
  const rank = /กัดกร่อน|corrosion|wall loss/i.test(m) ? 'governing_rate' : /อายุ|remaining|life/i.test(m) ? 'remaining_life' : /ความหนา|บาง|thickness|thinnest/i.test(m) ? 'last_thickness' : null;
  if (rank && (least || most)) {
    const known = points.filter((p) => p.t[rank] !== null);
    if (!known.length) return null;
    const best = known.reduce((a, b) => ((most ? b.t[rank]! > a.t[rank]! : b.t[rank]! < a.t[rank]!) ? b : a)).t[rank]!;
    const ties = known.filter((p) => Math.abs(p.t[rank]! - best) < 1e-9);
    const unit = { governing_rate: say('mm/year', 'mm/ปี'), remaining_life: say('years', 'ปี'), last_thickness: 'mm' }[rank];
    return cited(`${say(most ? 'Highest' : 'Lowest', most ? 'สูงสุด' : 'ต่ำสุด')}: **${fixed(best, rank === 'governing_rate' ? 3 : rank === 'remaining_life' ? 1 : 2)} ${unit}** ${say(`at ${ties.length} test point(s)`, `ที่ ${ties.length} จุดวัด`)}\n\n${table(['Line', 'CML', 'TP'], ties.map((p) => [p.l.line_number, p.c.cml_number, p.t.tp_number]))}`);
  }

  const status = /เฝ้าระวัง|เฝ้าดู|ต้องระวัง|\bwatch\b|attention/i.test(m) ? 'Watch' : /ต่ำกว่า(เกณฑ์|กำหนด|ที่ต้องการ)|below required/i.test(m) ? 'Below required' : null;
  if (status) return list(lines.filter((l) => l.status === status), `"${status}"`);
  if (/(ไม่มี|ยังไม่มี|without|no)\s*(ข้อมูล\s*)?cml/i.test(m)) return list(lines.filter((l) => !l.cmls.length), say('"no CML"', '"ไม่มี CML"'));

  const size = m.match(/(\d+(?:\.\d+)?)\s*(?:นิ้ว|inch(?:es)?|in\b|")/i);
  const value = (['material', 'location', 'service'] as const)
    .flatMap((k) => [...new Set(lines.map((l) => l[k]).filter(Boolean))].map((v) => ({ k, v: String(v) })))
    .find(({ v }) => new RegExp(`(^|[^\\w])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w])`, 'i').test(m));
  if (size || value) {
    return list(lines.filter((l) => (!size || l.pipe_size === Number(size[1])) && (!value || l[value.k] === value.v)), [size && `${size[1]}"`, value?.v].filter(Boolean).join(', '));
  }

  if (/กี่|จำนวน|ทั้งหมด|how many|\ball\b|\blist\b|อะไรบ้าง|ใดบ้าง|ไหนบ้าง/i.test(m)) {
    if (/cml|จุดวัด/i.test(m)) return cited(`${say('CMLs per line:', 'จำนวน CML ของแต่ละ Line:')} ${say('total', 'รวม')} ${lines.reduce((n, l) => n + l.cmls.length, 0)}\n${lines.map((l) => `- ${l.line_number}: ${l.cmls.length}`).join('\n')}`);
    if (/\blines?\b|ท่อ|piping|ไลน์/i.test(m)) return cited(`${say(`There are ${lines.length} lines:`, `มีทั้งหมด ${lines.length} Line:`)}\n${lines.map((l) => `- ${l.line_number}`).join('\n')}`);
  }
  return null;
}

type Say = (en: string, th: string) => string;

async function importAnswer(turn: Turn, say: Say): Promise<string> {
  const m = turn.message;
  const add = /เพิ่ม|\badd\b|insert|\bnew\b/i.test(m);
  const edit = /แก้|อัปเดต|update|edit|change/i.test(m);
  const mode: ImportMode = add && !edit ? 'add' : edit && !add ? 'update' : 'upsert';
  if (turn.user.role !== 'editor') return say('Your account is view-only and cannot import data.', 'บัญชีนี้ดูข้อมูลได้อย่างเดียว ไม่สามารถนำเข้าข้อมูลได้');
  const line = (await loadLines(turn.db)).find((l) => m.toLowerCase().includes(l.line_number.toLowerCase()));
  turn.preview = await previewBatch(turn.db, turn.batch!, { mode, default_line_number: line?.line_number }, { username: turn.user.username, source: 'import' });
  const c = turn.preview.counts;
  return say(
    `I checked ${turn.batch!.filename}. Nothing is saved yet: ${c.created} to create, ${c.updated} to update, ${c.unchanged} unchanged, ${c.failed} rejected. Check the rows below, then confirm.`,
    `ตรวจสอบไฟล์ ${turn.batch!.filename} แล้ว ยังไม่ได้บันทึก: เพิ่มใหม่ ${c.created}, แก้ไข ${c.updated}, ไม่เปลี่ยนแปลง ${c.unchanged}, ไม่ผ่าน ${c.failed} รายการ ตรวจสอบรายการด้านล่างแล้วกดยืนยัน`);
}

/** Thai question words mapped to the English terms used in the documents. */
const TERMS: [RegExp, string][] = [
  [/ส่งมอบ/, 'deliverables'], [/มาตรฐาน/, 'api'], [/ชิ้นส่วน|ส่วนประเภท/, 'part'], [/ขอบเขต/, 'scope'], [/ระยะเวลา|กำหนดการ/, 'timeline'],
  [/กำลังคน|บุคลากร/, 'manpower'], [/อบรม/, 'training'], [/ความหนา/, 'thickness'], [/อายุ/, 'rl'], [/สถานะ/, 'status'], [/เอกสารที่ต้องใช้/, 'required documents'],
];
const STOP = new Set(['the', 'what', 'which', 'are', 'is', 'in', 'of', 'and', 'file', 'document', 'pdf', 'does', 'for', 'to', 'a', 'cml', 'rbi', 'piping', 'calculation', 'software', 'project', 'detail']);

function documentAnswer(turn: Turn, all: Page[], say: Say): string {
  const m = turn.message;
  const lower = m.toLowerCase();
  if (!all.length) return say('No document has been uploaded yet. Attach a PDF first.', 'ยังไม่มีเอกสารในระบบ กรุณาแนบไฟล์ PDF ก่อน');
  const firstWord = (p: Page) => p.filename.toLowerCase().split(/[\s_.]/)[0];
  const scoped = all.filter((p) => lower.includes(firstWord(p)));
  const pages = scoped.length ? scoped : all;
  const source = (p: Page) => cite(turn, { type: 'document', label: `${p.filename}, p. ${p.page_no}` });

  // A numbered CML in a table: read the row under the table's own column headers.
  const cml = m.match(/cml\s*(\d+)/i);
  if (cml) {
    const found = pages.flatMap((p) => {
      const rows = p.content.split('\n').filter((l) => new RegExp(`^\\s*${cml[1]}\\s{2,}`).test(l));
      return /^\s*CML\s{2,}Part/m.test(p.content) && rows.length ? [{ p, rows }] : [];
    });
    if (found.length) {
      found.forEach(({ p }) => source(p));
      const parts = [...new Set(found.flatMap(({ rows }) => rows.map((r) => r.trim().split(/\s{2,}/)[1])))];
      return `${say(`CML ${cml[1]} is of part type`, `CML ${cml[1]} เป็นชิ้นส่วนประเภท`)} **${parts.join(', ')}**`;
    }
    return say(`CML ${cml[1]} was not found in the uploaded documents.`, `ไม่พบ CML ${cml[1]} ในเอกสารที่อัปโหลด`);
  }

  const words = [...lower.matchAll(/[a-z]{2,}|\d{2,}/g)].map((x) => x[0]).filter((w) => !STOP.has(w));
  for (const [re, term] of TERMS) if (re.test(m)) words.push(term);

  if (words.includes('api') && !words.some((w) => /^\d/.test(w))) {
    const standards = new Map<string, Page>();
    for (const p of pages) for (const x of p.content.matchAll(/\bAPI (?:RP )?(\d{3})\b/g)) if (!standards.has(x[1])) standards.set(x[1], p);
    if (standards.size) {
      standards.forEach(source);
      return `${say('API standards mentioned:', 'มาตรฐาน API ที่อ้างอิง:')}\n${[...standards].sort().map(([n, p]) => `- API ${n} (p. ${p.page_no})`).join('\n')}`;
    }
  }

  // A section whose heading matches: list its numbered items.
  const flat = pages.flatMap((p) => p.content.split('\n').map((text) => ({ p, text: text.trim() })));
  const heading = flat.findIndex((l) => /^\d+\.\s/.test(l.text) && l.text.length < 60 && words.some((w) => l.text.toLowerCase().includes(w)));
  if (heading >= 0) {
    const number = flat[heading].text.match(/^\d+/)![0];
    const items = flat.slice(heading + 1).filter((l) => new RegExp(`^${number}\\.\\d+\\.?\\s`).test(l.text));
    if (items.length) {
      items.forEach((l) => source(l.p));
      return `**${flat[heading].text}**\n${items.map((l) => `- ${l.text} (p. ${l.p.page_no})`).join('\n')}`;
    }
  }

  const hits = flat
    .map((l) => ({ ...l, score: words.filter((w) => l.text.toLowerCase().includes(w)).length }))
    .filter((l) => l.score > 0 && l.score >= Math.ceil(words.length / 2))
    .sort((a, b) => b.score - a.score).slice(0, 5);
  if (!hits.length) return say('This was not found in the uploaded documents.', 'ไม่พบข้อมูลนี้ในเอกสารที่อัปโหลด');
  hits.forEach((h) => source(h.p));
  return `${say('Matching passages:', 'ข้อความที่เกี่ยวข้อง:')}\n${hits.map((h) => `- "${h.text.replace(/\s{2,}/g, ' ')}" (p. ${h.p.page_no})`).join('\n')}`;
}

