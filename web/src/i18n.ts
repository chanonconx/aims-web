/**
 * Interface language. English text is the key, so the code stays readable and a missing entry falls back to English.
 * test/i18n.test.ts checks that every text used in the interface has a Thai entry.
 */
export type Lang = 'en' | 'th';

let lang: Lang = 'en';
export const getLang = () => lang;
export function loadLang(): Lang {
  try { return setLang(localStorage.getItem('lang') === 'th' ? 'th' : 'en'); } catch { return setLang('en'); }
}
export function setLang(next: Lang): Lang {
  lang = next;
  document.documentElement.lang = next;
  try { localStorage.setItem('lang', next); } catch { /* private window: the choice lasts until reload */ }
  return next;
}
/** Thai month and day names with the Gregorian year, to match the dates in the data. */
export const locale = () => (lang === 'th' ? 'th-TH-u-ca-gregory' : 'en-GB');

export function tr(en: string, vars: Record<string, unknown> = {}): string {
  const text = (lang === 'th' && TH[en]) || en;
  return text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

/** Translates a message made by the server. `labelOf` turns field names such as pipe_size into labels. */
export function trMessage(message: string, labelOf: (field: string) => string = (f) => f): string {
  if (!message) return '';
  return message.split('; ').map((part) => {
    if (TH[part]) return tr(part);
    for (const [pattern, en] of SERVER_PATTERNS) {
      const m = part.match(pattern);
      if (m) return tr(en, { ...m.groups, ...(m.groups?.fields && { fields: m.groups.fields.split(', ').map(labelOf).join(', ') }) });
    }
    const m = part.match(/^([a-z]+(?:_[a-z]+)+|ca|stress|note|location|service|material) (.+)$/);
    return m ? `${labelOf(m[1])} ${trMessage(m[2])}` : part;
  }).join('; ');
}

export const SERVER_PATTERNS: [RegExp, string][] = [
  [/^(?<value>\S+) already exists here\.$/, '{value} already exists here.'],
  [/^(?<date>\S+) is before the in-service date (?<start>\S+)$/, '{date} is before the in-service date {start}'],
  [/^Line (?<line>.+) is not in the system$/, 'Line {line} is not in the system'],
  [/^CML (?<cml>\S+) does not exist on line (?<line>.+)$/, 'CML {cml} does not exist on line {line}'],
  [/^Test point (?<tp>\S+) does not exist on CML (?<cml>\S+) of line (?<line>.+)$/, 'Test point {tp} does not exist on CML {cml} of line {line}'],
  [/^(?<fields>[a-z_, ]+) is missing$/, '{fields} is missing'],
  [/^Duplicate of row (?<row>\d+) in this file$/, 'Duplicate of row {row} in this file'],
  [/^(?<file>.+) could not be opened as a PDF\.$/, '{file} could not be opened as a PDF.'],
  [/^(?<file>.+) could not be opened as an Excel file\.$/, '{file} could not be opened as an Excel file.'],
  [/^(?<file>.+) has no readable text \(it may be a scanned image\)\.$/, '{file} has no readable text (it may be a scanned image).'],
  [/^No importable data found in (?<file>.+)\. The header row must/, 'No importable data found in {file}. The header row must use the column names of the Info, CML, TP or Thickness sample data.'],
  [/^Pipe size (?<size>[\d.]+)" is not in the outside diameter table\. Enter/, 'Pipe size {size}" is not in the outside diameter table. Enter the outside diameter in the piping information to calculate the required thickness.'],
  [/^Pipe size (?<size>[\d.]+)" is not in the outside diameter table\. Using/, 'Pipe size {size}" is not in the outside diameter table. Using the outside diameter entered for this line.'],
  [/^Pipe size (?<size>[\d.]+)" is not in the structural thickness table\. .*\((?<next>[\d.]+)"\)\.$/, 'Pipe size {size}" is not in the structural thickness table. Using the value of the next larger size ({next}").'],
];

export const TH: Record<string, string> = {
  // Shell and sign-in
  'Sign in to view piping inspection data.': 'เข้าสู่ระบบเพื่อดูข้อมูลตรวจสอบท่อ',
  'Username': 'ชื่อผู้ใช้', 'Password': 'รหัสผ่าน', 'Sign in': 'เข้าสู่ระบบ', 'Sign out': 'ออกจากระบบ',
  'Piping': 'รายการท่อ', 'History': 'ประวัติ', 'View only': 'ดูได้อย่างเดียว', 'Can edit': 'แก้ไขได้', 'Ask the assistant': 'ถามผู้ช่วย',
  // Status
  'Below required': 'ต่ำกว่ากำหนด', 'Watch': 'เฝ้าระวัง', 'Normal': 'ปกติ', 'No data': 'ไม่มีข้อมูล',
  // Piping list
  'Loading piping…': 'กำลังโหลดข้อมูลท่อ…', '{lines} lines, {cmls} CMLs, {points} test points': '{lines} Line, {cmls} CML, {points} จุดวัด',
  'Add piping': 'เพิ่มท่อ', 'Shortest remaining life': 'อายุคงเหลือสั้นที่สุด', '{line}, CML {cml}, test point {tp}': '{line}, CML {cml}, จุดวัด {tp}',
  '{n} yr': '{n} ปี', 'latest': 'ล่าสุด', 'required': 'ที่ต้องการ', 'wall loss': 'การสูญเสียเนื้อท่อ', '{n} mm': '{n} มม.', '{n} mm/yr': '{n} มม./ปี',
  'Test points by status': 'จุดวัดตามสถานะ', '{n} in total': 'ทั้งหมด {n} จุด',
  'Search line, location, material': 'ค้นหา Line, สถานที่, วัสดุ', 'Search piping': 'ค้นหาท่อ', 'Filter by status': 'กรองตามสถานะ', 'All': 'ทั้งหมด',
  'Line number': 'เลข Line', 'Location': 'สถานที่', 'From / To': 'ต้นทาง / ปลายทาง', 'Pipe size': 'ขนาดท่อ', 'Service': 'Service', 'Material': 'วัสดุ', 'CMLs': 'CML',
  'Remaining life': 'อายุคงเหลือ', 'Actions': 'การทำงาน', 'Info': 'ข้อมูล', 'Detail': 'รายละเอียด',
  'No line matches this search.': 'ไม่พบ Line ที่ตรงกับการค้นหา', 'No piping yet. Add the first line, or import a file through the assistant.': 'ยังไม่มีข้อมูลท่อ เพิ่ม Line แรก หรือนำเข้าไฟล์ผ่านผู้ช่วย',
  'Last changed by {user}, {time}': 'แก้ไขล่าสุดโดย {user}, {time}', 'Open detail': 'เปิดรายละเอียด',
  'Its {n} CMLs and all their test points and thickness readings will be deleted too.': 'CML {n} จุด รวมถึงจุดวัดและค่าความหนาทั้งหมดจะถูกลบไปด้วย',
  // Forms and dialogs
  'Close': 'ปิด', 'Cancel': 'ยกเลิก', 'Delete': 'ลบ', 'Edit': 'แก้ไข', 'Add': 'เพิ่ม', 'Save changes': 'บันทึก', 'Edit {what}': 'แก้ไข {what}', 'Delete {what}': 'ลบ {what}', 'Delete {what}?': 'ลบ {what} ใช่ไหม',
  'This cannot be undone.': 'ลบแล้วกู้คืนไม่ได้',
  'Line': 'Line', 'Pipe': 'ท่อ', 'Design': 'การออกแบบ', 'Pressure and temperature': 'ความดันและอุณหภูมิ',
  'From': 'ต้นทาง', 'To': 'ปลายทาง', 'Drawing number': 'เลขที่แบบ', 'In-service date': 'วันที่เริ่มใช้งาน', 'Original thickness': 'ความหนาเริ่มต้น', 'Stress': 'Stress',
  'Joint efficiency': 'Joint efficiency', 'Corrosion allowance': 'ค่าเผื่อการกัดกร่อน', 'Design life': 'อายุการออกแบบ', 'Design pressure': 'ความดันออกแบบ', 'Operating pressure': 'ความดันใช้งาน',
  'Design temperature': 'อุณหภูมิออกแบบ', 'Operating temperature': 'อุณหภูมิใช้งาน', 'Outside diameter': 'เส้นผ่านศูนย์กลางภายนอก',
  'CML number': 'หมายเลข CML', 'Description': 'คำอธิบาย', 'TP number': 'หมายเลข TP', 'Position': 'ตำแหน่ง', 'Note': 'หมายเหตุ', 'Inspection date': 'วันที่ตรวจ', 'Actual thickness': 'ความหนาที่วัดได้',
  'inch': 'นิ้ว', 'mm': 'มม.', 'psi': 'psi', 'years': 'ปี', '°C': '°C', 'degrees': 'องศา',
  'Greater than 0, up to 1': 'มากกว่า 0 ไม่เกิน 1', 'Only for sizes missing from the reference table': 'ใช้เฉพาะขนาดที่ไม่มีในตารางอ้างอิง', 'For example Pipe, Elbow, Tee': 'เช่น Pipe, Elbow, Tee',
  // Line detail
  'In service since': 'เริ่มใช้งาน', 'No readings': 'ยังไม่มีผลวัด', 'Add CML': 'เพิ่ม CML', 'Edit CML {n}': 'แก้ไข CML {n}', 'Loading line…': 'กำลังโหลดข้อมูล Line…',
  'No CML on this line yet': 'Line นี้ยังไม่มี CML',
  'A CML here would need at least {required} mm: design thickness {design} mm, structural thickness {structural} mm, outside diameter {od} mm.': 'CML บน Line นี้ต้องหนาอย่างน้อย {required} มม. (Design thickness {design} มม., Structural thickness {structural} มม., เส้นผ่านศูนย์กลางภายนอก {od} มม.)',
  'Its {n} test points and their thickness readings will be deleted too.': 'จุดวัด {n} จุด และค่าความหนาทั้งหมดจะถูกลบไปด้วย', 'Its {n} thickness readings will be deleted too.': 'ค่าความหนา {n} รายการจะถูกลบไปด้วย',
  'Actual outside diameter': 'เส้นผ่านศูนย์กลางภายนอก', 'Design thickness': 'Design thickness', 'Structural thickness': 'Structural thickness', 'Required thickness': 'ความหนาที่ต้องการ',
  'mm, from design': 'มม. จาก Design', 'mm, from structural': 'มม. จาก Structural',
  'Latest wall thickness by position, in mm. Wall enlarged; dashed line is the required thickness.': 'ความหนาล่าสุดในแต่ละตำแหน่ง (มม.) ภาพขยายความหนาท่อให้เห็นชัด เส้นประคือความหนาที่ต้องการ',
  'Test points': 'จุดวัด', 'Add TP': 'เพิ่ม TP', 'Add test point to CML {n}': 'เพิ่มจุดวัดใน CML {n}', 'Edit test point {n}': 'แก้ไขจุดวัด {n}', 'test point {n}': 'จุดวัด {n}', 'View thickness of test point {n}': 'ดูความหนาของจุดวัด {n}',
  'Latest (mm)': 'ล่าสุด (มม.)', 'Loss (mm/yr)': 'สูญเสีย (มม./ปี)', 'Short term {a}, long term {b}': 'ระยะสั้น {a}, ระยะยาว {b}', 'No test point yet.': 'ยังไม่มีจุดวัด',
  'Thickness at test point {n}': 'ความหนาที่จุดวัด {n}', 'Add thickness': 'เพิ่มค่าความหนา', 'Add thickness to TP {n}': 'เพิ่มค่าความหนาใน TP {n}', 'Edit thickness': 'แก้ไขค่าความหนา', 'Actual thickness (mm)': 'ความหนาที่วัดได้ (มม.)',
  'reading of {date}': 'ผลวัดวันที่ {date}', 'the reading of {date}': 'ผลวัดวันที่ {date}', 'No thickness reading yet.': 'ยังไม่มีค่าความหนา',
  // Charts
  'Pipe cross-section': 'ภาพตัดขวางของท่อ', 'Test point {n}, {deg} degrees, {mm} mm, {status}': 'จุดวัด {n}, {deg} องศา, {mm} มม., {status}',
  'Thickness from {a} to {b} mm, required {r} mm': 'ความหนาจาก {a} ถึง {b} มม. ค่าที่ต้องการ {r} มม.', 'Required {n}': 'ที่ต้องการ {n}', '(original)': '(เริ่มต้น)',
  // History
  'Loading history…': 'กำลังโหลดประวัติ…', 'Change history': 'ประวัติการแก้ไข', 'Every edit and file import, newest first': 'ทุกการแก้ไขและการนำเข้าไฟล์ เรียงจากล่าสุด',
  'Added': 'เพิ่ม', 'Changed': 'แก้ไข', 'Deleted': 'ลบ', 'Filter changes': 'กรองประวัติ', 'Search line or record': 'ค้นหา Line หรือรายการ', 'Search history': 'ค้นหาประวัติ',
  'All actions': 'ทุกการทำงาน', 'All users': 'ผู้ใช้ทั้งหมด', 'All sources': 'ทุกแหล่งที่มา', 'Web page': 'หน้าเว็บ', 'File import': 'นำเข้าไฟล์',
  'Dates': 'ช่วงวันที่', 'From date': 'ตั้งแต่วันที่', 'To date': 'ถึงวันที่', 'Clear filters': 'ล้างตัวกรอง',
  'When': 'เวลา', 'Who': 'ผู้ใช้', 'Through': 'ผ่านทาง', 'Action': 'การทำงาน', 'Record': 'รายการ', 'Values': 'ค่า', '{n} values': '{n} ค่า',
  'No change matches these filters.': 'ไม่พบประวัติที่ตรงกับตัวกรอง', 'No changes yet. Edits and imports will be listed here.': 'ยังไม่มีประวัติ การแก้ไขและการนำเข้าจะแสดงที่นี่',
  '{a}–{b} of {total} changes': '{a}–{b} จาก {total} รายการ', 'Pages': 'หน้า', 'Page {n}': 'หน้า {n}', 'Previous': 'ก่อนหน้า', 'Next': 'ถัดไป', 'Rows per page': 'แถวต่อหน้า',
  // Date picker
  'Choose {label} from calendar': 'เลือก{label}จากปฏิทิน', 'Enter a date as DD/MM/YYYY.': 'กรอกวันที่เป็น วว/ดด/ปปปป (ค.ศ.)', 'Enter a date from {date}.': 'กรอกวันที่ตั้งแต่ {date}', 'Enter a date up to {date}.': 'กรอกวันที่ไม่เกิน {date}', 'DD/MM/YYYY': 'วว/ดด/ปปปป',
  'Previous month': 'เดือนก่อนหน้า', 'Next month': 'เดือนถัดไป', 'Month': 'เดือน', 'Year': 'ปี', 'Clear': 'ล้าง', 'Today': 'วันนี้',
  // Assistant
  'Assistant': 'ผู้ช่วย', 'Basic mode': 'โหมดพื้นฐาน', 'No AI key is configured on the server. A limited set of questions is supported.': 'เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า AI จึงตอบได้เฉพาะคำถามบางรูปแบบ',
  'Clear chat': 'ล้างแชต', 'Make smaller': 'ย่อหน้าต่าง', 'Make larger': 'ขยายหน้าต่าง', 'Close assistant': 'ปิดผู้ช่วย', '{n} PDF files available': 'มีไฟล์ PDF {n} ไฟล์', '1 PDF file available': 'มีไฟล์ PDF 1 ไฟล์', '{n} p.': '{n} หน้า', 'Remove {file}': 'ลบ {file}',
  'What do you want to know?': 'อยากรู้เรื่องอะไร',
  'Ask about the piping data in Thai or English. Attach a PDF to ask about its content.': 'ถามเรื่องข้อมูลท่อได้ทั้งภาษาไทยและอังกฤษ แนบ PDF เพื่อถามเนื้อหาในไฟล์',
  'Ask about the piping data in Thai or English. Attach a PDF to ask about its content, or an .xlsx / .csv file to add and edit data.': 'ถามเรื่องข้อมูลท่อได้ทั้งภาษาไทยและอังกฤษ แนบ PDF เพื่อถามเนื้อหาในไฟล์ หรือแนบ .xlsx / .csv เพื่อเพิ่มและแก้ไขข้อมูล',
  'How many CMLs does line 6-PL-J4N-01110 have?': 'Line 6-PL-J4N-01110 มี CML กี่จุด', 'Which lines have a 6 inch pipe size?': 'Line ใดบ้างที่มีขนาดท่อ 6 นิ้ว', 'What material is line 3-GC-J4N-10018, and when did it enter service?': 'Line 3-GC-J4N-10018 ใช้วัสดุอะไร และเริ่มใช้งานเมื่อไร',
  'Source:': 'ที่มา:', 'Answered in basic mode because the AI service was unavailable.': 'ตอบด้วยโหมดพื้นฐาน เพราะบริการ AI ใช้งานไม่ได้ชั่วคราว', 'Working on it…': 'กำลังหาคำตอบ…',
  'Remove attachment': 'เอาไฟล์แนบออก', 'Ask a question, or attach a file': 'พิมพ์คำถาม หรือแนบไฟล์', 'Message': 'ข้อความ', 'Attach file': 'แนบไฟล์', 'Send': 'ส่ง', 'Piping list': 'รายการท่อ',
  'Rejected': 'ไม่ผ่าน', 'New': 'เพิ่มใหม่', 'Unchanged': 'คงเดิม', 'Confirmed. The result is below.': 'ยืนยันแล้ว ดูผลด้านล่าง', 'Row by row': 'ดูทีละแถว', 'row {n}': 'แถว {n}',
  'Showing {n} of {total} rows, rejected rows first.': 'แสดง {n} จาก {total} แถว เรียงแถวที่ไม่ผ่านก่อน', 'Columns not imported: {columns}': 'คอลัมน์ที่ไม่ได้นำเข้า: {columns}',
  'Cancel import': 'ยกเลิก', 'Import {n} rows': 'นำเข้า {n} แถว', 'Import 1 row': 'นำเข้า 1 แถว', 'Nothing to import': 'ไม่มีข้อมูลให้นำเข้า', 'Imported': 'นำเข้าแล้ว', 'Cancelled, nothing was saved': 'ยกเลิกแล้ว ไม่มีการบันทึก',
  // Messages from the browser side of the API
  'The server cannot be reached. Check your connection and try again.': 'ติดต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสอบการเชื่อมต่อแล้วลองใหม่', 'Something went wrong. Try again.': 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง',
  'Back to piping': 'กลับไปรายการท่อ',
  // Messages from the server
  'Too many messages. Wait a minute and try again.': 'ส่งข้อความถี่เกินไป รอ 1 นาทีแล้วลองใหม่',
  'Too many sign-in attempts. Wait a minute and try again.': 'ลองเข้าสู่ระบบหลายครั้งเกินไป รอ 1 นาทีแล้วลองใหม่',
  'Username or password is incorrect.': 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 'Sign in to continue.': 'เข้าสู่ระบบก่อนใช้งาน', 'Your account is view-only.': 'บัญชีนี้ดูข้อมูลได้อย่างเดียว', 'Your account is view-only and cannot import data.': 'บัญชีนี้ดูข้อมูลได้อย่างเดียว นำเข้าข้อมูลไม่ได้',
  'Invalid id.': 'รหัสรายการไม่ถูกต้อง', 'Not found.': 'ไม่พบข้อมูล', 'Write a message or attach a file.': 'พิมพ์ข้อความหรือแนบไฟล์ก่อนส่ง', 'The file is larger than 15 MB.': 'ไฟล์ใหญ่เกิน 15 MB', 'The request body is not valid JSON.': 'รูปแบบข้อมูลที่ส่งไม่ถูกต้อง',
  'This record already exists.': 'มีรายการนี้อยู่แล้ว', 'Something went wrong on the server. Try again.': 'เซิร์ฟเวอร์เกิดข้อผิดพลาด ลองใหม่อีกครั้ง', 'Attach a .pdf, .xlsx or .csv file.': 'แนบได้เฉพาะไฟล์ .pdf, .xlsx หรือ .csv',
  'This import is no longer waiting for confirmation.': 'การนำเข้านี้ไม่ได้รอการยืนยันแล้ว', 'This line no longer exists.': 'ไม่มี Line นี้แล้ว', 'This record no longer exists.': 'ไม่มีรายการนี้แล้ว', 'The parent record no longer exists.': 'รายการหลักถูกลบไปแล้ว',
  'Not in the system, and this import only updates existing records': 'ไม่มีในระบบ และการนำเข้านี้แก้ไขเฉพาะรายการที่มีอยู่', 'Already in the system, and this import only adds new records': 'มีในระบบแล้ว และการนำเข้านี้เพิ่มเฉพาะรายการใหม่',
  'is required': 'ต้องกรอก', 'is required and must be a number': 'ต้องกรอกและเป็นตัวเลข', 'is required and must be a whole number': 'ต้องกรอกและเป็นจำนวนเต็ม', 'must be a whole number': 'ต้องเป็นจำนวนเต็ม',
  'must be greater than 0': 'ต้องมากกว่า 0', 'must be 0 or more': 'ต้องไม่ต่ำกว่า 0', 'must be 1 or less': 'ต้องไม่เกิน 1', 'must be 360 or less': 'ต้องไม่เกิน 360',
  'must be a valid date (YYYY-MM-DD)': 'ต้องเป็นวันที่ที่ถูกต้อง', 'must not be in the future': 'ต้องไม่เป็นวันในอนาคต',
  '{value} already exists here.': '{value} มีอยู่แล้ว', '{date} is before the in-service date {start}': '{date} อยู่ก่อนวันที่เริ่มใช้งาน {start}',
  'Line {line} is not in the system': 'ไม่มี Line {line} ในระบบ', 'CML {cml} does not exist on line {line}': 'ไม่มี CML {cml} ใน Line {line}', 'Test point {tp} does not exist on CML {cml} of line {line}': 'ไม่มีจุดวัด {tp} ใน CML {cml} ของ Line {line}',
  '{fields} is missing': 'ไม่มีข้อมูล {fields}', 'Duplicate of row {row} in this file': 'ซ้ำกับแถว {row} ในไฟล์นี้',
  '{file} could not be opened as a PDF.': 'เปิด {file} เป็น PDF ไม่ได้', '{file} could not be opened as an Excel file.': 'เปิด {file} เป็นไฟล์ Excel ไม่ได้', '{file} has no readable text (it may be a scanned image).': '{file} ไม่มีข้อความให้อ่าน (อาจเป็นภาพสแกน)',
  'No importable data found in {file}. The header row must use the column names of the Info, CML, TP or Thickness sample data.': 'ไม่พบข้อมูลที่นำเข้าได้ใน {file} แถวหัวตารางต้องใช้ชื่อคอลัมน์ตามตัวอย่าง Info, CML, TP หรือ Thickness',
  'Pipe size {size}" is not in the outside diameter table. Enter the outside diameter in the piping information to calculate the required thickness.': 'ไม่มีท่อขนาด {size}" ในตารางเส้นผ่านศูนย์กลางภายนอก กรอกค่านี้ในข้อมูลท่อเพื่อคำนวณความหนาที่ต้องการ',
  'Pipe size {size}" is not in the outside diameter table. Using the outside diameter entered for this line.': 'ไม่มีท่อขนาด {size}" ในตารางเส้นผ่านศูนย์กลางภายนอก จึงใช้ค่าที่กรอกไว้ใน Line นี้',
  'Pipe size {size}" is not in the structural thickness table. Using the value of the next larger size ({next}").': 'ไม่มีท่อขนาด {size}" ในตาราง Structural thickness จึงใช้ค่าของขนาดถัดไป ({next}")',
};
