// ============================================================
// AI yordamchi — OFFLINE parser (qoida-asoslangan NLU).
// Matnni tool-call ga aylantiradi. LLM rejimi yoqilmaganda ishlatiladi.
// 3 til: UZ (lotin) · RU · EN. Internet talab qilmaydi.
// ============================================================
import type { Project } from '@/types'
import { searchKnowledge as kbSearch, kbText } from './knowledge'
import { understand, latinize, parseBulkClassSpec } from './offlineNLU'

export interface ToolCall {
  name: string
  args: Record<string, unknown>
}

/** Maxsus (lokal) intentlar — tool emas, UI o'zi bajaradi */
export type LocalIntent =
  | { kind: 'help' }
  | { kind: 'greeting' }
  | { kind: 'thanks' }
  | { kind: 'clear' }
  | { kind: 'undo' }

export type ParseResult =
  | { type: 'tool'; call: ToolCall }
  /** Loyiha ma'lumotlari bilan chuqur tushunish natijasi: bir nechta tool-call va/yoki tayyor javob */
  | { type: 'nlu'; calls: ToolCall[]; answer?: { text: string; navigate?: string } }
  | { type: 'local'; intent: LocalIntent }
  | { type: 'knowledge'; answer: string; question: string }
  | { type: 'unknown'; text: string }

type Entity = 'teacher' | 'class' | 'subject' | 'room' | 'lesson'

const ENTITY_WORDS: [string, Entity][] = [
  ["o'qituvchini", 'teacher'], ["o'qituvchiga", 'teacher'], ["o'qituvchi", 'teacher'],
  ['oqituvchini', 'teacher'], ['oqituvchi', 'teacher'], ['ustozni', 'teacher'], ['ustoz', 'teacher'], ['muallim', 'teacher'],
  ['учителей', 'teacher'], ['учителя', 'teacher'], ['учителю', 'teacher'], ['учитель', 'teacher'], ['педагог', 'teacher'],
  ['teachers', 'teacher'], ['teacher', 'teacher'],
  ['sinfni', 'class'], ['sinfga', 'class'], ['sinflar', 'class'], ['sinf', 'class'], ['guruh', 'class'],
  ['классы', 'class'], ['класса', 'class'], ['классу', 'class'], ['класс', 'class'], ['группа', 'class'],
  ['classes', 'class'], ['class', 'class'], ['grade', 'class'],
  ['fanni', 'subject'], ['fanga', 'subject'], ['fanlar', 'subject'], ['fan', 'subject'], ['predmet', 'subject'],
  ['предметы', 'subject'], ['предмета', 'subject'], ['предмет', 'subject'],
  ['subjects', 'subject'], ['subject', 'subject'],
  ['xonani', 'room'], ['xonaga', 'room'], ['xona', 'room'], ['kabinetni', 'room'], ['kabinet', 'room'],
  ['кабинеты', 'room'], ['кабинета', 'room'], ['кабинет', 'room'], ['аудитория', 'room'], ['комната', 'room'],
  ['rooms', 'room'], ['room', 'room'], ['classroom', 'room'],
  ['darsni', 'lesson'], ['darsga', 'lesson'], ['darslar', 'lesson'], ['dars', 'lesson'],
  ['уроки', 'lesson'], ['урока', 'lesson'], ['урок', 'lesson'], ['lessons', 'lesson'], ['lesson', 'lesson'],
]

const PANEL_ALIASES: Record<string, string> = {
  sinf: 'classes', sinflar: 'classes', fan: 'subjects', fanlar: 'subjects',
  xona: 'rooms', xonalar: 'rooms', kabinet: 'rooms', "o'qituvchi": 'teachers', "o'qituvchilar": 'teachers',
  oqituvchi: 'teachers', oqituvchilar: 'teachers', dars: 'lessons', darslar: 'lessons',
  jadval: 'distribution', taqsimot: 'distribution', tahta: 'distribution', maktab: 'school',
  sozlama: 'settings', sozlamalar: 'settings', hisobot: 'reports', hisobotlar: 'reports',
  konflikt: 'conflicts', konfliktlar: 'conflicts', almashtirish: 'substitution', eksport: 'export',
  "ro'yxat": 'lists', royxat: 'lists', bosh: 'dashboard', tarif: 'tariff', tarifikatsiya: 'tariff',
  класс: 'classes', классы: 'classes', предмет: 'subjects', предметы: 'subjects', кабинет: 'rooms',
  учителя: 'teachers', учитель: 'teachers', урок: 'lessons', уроки: 'lessons', кабинеты: 'rooms', расписание: 'distribution', школа: 'school',
  настройки: 'settings', отчёты: 'reports', отчет: 'reports', отчёт: 'reports', конфликты: 'conflicts', экспорт: 'export', главная: 'dashboard',
  classes: 'classes', subjects: 'subjects', rooms: 'rooms', teachers: 'teachers', lessons: 'lessons',
  schedule: 'distribution', timetable: 'distribution', school: 'school', settings: 'settings',
  reports: 'reports', conflicts: 'conflicts', export: 'export', dashboard: 'dashboard', tariff: 'tariff',
}

/** Kirillcha so'zli shablonlar uchun: JS'ning \b va \w belgilari faqat lotin harflarini taniydi (\bпривет\b hech qachon mos kelmaydi).
 *  Shuning uchun matn (parseCommand) ham, shablon manbasi ham BIR XIL jadval bilan lotinga o'tkaziladi: "не работает" → "ne rabotaet". */
function rx(re: RegExp): RegExp {
  return new RegExp(latinize(re.source), re.flags)
}

function normalize(x: string): string {
  return x.toLowerCase().replace(/[«»“”„‟]/g, '"').replace(/[.,!?;]/g, ' ').replace(/\s+/g, ' ').trim()
}
/** "Qanday qo'shiladi?" — yo'riqnoma savoli, buyruq emas (kirillcha so'zlar uchun \b ishlamaydi, shuning uchun bo'sh joy bilan) */
function isHowTo(t: string): boolean { return rx(/(^|\s)(qanday|qanaqa|how|как|nega|why|почему)(\s|$)/).test(t) }
function escapeReg(x: string): string { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }

function findEntity(txt: string): { entity: Entity | null; rest: string } {
  for (const [w, e] of ENTITY_WORDS) {
    const lw = latinize(w)
    const re = new RegExp(`\\b${escapeReg(lw)}\\b`)
    if (re.test(txt)) return { entity: e, rest: txt.replace(new RegExp(`\\b${escapeReg(lw)}\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim() }
  }
  return { entity: null, rest: txt }
}

/** Ism ajratish — tirnoq yoki ":"/" — " dan keyin (defis ism ichida qolsin) */
function extractName(x: string): string {
  const q = /"(.+?)"/.exec(x)
  if (q && q[1].trim()) return q[1].trim()
  const sep = /(?::|(?:\s[—–\-]\s))/.exec(x)
  if (sep && typeof sep.index === 'number') {
    const after = x.slice(sep.index + sep[0].length).trim()
    if (after) return after
  }
  return x.trim()
}

// --------- Matcherlar ---------

function mHelp(t: string): ParseResult | null {
  if (rx(/\b(yordam|komanda|komandalar|nima\s+qila|what\s+can|help|команды|что\s+ты|как\s+использ\w*|помощь|помоги\w*|справка)\b/).test(t)) return { type: 'local', intent: { kind: 'help' } }
  return null
}
function mGreet(t: string): ParseResult | null {
  if (rx(/^(salom|assalomu|hayrli|hi|hey|hello|привет|здравств|добр(ый|ое))/).test(t)) return { type: 'local', intent: { kind: 'greeting' } }
  if (rx(/^(rahmat|tashakkur|спасибо|благодар|thanks|thank)/).test(t)) return { type: 'local', intent: { kind: 'thanks' } }
  return null
}
function mClear(t: string): ParseResult | null {
  if (rx(/^(tozala|tozalash|clear|очисти|очистка)$/).test(t)) return { type: 'local', intent: { kind: 'clear' } }
  return null
}
function mUndo(t: string): ParseResult | null {
  if (rx(/\b(orqaga|qaytar|undo|отмен\w*|назад)\b/).test(t)) return { type: 'local', intent: { kind: 'undo' } }
  return null
}

const DAY_RE = rx(/\b(dushanba|seshanba|chorshanba|payshanba|juma|shanba|понедельник\w*|вторник\w*|сред(а|у|ы|е|ой)|четверг\w*|пятниц\w*|суббот\w*|monday|tuesday|wednesday|thursday|friday|saturday)\b/)

/** Kuchli amallar: ish vaqti, jadval so'rovi, almashtirish, konflikt, bo'shlar */
function mPowerful(t: string): ParseResult | null {
  // Jadvalni tozalash
  if (rx(/\b(jadval\w*\s+(tozala|o'chir|ochir|удали\w*|очисти\w*|clear|delete))\b/).test(t) || /\b(tozala|o'chir)\b.*\bjadval/.test(t)) {
    return { type: 'tool', call: { name: 'clear_timetable', args: {} } }
  }
  // Konfliktlar / to'qnashuvlar
  if (rx(/\b(to'qnashuv|toqnashuv|konflikt\w*\s+(bor|tekshir|nechta)|конфликт\w*\s+(есть|провер\w*)|check\s+conflict)\b/).test(t)
    || /\b(konflikt|to'qnashuv|toqnashuv)\b/.test(t) && rx(/\b(bor|tekshir|nechta|есть|провер\w*|check)\b/).test(t)) {
    return { type: 'tool', call: { name: 'find_conflicts', args: {} } }
  }
  // O'qituvchining kuni: "Aliyev dushanba kuni dars bermaydi" / "ishlamaydi"
  const dayM = DAY_RE.exec(t)
  if (dayM && rx(/\b(dars\s+bermaydi|ishlamaydi|dam|band\s+emas|не\s+работает|выходн\w*|day\s+off|busaydi)\b/).test(t)) {
    const name = t.replace(DAY_RE, ' ').replace(rx(/\b(kuni|dars\s+bermaydi|ishlamaydi|dam|не\s+работает|выходн\w*|day\s+off|o'qituvchi\w*|oqituvchi\w*|учител\w*|teacher)\b/g), ' ').replace(/\s+/g, ' ').trim()
    if (name) return { type: 'tool', call: { name: 'set_teacher_availability', args: { teacher: name, day: dayM[1], available: false } } }
  }
  // Almashtirish: "Aliyev kelmadi ... dushanba" / "kim almashtiradi"
  if (rx(/\b(kelmadi|kasal|almashtir|o'rinbosar|orinbosar|замен\w*|не\s+(пришёл|пришел|пришла|придет|придёт)|substitut)\b/).test(t) && dayM) {
    const name = t.replace(DAY_RE, ' ').replace(rx(/\b(kelmadi|kasal|almashtir\w*|o'rinbosar|orinbosar|kim|kto|kuni|замен\w*|не\s+(пришёл|пришел|пришла|придет|придёт)|substitut\w*|o'qituvchi\w*|oqituvchi\w*)\b/g), ' ').replace(/\s+/g, ' ').trim()
    if (name) return { type: 'tool', call: { name: 'find_substitute', args: { teacher: name, day: dayM[1] } } }
  }
  // Bo'sh o'qituvchilar: "dushanba 3-darsda kim bo'sh"
  if (dayM && rx(/\b(bo'sh|bosh|band\s+emas|свобод\w*|free)\b/).test(t)) {
    const slotM = rx(/(\d+)\s*[-\s]?\s*(dars|пар|урок|slot|lesson)/).exec(t) || /\b(\d+)\b/.exec(t.replace(DAY_RE, ''))
    if (slotM) return { type: 'tool', call: { name: 'who_is_free', args: { day: dayM[1], slot: Number(slotM[1]) } } }
  }
  // Jadval so'rovi: "5-A jadvalini ko'rsat" / "Aliyev dushanba jadvali"
  if (rx(/\b(jadval\w*|расписани\w*|schedule)\b/).test(t) && rx(/\b(ko'rsat|korsat|qanday|nima|покаж\w*|show|какое)\b/).test(t)) {
    const { entity, rest } = findEntity(t)
    const target = entity === 'teacher' ? 'teacher' : 'class'
    const name = rest.replace(rx(/\b(jadval\w*|расписани\w*|schedule|ko'rsat\w*|korsat\w*|qanday|nima|покаж\w*|show|kuni)\b/g), ' ').replace(DAY_RE, ' ').replace(/\s+/g, ' ').trim()
    const day = dayM ? dayM[1] : undefined
    if (name) return { type: 'tool', call: { name: 'query_schedule', args: { target, name, ...(day ? { day } : {}) } } }
  }
  return null
}

function mSchedule(t: string): ParseResult | null {
  // Yangi: jadvalni tushuntirish / diagnostika / tekshirish
  if (rx(/\b(tekshir|validate|провер\w*|check)\b.*\b(loyiha|проект\w*|project|tayyor|готов\w*|ready)\b/).test(t)
    || rx(/\b(tayyormi|готово\s+ли|is\s+ready)\b/).test(t)) {
    return { type: 'tool', call: { name: 'validate_project', args: {} } }
  }
  if (rx(/\b(tushunt|объясн\w*|explain)\b.*\b(jadval|расписа\w*|schedule|timetable)\b/).test(t)
    || rx(/\b(jadval|расписа\w*|schedule)\b.*\b(tushunt|объясн\w*|explain|haqida|status|holat)\b/).test(t)
    || rx(/\b(jadval\s+qanday|jadval\s+necha|как\s+расписа\w*)\b/).test(t)) {
    return { type: 'tool', call: { name: 'explain_timetable', args: {} } }
  }
  if (rx(/\b(nega|почему|why)\b.*\b(joylash\w*|размест\w*|размещ\w*|placed|qol\w*|остал\w*|unplaced)/).test(t)
    || rx(/\b(unplaced|joylashma\w*|не\s+(размест|размещ)\w*)/).test(t)
    || rx(/\b(dars.*qolib|qolib.*dars|оставш\w*.*урок\w*)\b/).test(t)) {
    return { type: 'tool', call: { name: 'diagnose_unplaced', args: {} } }
  }
  if (rx(/\b(maslahat|совет\w*|hint|suggest|tavsiya)\b/).test(t)
    || rx(/\b(qanday\s+tuzat|как\s+испр\w*|how\s+to\s+fix)\b/).test(t)
    || rx(/\b(muammo|problem|issue)\b.*\b(tuzat|исправ\w*|fix)\b/).test(t)) {
    return { type: 'tool', call: { name: 'suggest_fix', args: {} } }
  }
  if (rx(/\b(yaxshila|yaxshilash|optimize|optimis|улучш\w*)\b/).test(t)) return { type: 'tool', call: { name: 'improve_timetable', args: {} } }
  if (rx(/\b(jadval\s+tuz|jadvalni\s+tuz|avtomatik\s+tuz|состав\w*\s+расписа\w*|созда\w*\s+расписа\w*|сгенерир\w*|generate|build\s+schedule)\b/).test(t)
    || rx(/\b(tuz|состав\w*|generate)\b.*\b(jadval|расписа\w*|schedule|timetable)\b/).test(t)) {
    const m = rx(/(\d+)\s*(urinish|попыт|retr|restart|times?)/).exec(t)
    return { type: 'tool', call: { name: 'generate_timetable', args: m ? { restarts: Number(m[1]) } : {} } }
  }
  return null
}

function mFile(t: string): ParseResult | null {
  if (rx(/\b(saqla|saqlash|сохран\w*|save)\b/).test(t)) return { type: 'tool', call: { name: 'save_project', args: {} } }
  if (rx(/\b(och|ochish|откр\w*|open)\b.*\b(loyiha|fayl|проект\w*|файл\w*|file|project)\b/).test(t)) return { type: 'tool', call: { name: 'open_project', args: {} } }
  if (rx(/\b(yangi\s+loyiha|new\s+project|новый\s+проект\w*|boshidan)\b/).test(t)) return { type: 'tool', call: { name: 'new_project', args: {} } }
  if (rx(/\b(namuna|demo|пример\w*)\b/).test(t)) return { type: 'tool', call: { name: 'load_demo', args: {} } }
  if (rx(/\b(backup|rezerv|zaxira|бэкап\w*|резерв\w*)\b/).test(t)) return { type: 'tool', call: { name: 'backup', args: {} } }
  if (rx(/\b(eksport|chiqar|yuklab|export|download|скача\w*|экспорт\w*)\b/).test(t)) {
    let format = 'excel'
    if (/\bpdf\b/.test(t)) format = 'pdf'
    else if (rx(/\b(word|docx|ворд)\b/).test(t)) format = 'word'
    else if (rx(/\b(png|rasm|image|изображ\w*|картинк\w*)\b/).test(t)) format = 'png'
    else if (/\bcsv\b/.test(t)) format = 'csv'
    return { type: 'tool', call: { name: 'export_data', args: { format } } }
  }
  return null
}

/** Til nomlari — "-cha" shakllari bilan ("ruscha", "inglizchaga"); "Rustam", "O'zbekiston" kabi so'zlarga mos kelmaydi */
const LANG_UZ = rx(/\b(o'zbek(cha\w*)?|uzbek(cha\w*)?|lotin(cha\w*)?|узбек\w*|uz)\b/)
const LANG_RU = rx(/\b(rus(cha\w*)?|русск\w*|russian|ru)\b/)
const LANG_EN = rx(/\b(ingliz\w*|английск\w*|english|en)\b/)
/** "ruscha", "на русский", "to english" — fan nomi ("Ingliz tili") bilan adashmaydigan til ko'rsatkichlari */
const LANG_TARGET = rx(/\b(o'zbekcha\w*|uzbekcha\w*|lotincha\w*|ruscha\w*|inglizcha\w*)\b|\b(на|to|into)\s+(русск|английск|узбекск|russian|english|uzbek)\w*/)
const SWITCH_VERB = rx(/\b(qil\w*|o'tkaz\w*|o'zgartir\w*|almashtir\w*|tanla\w*|bo'lsin|switch|change|set|смени\w*|поменя\w*|переключ\w*|сделай|перейд\w*|включи)\b/)

function mSettings(t: string): ParseResult | null {
  const lang = LANG_UZ.test(t) ? 'uz' : LANG_RU.test(t) ? 'ru' : LANG_EN.test(t) ? 'en' : null
  if (lang) {
    // "til: rus" / "язык русский" / "language english" yoki "tilni ruscha qil" / "inglizchaga o'tkaz" / "переключи на русский"
    const named = rx(/\b(til|язык|language)\b/).test(t)
    const asked = SWITCH_VERB.test(t) && (LANG_TARGET.test(t) || rx(/\b(tilni|tilga|языка?|языку)\b/).test(t))
    if (named || asked) return { type: 'tool', call: { name: 'set_language', args: { lang } } }
  }
  if (rx(/\b(qorong\w*|dark|тёмн\w*|темн\w*)\b/).test(t)) return { type: 'tool', call: { name: 'set_theme', args: { theme: 'dark' } } }
  if (rx(/\b(yorug\w*|light|светл\w*)\b.*\b(rejim\w*|mode|mavzu\w*|тем\w*|реж\w*)\b/).test(t)) return { type: 'tool', call: { name: 'set_theme', args: { theme: 'light' } } }
  return null
}

function mShow(t: string): ParseResult | null {
  const show = rx(/\b(ko'rsat|korsat|покаж\w*|show|open|och)\b/).test(t)
  if (show && rx(/\b(hisobot|отчёт|отчет|report)/).test(t)) return { type: 'tool', call: { name: 'navigate', args: { panel: 'reports' } } }
  if (show && rx(/\b(konflikt|конфликт|conflict)/).test(t)) return { type: 'tool', call: { name: 'navigate', args: { panel: 'conflicts' } } }
  return null
}

function mAnalytics(t: string): ParseResult | null {
  // Eng band o'qituvchi
  if (rx(/\b(eng\s+band|eng\s+ko'p\s+(yuklama|dars|band)|самый\s+занят\w*|busiest)\b/).test(t)) {
    return { type: 'tool', call: { name: 'busiest_teacher', args: {} } }
  }
  // Jadval sifati / statistika
  if (rx(/\b(jadval\s+(sifat|holat|statist)|качеств\w*|schedule\s+stat)\b/).test(t)) {
    return { type: 'tool', call: { name: 'schedule_stats', args: {} } }
  }
  // Yuklama so'rovi: "Aliyev yuklamasi", "o'qituvchi yuklamasi"
  if (rx(/\b(yuklama|yuklamasi|нагрузк\w*|load)\b/).test(t)) {
    const { entity, rest } = findEntity(t)
    const name = rest.replace(rx(/\b(yuklama\w*|нагрузк\w*|load|qancha|nechta|сколько)\b/g), ' ').replace(/\s+/g, ' ').trim()
    if (entity === 'class' && name) return { type: 'tool', call: { name: 'class_load', args: { class: name } } }
    if (name) return { type: 'tool', call: { name: 'teacher_load', args: { teacher: name } } }
  }
  // Sanash: "nechta o'qituvchi"
  if (rx(/\b(nechta|qancha|сколько|how\s+many)\b/).test(t)) {
    const { entity } = findEntity(t)
    if (entity) return { type: 'tool', call: { name: 'count_entities', args: { entity } } }
  }
  // Ro'yxat
  if (rx(/\b(ro'yxat|royxat|список|list)\b/).test(t)) {
    const { entity } = findEntity(t)
    if (entity) return { type: 'tool', call: { name: 'list_entities', args: { entity } } }
  }
  return null
}

/** Bulk sinf yaratish: "1-11 gacha A B sinflar yarat" */
function mBulkClasses(t: string): ParseResult | null {
  // "sinf", "sinflar", "класс(ы)", "class(es)" — so'z boshida (chegarasiz)
  if (!rx(/(sinf|класс|class|grade)/).test(t)) return null
  // Oraliq va harflar: "1-dan 4-gacha A va B", "1-11 a b", "с 1 по 4, буквы А и Б" (matn lotinga o'tkazilgan: А → A, Б → B, В → V)
  const spec = parseBulkClassSpec(t)
  if (spec && rx(/\b(yarat|qo'sh|qosh|созда\w*|добав\w*|add|create)\b/).test(t)) {
    return { type: 'tool', call: { name: 'bulk_add_classes', args: spec } }
  }
  return null
}

/** Oddiy bulk: "11 ta sinf qo'sh", "30 ta o'qituvchi", "17 ta fan", "30 ta xona" */
function mBulkSimple(t: string): ParseResult | null {
  // Faqat qo'shish buyrug'i bilan: "5 sinf jadvali" 5 ta sinf yaratib yubormasligi kerak
  if (!rx(/(qo'sh|qosh|yarat|создай|добав|add|create)/).test(t)) return null
  // "N ta <entity>" naqshi
  const re = rx(/(\d+)\s*(?:ta|шт|pcs?)?\s*(sinf|класс|class|fan|предмет|subject|o'?qituvchi|учител|teacher|xona|кабинет|room|audit)/i)
  const m = re.exec(t)
  if (!m) return null
  // "qo'sh/yarat/add" — ko'p holda bo'ladi; agar yo'q bo'lsa ham, raqam + entity bo'lsa — qo'shish deb qabul
  const count = Number(m[1])
  if (!Number.isFinite(count) || count < 1 || count > 200) return null
  const token = m[2].toLowerCase()
  let tool = ''
  if (rx(/sinf|класс|class/).test(token)) tool = 'bulk_add_classes_simple'
  else if (rx(/fan|предмет|subject/).test(token)) tool = 'bulk_add_subjects'
  else if (rx(/qituvchi|учител|teacher/).test(token)) tool = 'bulk_add_teachers'
  else if (rx(/xona|кабинет|room|audit/).test(token)) tool = 'bulk_add_rooms'
  if (!tool) return null
  return { type: 'tool', call: { name: tool, args: { count } } }
}

function mAdd(t: string): ParseResult | null {
  if (isHowTo(t)) return null
  if (!rx(/\b(yangi|qo'sh|qosh|yarat|добав\w*|созда\w*|add|create|new)\b/).test(t)) return null
  const { entity, rest } = findEntity(t)
  if (!entity) return null
  const cleaned = rest.replace(rx(/\b(yangi|qo'sh|qosh|yarat|добав\w*|созда\w*|add|create|new|пожалуйста|please)\b/g), ' ').replace(/\s+/g, ' ').trim()
  const name = extractName(cleaned)
  if (!name) return null
  const map: Record<Exclude<Entity, 'lesson'>, string> = { teacher: 'add_teacher', class: 'add_class', subject: 'add_subject', room: 'add_room' }
  if (entity === 'lesson') return null // dars uchun to'liq parametr kerak — LLM yaxshiroq
  return { type: 'tool', call: { name: map[entity], args: { name } } }
}

function mDelete(t: string): ParseResult | null {
  if (isHowTo(t)) return null
  if (!rx(/\b(o'chir|ochir|olib\s+tashla|удал\w*|убер\w*|убрать|delete|remove|drop)\b/).test(t)) return null
  const { entity, rest } = findEntity(t)
  if (!entity) return null
  const cleaned = rest.replace(rx(/\b(o'chir\w*|ochir\w*|olib\s+tashla|удал\w*|убер\w*|убрать|delete|remove|drop)\b/g), ' ').replace(/\s+/g, ' ').trim()
  const name = extractName(cleaned)
  if (!name) return null
  return { type: 'tool', call: { name: 'delete_entity', args: { entity, name } } }
}

function mNavigate(t: string): ParseResult | null {
  const nav = rx(/\b(och|ochib|ko'rsat|korsat|open|show|перейд\w*|откр\w*|покаж\w*)\b/).test(t)
  const aliases = Object.entries(PANEL_ALIASES).sort((a, b) => b[0].length - a[0].length)
  for (const [alias, panel] of aliases) {
    if (new RegExp(`\\b${escapeReg(latinize(alias))}\\b`).test(t)) {
      const words = t.split(' ').filter(Boolean).length
      if (nav || words <= 2) return { type: 'tool', call: { name: 'navigate', args: { panel } } }
    }
  }
  return null
}

export function parseCommand(input: string, project?: Project): ParseResult {
  const t = latinize(normalize(input))
  if (!t) return { type: 'unknown', text: input }

  // 1. Suhbat buyruqlari va loyiha ma'lumotiga bog'liq bo'lmagan aniq shablonlar
  const matched =
    mClear(t) || mHelp(t) || mGreet(t) || mUndo(t) ||
    mSchedule(t) || mFile(t) || mSettings(t) || mShow(t) || mBulkClasses(t) || mBulkSimple(t)

  if (matched) return matched

  // 2. Loyiha berilgan bo'lsa — chuqur NLU: ism, sinf, fan, kun va soatni gap ichidan topadi, noaniq nomda so'raydi.
  //    Quyidagi eski shablonlar ismni gapdan "qirqib" olardi (kichik harf, noto'g'ri odam, "30 ta" nomli o'qituvchi ...),
  //    bilimlar bazasi esa buyruqni yo'riqnoma matni bilan almashtirib yuborardi — shuning uchun NLU ulardan oldin.
  if (project) {
    const nlu = understand(input, project)
    if (nlu.calls.length > 0 || nlu.answer) return { type: 'nlu', calls: nlu.calls, answer: nlu.answer }
  }

  // 3. Eski shablonlar (loyihasiz yoki NLU tushunmagan holat uchun)
  const legacy = mPowerful(t) || mAnalytics(t) || mAdd(t) || mDelete(t) || mNavigate(t)
  if (legacy) return legacy

  // 4. Hech narsa mos kelmadi — bilimlar bazasidan izlaymiz
  const kb = searchKB(input)
  if (kb) return kb

  return { type: 'unknown', text: input }
}

/** Bilimlar bazasidan javob izlash */
function searchKB(input: string): ParseResult | null {
  const match = kbSearch(input)
  if (match) {
    const text = kbText(match.entry)
    return { type: 'knowledge', answer: text.answer, question: text.question }
  }
  return null
}
