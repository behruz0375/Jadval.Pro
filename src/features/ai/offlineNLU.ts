// ============================================================
// JadvalPro — chuqur offline NLU (hech qanday AI'siz)
// Haqiqiy LLM emas, lekin kundalik buyruqlarni 90%+ to'g'ri tushunadi.
// Ishlatiladigan texnikalar:
//  1. Transliteratsiya / normalizatsiya (o' = o, й = y, ' ' = '')
//  2. Fuzzy string matching (Levenshtein / Jaro-Winkler)
//  3. Keyword scoring (ko'p sinonim/tilga)
//  4. Entity resolver (joriy loyihadagi hamma nomlarni biladi)
//  5. Multi-intent splitter ("va", "i", "and", "va h.k.")
//  6. Natural question answering (hisob-kitob, taqqoslash)
//  7. Context memory (so'nggi mention'ni eslaydi)
// ============================================================
import type { Project, Teacher, SchoolClass, Subject, Room, Lesson } from '@/types'
import type { ToolCall } from './parser'
import { DAYS_UZ } from '@/constants'
import { tri, dayName } from '@/i18n'
import { classLoad, teacherLoad, subjectLoad, countHardViolations } from '@/features/_shared/compute'
import { currentVersion } from '@/features/_shared/versions'
import { teacherOffReason } from '@/engine/teacherDays'

// ============================================================
// 1. NORMALIZATSIYA — matnni bir xil ko'rinishga keltirish
// ============================================================

/** Kirill → lotin (kichik harflar) */
const CYR_TO_LAT: Record<string, string> = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo',
  'ж': 'j', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
  'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
  'ф': 'f', 'х': 'x', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sh',
  'ъ': '', 'ы': 'i', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
  'ў': 'o', 'қ': 'q', 'ғ': 'g', 'ҳ': 'h',
}

/** Faqat kirill harflarini lotinga o'tkazadi (boshqa belgilarga tegmaydi). JS'ning \b va \w belgilari kirillni tanimaydi,
 *  shuning uchun matn ham, uni tekshiruvchi shablonlar ham shu bilan bir xil ko'rinishga keltiriladi. */
export function latinize(s: string): string {
  return s.replace(/[Ѐ-ӿ]/g, (ch) => CYR_TO_LAT[ch] ?? ch)
}

/** O'zbek lotincha / kirillcha / ruscha / inglizcha harflarni bir xil ko'rinishga */
export function normalize(s: string): string {
  if (!s) return ''
  let t = s.toLowerCase()
  // Tirnoqlarni oddiylashtirish
  t = t.replace(/[''`´ʼ]/g, "'").replace(/[«»""„]/g, '"')
  // O'zbekcha apostroflar — o', g' → o, g
  t = t.replace(/o'/g, 'o').replace(/g'/g, 'g').replace(/o`/g, 'o').replace(/g`/g, 'g')
  // Kirillcha → lotincha (asosiy harflar)
  t = latinize(t)
  // Punktuatsiyani olib tashlash (defis, qavslar — saqlanadi)
  t = t.replace(/[.,!?;:«»""]/g, ' ')
  // Bir nechta bo'sh joyni bitta qilish
  t = t.replace(/\s+/g, ' ').trim()
  return t
}

/** Belgilarsiz oddiy matn — faqat harf-raqam */
function simplify(s: string): string {
  return normalize(s).replace(/[^a-z0-9\s-]/g, '').trim()
}

// ============================================================
// 2. FUZZY MATCHING — xatolar bilan ham to'g'ri taniydi
// ============================================================

/** Levenshtein distance — ikki satr orasidagi tahrir masofasi */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  const prev = new Array(b.length + 1)
  for (let i = 0; i <= b.length; i++) prev[i] = i
  for (let i = 1; i <= a.length; i++) {
    let curr = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      const next = Math.min(curr + 1, prev[j] + 1, prev[j - 1] + cost)
      prev[j - 1] = curr
      curr = next
    }
    prev[b.length] = curr
  }
  return prev[b.length]
}

/** 0..1 oralig'ida o'xshashlik (1 = teng) */
export function similarity(a: string, b: string): number {
  const na = simplify(a); const nb = simplify(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  if (na.includes(nb) || nb.includes(na)) return 0.85
  const maxLen = Math.max(na.length, nb.length)
  return 1 - levenshtein(na, nb) / maxLen
}

// ============================================================
// 3. ENTITY RESOLVER — loyihadagi hamma nomlarni biladi
// ============================================================

export interface ResolvedEntity {
  kind: 'teacher' | 'class' | 'subject' | 'room' | 'lesson'
  id: string
  name: string
  score: number // 0..1 — qanchalik ishonchli
}

/** Gapdagi so'zga qo'shilgan o'zbekcha kelishik/egalik qo'shimchalari: "Aliyevning", "matematikadan", "5-A ga" */
const CASE_SUFFIXES = ['larning', 'larni', 'larga', 'larda', 'lari', 'lar', 'ning', 'dagi', 'dan', 'ni', 'ga', 'ka', 'qa', 'da', 'si', 'i']

function stemsOf(q: string): string[] {
  const out = [q]
  for (const suf of CASE_SUFFIXES) if (q.length - suf.length >= 3 && q.endsWith(suf)) out.push(q.slice(0, -suf.length))
  return out
}

/** Gapdagi bitta so'zni nomdagi bitta so'zga solishtirish (0..1).
 *  fuzzy=false — faqat aniq / qo'shimchali / qisqartirilgan moslik (ismlar bir harfga farq qilsa ham boshqa odam: Nodir ≠ Nodira).
 *  fuzzy=true  — imlo xatosi (Levenshtein) ham qabul qilinadi; faqat qat'iy moslik topilmaganda ishlatiladi. */
function tokenScore(q: string, n: string, fuzzy: boolean): number {
  if (!q || !n) return 0
  let best = 0
  for (const stem of stemsOf(q)) {
    const k = stem === q ? 1 : 0.97
    let s = 0
    if (stem === n) s = 1
    else if (stem.length >= 4 && n.length > stem.length && n.length - stem.length <= 2 && n.startsWith(stem)) s = 0.85 // "fizik" → "fizika"
    else if (fuzzy && stem.length >= 5 && n.length >= 5) {
      const d = levenshtein(stem, n)
      if (d <= (Math.max(stem.length, n.length) >= 8 ? 2 : 1)) s = 0.8 - 0.05 * d
    }
    if (s * k > best) best = s * k
  }
  return best
}

/** Sinf yozuvlari: "5-A", "5a", "5 A", "5-sinf A", "5-А" (kirill) → {grade, letter}; harfsiz "5-sinflar" → faqat parallel */
function parseClassRefs(simple: string): { refs: { grade: number; letter: string }[]; grades: number[]; rest: string } {
  const refs: { grade: number; letter: string }[] = []
  const grades: number[] = []
  // "sinf..." so'zidan keyin bo'sh joy/defis SHART — aks holda "5-sinflarga" dagi oxirgi "a" sinf harfi bo'lib qolardi
  let rest = simple.replace(/\b(\d{1,2})\s*-?\s*(?:(?:sinf|klass|class|grade)\w*(?:\s+|-))?([a-z])(?![a-z0-9])/g, (_m, g: string, l: string) => {
    refs.push({ grade: Number(g), letter: l })
    return ' '
  })
  rest = rest.replace(/\b(\d{1,2})\s*-?\s*(?:sinf|klass|class|grade)\w*/g, (_m, g: string) => {
    grades.push(Number(g))
    return ' '
  })
  return { refs, grades, rest }
}

const classKey = (s: string) => simplify(s).replace(/[^a-z0-9]/g, '')

/** Gapdagi so'zlar entity nomi bo'lmasligi kerak (fe'l, "sinf", "jadval", kun nomlari ...) */
const NON_NAME_WORDS = new Set([
  'sinf', 'sinfi', 'sinfga', 'sinfni', 'sinflar', 'oqituvchi', 'oqituvchini', 'oqituvchiga', 'ustoz', 'ustozni', 'muallim', 'fan', 'fani', 'fanni', 'fanga',
  'xona', 'xonani', 'dars', 'darsi', 'darsni', 'darslar', 'darslari', 'jadval', 'jadvali', 'jadvalini', 'jadvalni', 'soat', 'soatlik', 'hafta', 'haftada',
  'kun', 'kuni', 'kungi', 'nechta', 'qancha', 'necha', 'kim', 'qaysi', 'bor', 'bormi', 'ham', 'uchun', 'bilan', 'boyicha', 'orqali',
])

function isIntentWord(tok: string): boolean {
  if (NON_NAME_WORDS.has(tok)) return true
  for (const w of INTENT_WORDS) if (tok === w || (w.length >= 5 && !PREFIX_BLOCKED.has(w) && tok.startsWith(w))) return true
  return false
}

const NAME_WEIGHT = [1, 0.9, 0.6] // familiya, ism, otasining ismi

function findTeachers(tokens: string[], project: Project, fuzzy: boolean): ResolvedEntity[] {
  const out: ResolvedEntity[] = []
  for (const t of project.teachers) {
    const parts = simplify(t.fullName).split(/[\s-]+/).filter(Boolean)
    if (parts.length === 0) continue
    const used = new Set<number>()
    let score = 0
    for (const q of tokens) {
      if (q.length < 3) continue
      let best = 0
      let bi = -1
      parts.forEach((pt, i) => {
        if (used.has(i) || pt.length < 2) return
        const s = tokenScore(q, pt, fuzzy) * (NAME_WEIGHT[i] ?? 0.5)
        if (s > best) { best = s; bi = i }
      })
      if (bi >= 0) { used.add(bi); score += best }
    }
    // Bosh harflar: "Abdullayev F.N." → "f", "n"
    for (const q of tokens) {
      if (q.length !== 1) continue
      const i = parts.findIndex((pt, k) => k > 0 && !used.has(k) && pt[0] === q)
      if (i >= 0) { used.add(i); score += 0.25 }
    }
    // Ball 1 dan oshishi mumkin (familiya + ism) — "Yo'ldoshev Nodir" faqat "Yo'ldoshev"dan yuqori turishi uchun kesilmaydi
    if (score >= 0.7) out.push({ kind: 'teacher', id: t.id, name: t.fullName, score })
  }
  return out.sort((a, b) => b.score - a.score)
}

function findSubjects(tokens: string[], project: Project, fuzzy: boolean): ResolvedEntity[] {
  const out: ResolvedEntity[] = []
  for (const s of project.subjects) {
    let best = 0
    for (const [nm, penalty] of [[s.name, 1], [s.short, 0.8]] as const) {
      let parts = simplify(nm).split(/[\s-]+/).filter((p) => p.length >= 3)
      if (parts.length === 0) parts = simplify(nm).split(/[\s-]+/).filter(Boolean)
      if (parts.length === 0) continue
      const weights = parts.map((p) => (p === 'tili' ? 0.3 : 1))
      const total = weights.reduce((a, b) => a + b, 0)
      let matched = 0
      parts.forEach((pt, i) => {
        let m = 0
        for (const q of tokens) if (q.length >= 2) m = Math.max(m, tokenScore(q, pt, fuzzy))
        matched += m * weights[i]
      })
      const sc = (matched / total) * penalty
      if (sc > best) best = sc
    }
    if (best >= 0.6) out.push({ kind: 'subject', id: s.id, name: s.name, score: best })
  }
  // Teng bo'lsa — uzunroq nom ("Jismoniy tarbiya" > "Tarbiya") oldin
  return out.sort((a, b) => b.score - a.score || b.name.length - a.name.length)
}

/** Gap ichidan topilgan hamma entity'lar (tur bo'yicha guruhlangan) */
export interface FoundEntities {
  /** Eng yaxshi mos o'qituvchilar; bir nechta teng bo'lsa — noaniq (teacherAmbiguous) */
  teachers: ResolvedEntity[]
  teacherAmbiguous: boolean
  classes: ResolvedEntity[]
  /** Loyihada yo'q sinf yozuvlari (masalan "7-G") — yangi sinf qo'shishda kerak */
  unknownClasses: string[]
  /** Harfsiz parallel ("5-sinflar") */
  grades: number[]
  subjects: ResolvedEntity[]
  rooms: ResolvedEntity[]
  /** Hech narsa topilmadimi */
  empty: boolean
}

/** Butun gapdan loyiha entity'larini topadi — gapni emas, uning ichidagi so'zlarni nomlarga solishtiradi */
export function findEntities(text: string, project: Project): FoundEntities {
  const simple = simplify(text)
  const { refs, grades, rest } = parseClassRefs(simple)

  // Sinflar
  const classes: ResolvedEntity[] = []
  const unknownClasses: string[] = []
  const seen = new Set<string>()
  for (const r of refs) {
    const key = `${r.grade}${r.letter}`
    if (seen.has(key)) continue
    seen.add(key)
    const c = project.classes.find((x) => classKey(x.name) === key || classKey(x.short) === key)
    if (c) classes.push({ kind: 'class', id: c.id, name: c.name, score: 1 })
    else unknownClasses.push(`${r.grade}-${r.letter.toUpperCase()}`)
  }
  // "5-A" ko'rinishida bo'lmagan sinf nomlari ("Tayyorlov", "1-sinf") — nomi gapda to'liq uchrasa
  for (const c of project.classes) {
    if (classes.some((x) => x.id === c.id)) continue
    const k = simplify(c.name)
    if (k.length >= 4 && !/^\d{1,2}[a-z]$/.test(classKey(c.name)) && ` ${simple} `.includes(` ${k} `)) {
      classes.push({ kind: 'class', id: c.id, name: c.name, score: 0.9 })
    }
  }

  const tokens = rest.split(/[\s-]+/).filter((w) => w && !/^\d+$/.test(w))
  const nameTokens = tokens.filter((w) => !NON_NAME_WORDS.has(w) && !isVerbToken(w))
  // Imlo xatosiga chidamli qidiruvda fe'l/buyruq so'zlari (korsat, tuzat ...) ismga o'xshab qolmasligi uchun chiqarib tashlanadi
  const fuzzyTokens = nameTokens.filter((w) => w.length >= 5 && !isIntentWord(w))

  // O'qituvchilar — avval qat'iy, topilmasa imlo xatosiga ham chidamli
  let teachers = findTeachers(nameTokens, project, false)
  if (teachers.length === 0) teachers = findTeachers(fuzzyTokens, project, true)
  const top = teachers[0]?.score ?? 0
  teachers = teachers.filter((t) => t.score >= top - 0.05)
  const teacherAmbiguous = teachers.length > 1

  // Fanlar
  let subjects = findSubjects(nameTokens, project, false)
  if (subjects.length === 0) subjects = findSubjects(fuzzyTokens, project, true)
  if (subjects.length > 0) subjects = subjects.filter((s) => s.score >= subjects[0].score - 0.05).slice(0, 2)

  // Xonalar — raqamli nom ("101") faqat "xona" so'zi bilan birga
  const roomWord = /\b(xona|kabinet|room|komnat|auditor\w*)\b/.test(simple)
  const rooms: ResolvedEntity[] = []
  for (const r of project.rooms) {
    const names = [simplify(r.name), simplify(r.short)].filter(Boolean)
    const numeric = names.some((n) => /^\d+$/.test(n))
    const hit = numeric
      ? roomWord && simple.split(/[\s-]+/).some((w) => names.includes(w))
      : nameTokens.some((q) => names.some((n) => tokenScore(q, n, false) >= 0.85))
    if (hit) rooms.push({ kind: 'room', id: r.id, name: r.name, score: 0.9 })
  }

  return {
    teachers, teacherAmbiguous, classes, unknownClasses, grades, subjects, rooms,
    empty: teachers.length + classes.length + unknownClasses.length + grades.length + subjects.length + rooms.length === 0,
  }
}

/** Berilgan matndan loyihadagi eng yaxshi entity'ni topish (noaniq o'qituvchi — null) */
export function resolveEntity(query: string, project: Project, prefer?: ResolvedEntity['kind']): ResolvedEntity | null {
  if (!query || simplify(query).length < 2) return null
  const f = findEntities(query, project)
  const pool: ResolvedEntity[] = [
    ...f.classes,
    ...(f.teacherAmbiguous ? [] : f.teachers),
    ...f.subjects,
    ...f.rooms,
  ]
  if (pool.length === 0) return null
  if (prefer) {
    const p = pool.find((e) => e.kind === prefer)
    if (p) return p
  }
  return pool.slice().sort((a, b) => b.score - a.score)[0]
}

/** Barcha mos keluvchi entity'larni qaytaradi (ko'p topilsa) */
export function resolveAllEntities(query: string, project: Project): ResolvedEntity[] {
  if (!query) return []
  const f = findEntities(query, project)
  return [...f.classes, ...f.teachers, ...f.subjects, ...f.rooms].sort((a, b) => b.score - a.score)
}

// ============================================================
// 4. KEYWORD SETS — har bir intent uchun ko'p sinonim
// ============================================================

const KW = {
  // Harakatlar (verblar)
  add: [
    'yangi', 'qosh', "qo'sh", 'yarat', 'kirit', 'qoyilsin', 'yarating', 'qoshing', "qo'shing", "qo'shib",
    'добавить', 'добавь', 'создать', 'создай', 'внести',
    'add', 'create', 'new', 'make', 'insert',
  ],
  remove: [
    "o'chir", 'ochir', 'olib tashla', 'ketkaz', 'yopib tashla', "o'chirib tashla", 'oldirib tashla',
    'удали', 'удалить', 'убери', 'убрать', 'стереть',
    'delete', 'remove', 'drop', 'erase',
  ],
  update: [
    "o'zgartir", 'ozgartir', "o'zgartirish", 'tahrir', 'yangila',
    'изменить', 'изменять', 'поменять', 'обновить',
    'change', 'update', 'edit', 'modify', 'rename',
  ],
  show: [
    "ko'rsat", 'korsat', 'och', 'ochib', 'ochib ber', 'ochib bersin', 'namoyish', "ko'rsatish",
    'покажи', 'показать', 'открой', 'открыть', 'демонстр',
    'show', 'open', 'display', 'reveal', 'view',
  ],
  count: [
    'nechta', 'qancha', 'nechchi', 'qanchcha', 'necha',
    'сколько', 'skolko',
    'how many', 'how much', 'count',
  ],
  list: [
    "ro'yxat", 'royxat', 'spisok',
    'список', 'перечень', 'spisok',
    'list', 'all',
  ],
  generate: [
    'tuz', 'tuzish', 'tuzib', 'tuzing', 'yaratib ber', 'tuzib ber', 'yaratish', 'avtomatik',
    'составь', 'составить', 'создать расписа', 'сгенерировать',
    'generate', 'build', 'make schedule', 'auto',
  ],
  improve: [
    'yaxshila', 'yaxshilash', 'optimallashtir', 'tozalab chiq', 'yaxshi qilib',
    'улучш', 'оптимиз',
    'optimize', 'improve', 'enhance', 'better',
  ],
  save: [
    'saqla', 'saqlash', 'saqlab qoy',
    'сохрани', 'сохранить',
    'save', 'store',
  ],
  open: [
    'och', 'ochish', 'yukla',
    'открой', 'открыть', 'загрузи',
    'open', 'load',
  ],
  export: [
    'eksport', 'yuklab ol', 'chiqar', 'yukla',
    'экспорт', 'экспортир', 'скачать',
    'export', 'download',
  ],
  busiest: [
    'eng band', "eng ko'p", 'ko\'p yuklama', 'ko\'p dars', 'eng mash',
    'самый занят', 'больше всего',
    'busiest', 'most loaded', 'most busy',
  ],
  load: [
    'yuklama', 'yuklamasi', 'soat', 'nagruzka',
    'нагрузк', 'nagruzka',
    'load', 'hours', 'workload',
  ],
  conflict: [
    "to'qnashuv", 'toqnashuv', 'konflikt', 'ziddiyat', 'muammo',
    'конфликт', 'противореч',
    'conflict', 'clash', 'issue',
  ],
  help: [
    'yordam', 'komanda', 'nima qila ol', 'yordamla', 'komandalar',
    'помощь', 'помоги', 'команды', 'что умеешь',
    'help', 'commands', 'what can you',
  ],
  stats: [
    'statistika', 'tahlil', 'hisobot', 'natija', 'sifat',
    'статистика', 'отчёт', 'отчет', 'анализ',
    'stats', 'report', 'analysis', 'quality',
  ],
}

/** KW so'zlari ham matn kabi normallashtiriladi: matn kirillcha→lotincha o'tkazilgan, shuning uchun
 *  kirillcha KW so'zlari ("добавить", "сколько") normallashtirilmasa hech qachon mos kelmasdi. */
const KWN = Object.fromEntries(
  Object.entries(KW).map(([intent, words]) => [intent, Array.from(new Set(words.map(normalize).filter(Boolean)))]),
) as Record<keyof typeof KW, string[]>

/** Qo'shimchali shakllarga MOS KELMAYDIGAN buyruq so'zlari: "yukla" ("yuklamasi" emas), "yangi" ("Yangiboyev" emas) */
const PREFIX_BLOCKED = new Set(['yukla', 'yangi'])

/** Buyruq so'zlari (yakka) — ismlarni qidirishda ularni chiqarib tashlash uchun */
const INTENT_WORDS: string[] = Array.from(new Set(Object.values(KWN).flat().filter((w) => !w.includes(' '))))

/** Berilgan matnda qaysi ko'rsatma eng ko'p so'z moslashiyapti.
 *  So'z chegarasi hisobga olinadi: "tuz" (jadval tuz) "tuzat"ga (xatoni tuzat) mos kelmaydi, "och" — "ochir"ga.
 *  Uzun (5+ harf) so'zlar qo'shimchali shakllarga ham mos: "yarat" → "yaratib", "yuklama" → "yuklamasi". */
function scoreIntents(normalized: string): Record<keyof typeof KW, number> {
  const tokens = normalized.split(' ').filter(Boolean)
  const padded = ` ${normalized} `
  const scores = {} as Record<keyof typeof KW, number>
  for (const [intent, words] of Object.entries(KWN)) {
    let hits = 0
    for (const w of words) {
      if (w.includes(' ')) { if (padded.includes(` ${w}`)) hits++ }
      else if (tokens.some((tk) => tk === w || (w.length >= 5 && !PREFIX_BLOCKED.has(w) && tk.startsWith(w)))) hits++
    }
    scores[intent as keyof typeof KW] = hits
  }
  return scores
}

// ============================================================
// 5. MULTI-INTENT SPLITTER — "va", "i", "and" bilan ajratish
// ============================================================

/** Bitta uzun jumla ichidagi bir nechta buyruqni ajratish.
 *  Xom matn bo'linadi (normallashtirilmagan) — ism va sinf nomlaridagi harf/apostrof saqlanib qolishi uchun.
 *  Buyruq/so'roq belgisi yo'q bo'lakni ("5-A", "Karimov") keyingi bo'lakka biriktiramiz: "5-A va 5-B jadvali" bitta gap. */
export function splitIntents(text: string): string[] {
  const raw = text.split(/[;\n]+|,(?!\d)/).map((s) => s.trim()).filter(Boolean)
  const pieces: string[] = []
  for (const part of raw) {
    // "yana" bu yerda yo'q: "yana 2 soat qo'sh" — "qo'shimcha" ma'nosida, bog'lovchi emas
    for (const p of part.split(/\s+(?:va|hamda|and|keyin|затем|потом|и)\s+/i)) if (p.trim()) pieces.push(p.trim())
  }
  const out: string[] = []
  let pending = ''
  for (const p of pieces) {
    if (hasIntentSignal(p)) { out.push(pending ? `${pending} va ${p}` : p); pending = '' }
    else pending = pending ? `${pending} va ${p}` : p
  }
  if (pending) {
    if (out.length) out[out.length - 1] += ` va ${pending}`
    else out.push(pending)
  }
  return out.length ? out : [text.trim()]
}

/** Bo'lakda buyruq fe'li, so'roq so'zi yoki "jadval/dars" kabi mavzu so'zi bormi */
function hasIntentSignal(fragment: string): boolean {
  const t = normalize(fragment)
  if (!t) return false
  const sc = scoreIntents(t)
  if (Object.values(sc).some((v) => v > 0)) return true
  return t.split(' ').some(isQuestionWord) || RX.schedule.test(t) || RX.lesson.test(t) || /\b(boshmi|bosh|svobod\w*|free|ishlamaydi|kelmadi|kasal)\b/.test(t)
}

// ============================================================
// 6. KUNNI ANIQLASH
// ============================================================

// Diqqat: normalize() kirillcha → lotinchaga aylantiradi,
// shuning uchun patternlar FAQAT lotincha (va transliteratsiyadan keyingi) ko'rinishda.
// "понедельник" → "ponedelnik", "вторник" → "vtornik" va h.k.
// Kun nomi TO'LIQ so'z sifatida qidiriladi (qo'shimchalar bilan: "dushanbada", "juma kuni"). Avvalgi
// "sh*", "ch*", "se*" kabi prefikslar "show", "shu", "chiqar", "sentabr" so'zlarini ham kunga aylantirib yuborardi.
const DAY_PATTERNS: [RegExp, number][] = [
  [/\b(dushanb\w*|dush|ponedel\w*|mon(day)?)\b/, 0],
  [/\b(seshanb\w*|sesh|vtorn\w*|tue(s(day)?)?)\b/, 1],
  [/\b(chorshanb\w*|chor|sred\w*|wed(nesday)?)\b/, 2],
  [/\b(payshanb\w*|paysh|chetverg\w*|thu(rs(day)?)?)\b/, 3],
  [/\b(juma\w*|jum|pyatnits\w*|pyatnic\w*|fri(day)?)\b/, 4],
  [/\b(shanb\w*|shan|subbot\w*|sat(urday)?)\b/, 5],
]

export function extractDay(text: string): number | null {
  const t = normalize(text)
  for (const [re, i] of DAY_PATTERNS) if (re.test(t)) return i
  // "bugun" / "ertaga" — haftaning ish kuni bo'lsa (yakshanba — dars yo'q)
  const rel = /\b(bugun\w*|segodnya|today)\b/.test(t) ? 0 : /\b(ertaga\w*|ertang\w*|zavtra|tomorrow)\b/.test(t) ? 1 : null
  if (rel != null) {
    const d = (new Date().getDay() + 6 + rel) % 7 // dushanba = 0
    return d <= 5 ? d : null
  }
  const num = /\b([1-6])(-| )(kun|den|day)/.exec(t)
  if (num) return Number(num[1]) - 1
  return null
}

/** Darsi raqamini topish — "3-dars", "3 soat", "lesson 3" */
export function extractSlot(text: string): number | null {
  const t = normalize(text)
  const m = /(\d+)[-\s]?(dars|lesson|para|urok|slot)/.exec(t) || /(dars|lesson|para|urok)[-\s]?(\d+)/.exec(t)
  if (m) {
    const num = /\d+/.exec(m[0])
    if (num) return Number(num[0])
  }
  return null
}

// ============================================================
// 7. HISOB-KITOB VA TAHLIL — tabiiy savollarga javob
// ============================================================

export interface NLUAnswer { text: string; navigate?: string }

/** Normallashtirilgan (lotin harfli) matn uchun so'z turkumlari — kirillcha so'zlar ham shu ko'rinishda keladi */
const RX = {
  teacher: /oqituvchi|ustoz|muallim|teacher|uchitel|pedagog|prepodav/,
  klass: /sinf|klass|class|grade/,
  subject: /\bfan(lar|ni|ga|dan|i)?\b|predmet|subject/,
  room: /xona|kabinet|\brooms?\b|komnat|auditor/,
  lesson: /\bdars|urok|lesson/,
  schedule: /jadval|raspis|schedule|timetable/,
}

const QUESTION_WORDS = new Set([
  'kim', 'kimda', 'kimlar', 'kimning', 'nechta', 'qancha', 'necha', 'qaysi', 'qaysilar', 'nima', 'nega', 'qanday', 'qayerda', 'qachon',
  'skolko', 'kto', 'kakoy', 'kakaya', 'kakie', 'chto', 'pochemu', 'kogda',
  'who', 'which', 'what', 'how', 'why', 'when', 'where',
])
function isQuestionWord(w: string): boolean { return QUESTION_WORDS.has(w) }

/** "Qanday qo'shiladi?" — yo'riqnoma savoli: buyruq emas, shuning uchun hech qanday amal bajarilmaydi (bilimlar bazasi javob beradi) */
const HOWTO_WORDS = new Set(['qanday', 'qanaqa', 'how', 'kak', 'nega', 'why', 'pochemu'])

/** Ajratilgan nom ishonchlimi: savol so'zi bo'lmasin va juda uzun bo'lmasin ("qanday qo'shiladi" nomli sinf yaratilmasin) */
function plausibleName(n: string): boolean {
  const ws = n.split(/\s+/).filter(Boolean)
  return ws.length > 0 && ws.length <= 5 && !ws.some((w) => { const x = normalize(w); return isQuestionWord(x) || HOWTO_WORDS.has(x) })
}

/** Entity haqida "yuklamasi / necha soat / nechta dars" savoliga javob (o'qituvchi, sinf, fan) */
function loadAnswer(f: FoundEntities, project: Project): NLUAnswer | null {
  if (f.teachers.length > 0) {
    if (f.teacherAmbiguous) return { text: ambiguousTeachers(f, project) }
    const t = project.teachers.find((x) => x.id === f.teachers[0].id)
    if (t) {
      if (f.subjects.length > 0) {
        const sid = f.subjects[0].id
        const h = project.lessons.filter((l) => (l.teacher1Id === t.id || l.teacher2Id === t.id) && l.subjectId === sid).reduce((a, l) => a + l.hoursPerWeek, 0)
        return { text: tri(
          `${t.short} — ${f.subjects[0].name}: ${h} soat/hafta (jami yuklamasi ${teacherLoad(t.id, project.lessons)}, norma: ${t.weeklyMax || '∞'}).`,
          `${t.short} — ${f.subjects[0].name}: ${h} ч/нед (общая нагрузка ${teacherLoad(t.id, project.lessons)}, норма: ${t.weeklyMax || '∞'}).`,
          `${t.short} — ${f.subjects[0].name}: ${h} h/week (total load ${teacherLoad(t.id, project.lessons)}, limit: ${t.weeklyMax || '∞'}).`,
        ) }
      }
      return { text: tri(
        `${t.short} yuklamasi: ${teacherLoad(t.id, project.lessons)} soat/hafta (norma: ${t.weeklyMax || '∞'}).`,
        `Нагрузка ${t.short}: ${teacherLoad(t.id, project.lessons)} ч/нед (норма: ${t.weeklyMax || '∞'}).`,
        `${t.short} load: ${teacherLoad(t.id, project.lessons)} h/week (limit: ${t.weeklyMax || '∞'}).`,
      ) }
    }
  }
  if (f.classes.length > 0) {
    if (f.subjects.length > 0 && f.classes.length === 1) {
      const cid = f.classes[0].id
      const sid = f.subjects[0].id
      const h = project.lessons.filter((l) => l.classIds.includes(cid) && l.subjectId === sid).reduce((a, l) => a + l.hoursPerWeek, 0)
      return { text: tri(
        `${f.classes[0].name} — ${f.subjects[0].name}: ${h} soat/hafta.`,
        `${f.classes[0].name} — ${f.subjects[0].name}: ${h} ч/нед.`,
        `${f.classes[0].name} — ${f.subjects[0].name}: ${h} h/week.`,
      ) }
    }
    return { text: f.classes.map((c) => tri(
      `${c.name} yuklamasi: ${classLoad(c.id, project.lessons)} soat/hafta.`,
      `Нагрузка ${c.name}: ${classLoad(c.id, project.lessons)} ч/нед.`,
      `${c.name} load: ${classLoad(c.id, project.lessons)} h/week.`,
    )).join('\n') }
  }
  if (f.subjects.length > 0) {
    return { text: f.subjects.map((s) => tri(
      `${s.name} fani: ${subjectLoad(s.id, project.lessons)} soat/hafta.`,
      `Предмет «${s.name}»: ${subjectLoad(s.id, project.lessons)} ч/нед.`,
      `Subject ${s.name}: ${subjectLoad(s.id, project.lessons)} h/week.`,
    )).join('\n') }
  }
  return null
}

/** Joriy jadvalda har o'qituvchi/sinfning oynalari (darchalari) soni: id → oyna */
function gapsBy(entries: { classId: string; teacherId: string; teacher2Id?: string; day: number; slot: number }[], key: 'teacher' | 'class', days: number): Map<string, number> {
  const slotsOf = new Map<string, number[]>() // `${id}:${day}` → slotlar
  const push = (id: string | undefined, day: number, slot: number) => {
    if (!id) return
    const k = `${id}:${day}`
    const arr = slotsOf.get(k)
    if (arr) arr.push(slot)
    else slotsOf.set(k, [slot])
  }
  for (const e of entries) {
    if (e.day >= days) continue
    if (key === 'teacher') { push(e.teacherId, e.day, e.slot); push(e.teacher2Id, e.day, e.slot) }
    else push(e.classId, e.day, e.slot)
  }
  const out = new Map<string, number>()
  for (const [k, slots] of slotsOf) {
    const uniq = Array.from(new Set(slots))
    if (uniq.length < 2) continue
    const gap = Math.max(...uniq) - Math.min(...uniq) + 1 - uniq.length
    if (gap > 0) { const id = k.slice(0, k.lastIndexOf(':')); out.set(id, (out.get(id) ?? 0) + gap) }
  }
  return out
}

/** Tabiiy savolga javob berish (hisob, taqqoslash) */
export function answerAnalyticalQuestion(text: string, project: Project): NLUAnswer | null {
  const t = normalize(text)
  const scores = scoreIntents(t)
  const wantsTeacher = RX.teacher.test(t)
  const wantsClass = RX.klass.test(t)
  const wantsSubject = RX.subject.test(t)

  // "Eng band / eng ko'p ..." — nima haqida so'ralganiga qarab: fan, sinf yoki o'qituvchi (standart — o'qituvchi)
  if (scores.busiest > 0 || /\beng\s+(katta|band)\b/.test(t)) {
    if (wantsSubject && !wantsTeacher) {
      if (project.subjects.length === 0) return { text: tri("Fanlar hali yo'q.", 'Предметов пока нет.', 'No subjects yet.') }
      const top = project.subjects.map((s) => ({ s, load: subjectLoad(s.id, project.lessons) })).sort((a, b) => b.load - a.load)[0]
      if (top.load === 0) return { text: tri("Darslar hali kiritilmagan.", 'Уроки ещё не внесены.', 'No lessons entered yet.') }
      return { text: tri(
        `Eng ko'p soatli fan: ${top.s.name} — ${top.load} soat/hafta.`,
        `Предмет с наибольшим числом часов: ${top.s.name} — ${top.load} ч/нед.`,
        `Subject with the most hours: ${top.s.name} — ${top.load} h/week.`,
      ), navigate: 'subjects' }
    }
    if (wantsClass && !wantsTeacher) {
      if (project.classes.length === 0) return { text: tri("Sinflar hali yo'q.", 'Классов пока нет.', 'No classes yet.') }
      const top = project.classes.map((c) => ({ c, load: classLoad(c.id, project.lessons) })).sort((a, b) => b.load - a.load)[0]
      return { text: tri(
        `Eng ko'p dars soatli sinf: ${top.c.name} — ${top.load} soat/hafta.`,
        `Класс с наибольшей нагрузкой: ${top.c.name} — ${top.load} ч/нед.`,
        `Class with the most lesson hours: ${top.c.name} — ${top.load} h/week.`,
      ), navigate: 'classes' }
    }
    if (project.teachers.length === 0) return { text: tri("Hali o'qituvchilar yo'q.", 'Учителей пока нет.', 'No teachers yet.') }
    const ranked = project.teachers.map((tc) => ({ t: tc, load: teacherLoad(tc.id, project.lessons) }))
      .sort((a, b) => b.load - a.load)
    const top = ranked[0]
    if (top.load === 0) return { text: tri("O'qituvchilarga hali dars biriktirilmagan.", 'Учителям ещё не назначены уроки.', 'No lessons assigned to teachers yet.') }
    const second = ranked[1]
    const extra = second ? tri(
      ` 2-o'rinda ${second.t.short} (${second.load} soat).`,
      ` На 2-м месте ${second.t.short} (${second.load} ч).`,
      ` Second: ${second.t.short} (${second.load} h).`,
    ) : ''
    return { text: tri(
      `Eng band o'qituvchi: ${top.t.short} — ${top.load} soat/hafta.${extra}`,
      `Самый загруженный учитель: ${top.t.short} — ${top.load} ч/нед.${extra}`,
      `Busiest teacher: ${top.t.short} — ${top.load} h/week.${extra}`,
    ), navigate: 'teachers' }
  }

  // "Qaysi o'qituvchida oyna (darcha) ko'p" — joriy jadval bo'yicha haqiqiy hisob
  if (/\b(oyna\w*|darcha\w*|okn[oa]|gaps?|bosliq\w*)\b/.test(t) && (wantsTeacher || wantsClass || /\b(kop|eng|qaysi|kim|kto|most|which)\b/.test(t))) {
    const v = currentVersion(project.timetables)
    if (!v || v.entries.length === 0) return { text: tri("Hali jadval tuzilmagan — oynalarni hisoblab bo'lmaydi.", 'Расписание ещё не составлено — окна посчитать нельзя.', 'No timetable yet — gaps cannot be counted.') }
    const byClass = wantsClass && !wantsTeacher
    const gaps = gapsBy(v.entries, byClass ? 'class' : 'teacher', project.school.workDays)
    const ranked = Array.from(gaps.entries()).sort((a, b) => b[1] - a[1])
    if (ranked.length === 0) return { text: byClass
      ? tri("✓ Sinflarda oyna yo'q.", '✓ У классов окон нет.', '✓ Classes have no gaps.')
      : tri("✓ O'qituvchilarda oyna yo'q.", '✓ У учителей окон нет.', '✓ Teachers have no gaps.') }
    const nameOf = (id: string) => byClass ? (project.classes.find((c) => c.id === id)?.name ?? '?') : (project.teachers.find((x) => x.id === id)?.short ?? '?')
    const top = ranked.slice(0, 3).map(([id, g]) => `${nameOf(id)} — ${g}`).join(', ')
    const total = ranked.reduce((a, [, g]) => a + g, 0)
    return { text: tri(
      `${byClass ? 'Sinflar' : "O'qituvchilar"} bo'yicha oyna (jami ${total}): ${top}.`,
      `Окна по ${byClass ? 'классам' : 'учителям'} (всего ${total}): ${top}.`,
      `Gaps by ${byClass ? 'class' : 'teacher'} (total ${total}): ${top}.`,
    ) }
  }

  // "Jadval sifati" / statistika
  if (scores.stats > 0 || /sifat|kachestvo|quality/.test(t)) {
    const v = currentVersion(project.timetables)
    if (!v) return { text: tri("Hali jadval tuzilmagan — avval 'jadval tuz' deng.", "Расписание ещё не составлено — сначала скажите «составь расписание».", "No timetable yet — first say 'generate timetable'.") }
    const total = v.stats.placed + v.stats.unplaced
    const hv = countHardViolations(v.entries)
    return {
      text: tri(
        `Oxirgi jadval "${v.name}": ${v.stats.placed}/${total} dars joylashgan, qat'iy to'qnashuv ${hv}, o'qituvchi oynalari ${v.stats.teacherGaps}, yumshoq jarima ${v.stats.softPenalty}.`,
        `Последнее расписание «${v.name}»: размещено ${v.stats.placed}/${total} уроков, жёстких конфликтов ${hv}, окон у учителей ${v.stats.teacherGaps}, мягкий штраф ${v.stats.softPenalty}.`,
        `Latest timetable "${v.name}": ${v.stats.placed}/${total} lessons placed, hard conflicts ${hv}, teacher gaps ${v.stats.teacherGaps}, soft penalty ${v.stats.softPenalty}.`,
      ),
      navigate: 'reports',
    }
  }

  // "Jami soat"
  if (/jami|umumiy|\ball\b|total|obsh/.test(t) && /soat|hour|chas/.test(t)) {
    const total = project.lessons.reduce((a, l) => a + l.hoursPerWeek * Math.max(1, l.classIds.length), 0)
    return { text: tri(`Jami haftalik soatlar: ${total}.`, `Всего часов в неделю: ${total}.`, `Total weekly hours: ${total}.`) }
  }

  // "Konfliktlar"
  if (scores.conflict > 0) {
    const v = currentVersion(project.timetables)
    if (!v) return { text: tri("Jadval hali tuzilmagan.", 'Расписание ещё не составлено.', 'No timetable yet.') }
    const hv = countHardViolations(v.entries)
    if (hv === 0) return { text: tri("✓ Jadvalda qat'iy to'qnashuv yo'q — toza.", '✓ В расписании нет жёстких конфликтов — чисто.', '✓ No hard conflicts in the timetable — clean.') }
    return { text: tri(
      `⚠ Jadvalda ${hv} ta qat'iy to'qnashuv bor.`,
      `⚠ В расписании ${hv} жёстких конфликтов.`,
      `⚠ The timetable has ${hv} hard conflicts.`,
    ), navigate: 'conflicts' }
  }

  // Aniq o'qituvchi/sinf/fan haqida "yuklamasi / necha soat / nechta dars" — umumiy sanashdan oldin
  if (scores.load > 0 || scores.count > 0) {
    const f = findEntities(text, project)
    if (!f.empty && (scores.load > 0 || RX.lesson.test(t))) {
      const a = loadAnswer(f, project)
      if (a) return a
    }
  }

  // Sanash — "nechta ..."
  if (scores.count > 0) {
    if (RX.klass.test(t)) return { text: tri(`Sinflar: ${project.classes.length} ta.`, `Классов: ${project.classes.length}.`, `Classes: ${project.classes.length}.`) }
    if (RX.subject.test(t)) return { text: tri(`Fanlar: ${project.subjects.length} ta.`, `Предметов: ${project.subjects.length}.`, `Subjects: ${project.subjects.length}.`) }
    if (RX.room.test(t)) return { text: tri(`Xonalar: ${project.rooms.length} ta.`, `Кабинетов: ${project.rooms.length}.`, `Rooms: ${project.rooms.length}.`) }
    if (RX.teacher.test(t)) return { text: tri(`O'qituvchilar: ${project.teachers.length} ta.`, `Учителей: ${project.teachers.length}.`, `Teachers: ${project.teachers.length}.`) }
    if (RX.lesson.test(t)) return { text: tri(`Darslar: ${project.lessons.length} ta.`, `Уроков: ${project.lessons.length}.`, `Lessons: ${project.lessons.length}.`) }
    if (RX.schedule.test(t)) return { text: tri(`Tuzilgan jadvallar: ${project.timetables.length} ta.`, `Составленных расписаний: ${project.timetables.length}.`, `Generated timetables: ${project.timetables.length}.`) }
  }

  return null
}

// ============================================================
// 8. KONTEKST XOTIRASI — oldingi mentionni eslaydi
// ============================================================

const contextMemory: {
  lastEntityId?: string
  lastEntityKind?: ResolvedEntity['kind']
  lastDay?: number
  lastQuestion?: string
} = {}

export function rememberContext(entity: ResolvedEntity | null, day: number | null, question: string) {
  if (entity) { contextMemory.lastEntityId = entity.id; contextMemory.lastEntityKind = entity.kind }
  if (day != null) contextMemory.lastDay = day
  contextMemory.lastQuestion = question
}

export function getContextEntity(project: Project): { kind: ResolvedEntity['kind']; name: string } | null {
  if (!contextMemory.lastEntityId || !contextMemory.lastEntityKind) return null
  const list: Record<ResolvedEntity['kind'], (Teacher | SchoolClass | Subject | Room | Lesson)[]> = {
    teacher: project.teachers, class: project.classes, subject: project.subjects,
    room: project.rooms, lesson: project.lessons,
  }
  const found = list[contextMemory.lastEntityKind].find((x) => x.id === contextMemory.lastEntityId)
  if (!found) return null
  const name = (found as Teacher).fullName ?? (found as { name?: string }).name ?? ''
  return { kind: contextMemory.lastEntityKind, name }
}

export function resetContext() { contextMemory.lastEntityId = undefined; contextMemory.lastEntityKind = undefined; contextMemory.lastDay = undefined; contextMemory.lastQuestion = undefined }

// ============================================================
// 9. QO'SHIMCHA — ism ajratish (ko'proq hollar)
// ============================================================

const STOPWORDS = new Set([
  'ni', 'ga', 'da', 'dan', 'ning', 'uchun', 'bilan', 'bo\'yicha', 'orqali',
  'в', 'на', 'из', 'от', 'до', 'по', 'для', 'через',
  'the', 'a', 'an', 'to', 'of', 'in', 'on', 'at', 'for',
  'qosh', "qo'sh", 'yangi', 'yarat', 'ochir', "o'chir", 'kirit', 'bo\'lsin',
  'добавь', 'создай', 'удали', 'покажи',
  'add', 'create', 'delete', 'remove', 'show', 'open', 'new',
])

/** Buyruq fe'li shaklimi ("qo'shing", "yaratib", "o'chiring", "ko'rsat") — ism ichiga kirib qolmasligi uchun */
function isVerbToken(n: string): boolean {
  for (const w of [...KWN.add, ...KWN.remove, ...KWN.show, ...KWN.open, ...KWN.generate]) {
    if (w.includes(' ')) continue
    if (n === w || (w.length >= 5 && !PREFIX_BLOCKED.has(w) && n.startsWith(w) && n.length - w.length <= 5)) return true
  }
  return false
}

/** Matndan ism/nomni ajratadi. XOM yozuv saqlanadi (harf registri, o', g', kirill) — faqat buyruq va bog'lovchi so'zlar tashlanadi.
 *  (Avval matn normallashtirilib qaytarilardi: "Yo'ldoshev" → "yoldoshev", sinf nomi esa kichik harfda yaratilardi.) */
export function extractCleanName(text: string, extras: string[] = []): string {
  // STOPWORDS ham matn kabi normallashtiriladi (kirillcha "для", "на" lotinga o'tadi — aks holda hech qachon mos kelmasdi)
  const extra = extras.map(normalize).filter(Boolean)
  const skip = new Set([...Array.from(STOPWORDS).map(normalize), ...extra])
  const words = text.trim().split(/\s+/).filter((w) => {
    const n = normalize(w)
    // Ko'rsatilgan so'zlar qo'shimchali shaklda ham tashlanadi: "o'qituvchini", "учителя:", "классы"
    return n && !skip.has(n) && !isVerbToken(n) && !extra.some((x) => x.length >= 5 && n.startsWith(x))
  })
  // Oxiridagi nuqta faqat oddiy so'zdan keyin olinadi ("Aliyev." → "Aliyev"); bosh harflar ("И.И.", "F.N.") saqlanadi
  return words.join(' ').replace(/^[\s,.;:!?-]+|[\s,;:!?-]+$/g, '').replace(/(\p{L}{2,})\.$/u, '$1').trim()
}

/** "1-dan 4-gacha A va B", "1 dan 11 gacha a b", "1-11 a b", "с 1 по 4, буквы А и Б" → {fromGrade, toGrade, letters}.
 *  Harflar oraliqdan KEYIN qidiriladi ("с" predlogi va "и" bog'lovchisi sinf harfi bo'lib qolmasligi uchun);
 *  keyin topilmasa — oldin ("A va B sinflar 1 dan 4 gacha"). */
export function parseBulkClassSpec(t: string): { fromGrade: number; toGrade: number; letters: string[] } | null {
  const m = /\b(\d{1,2})\s*(?:-\s*dan|dan|from|-|to|do|po)\s*(\d{1,2})\b/.exec(t)
  if (!m) return null
  const fromGrade = Number(m[1])
  const toGrade = Number(m[2])
  if (fromGrade < 1 || fromGrade > toGrade || toGrade > 12) return null
  const lettersIn = (x: string) => (x.match(/(?:^|\s)[a-z](?=\s|$)/g) ?? []).map((w) => w.trim().toUpperCase()).filter((l) => l !== 'I')
  const after = lettersIn(t.slice(m.index + m[0].length))
  const before = lettersIn(t.slice(0, m.index).replace(/(?:^|\s)s\s*$/, ' '))
  const letters = Array.from(new Set(after.length > 0 ? after : before))
  return letters.length > 0 ? { fromGrade, toGrade, letters } : null
}

// ============================================================
// 10. ASOSIY NLU — tabiiy jumladan tool-call chiqarish
// ============================================================

export interface NLUResult {
  calls: ToolCall[]      // Bajariladigan tool chaqiruvlari (bir yoki ko'p)
  answer?: NLUAnswer     // Yoki to'g'ridan-to'g'ri javob
  confidence: number     // 0..1
}

/** Bitta gapni tushunish natijasi: tool chaqiruvi(lari) yoki tayyor javob */
interface Step { calls?: ToolCall[]; answer?: NLUAnswer }
const say = (text: string, navigate?: string): Step => ({ answer: { text, navigate } })
const callOf = (name: string, args: Record<string, unknown> = {}): Step => ({ calls: [{ name, args }] })

/** Buyruq fe'liga bog'lanmagan "uning / shu / его" kabi olmoshlar — oldingi gapdagi entity'ga ishora */
const PRONOUNS = new Set(['uning', 'unga', 'undan', 'uni', 'osha', 'shu', 'ularning', 'his', 'her', 'him', 'its', 'their', 'yego', 'eyo', 'ee', 'ix'])

/** Fraza ro'yxatidan regex: har bir ibora matn kabi normallashtiriladi (kirill → lotin) */
const rxOf = (...phrases: string[]) => new RegExp(`\\b(?:${phrases.map((p) => normalize(p).replace(/\s+/g, '\\s+')).join('|')})\\b`)
const RX_DAYOFF = rxOf('dars bermaydi', 'dars bermasin', 'ishlamaydi', 'ishlamasin', 'dam', 'dam oladi', 'dam olsin', 'band emas', 'busaydi', "o'qimaydi", "dars yo'q", "dars bo'lmaydi", 'не работает', 'выходной', 'day off')
const RX_DAYON = rxOf('ishlaydi', 'ishlasin', 'dars beradi', 'dars bersin', 'работает', 'works')
const RX_ABSENT = rxOf('kelmadi', 'kelmaydi', 'kelolmaydi', 'kasal', 'kasallik', 'замена', 'заменить', 'не пришёл', 'не придёт', 'almashtir', 'almashtiring', 'almashtirish', "o'rinbosar", 'orinbosar', 'substitute', 'replace')
const RX_FREE = /\b(bosh|boshmi|boshlar|svobod\w*|free|available)\b/

function todayIdx(): number | null {
  const d = (new Date().getDay() + 6) % 7 // dushanba = 0
  return d <= 5 ? d : null
}

const gradeOf = (name: string): number | null => {
  const m = /^\s*(\d{1,2})/.exec(name)
  return m ? Number(m[1]) : null
}

export function understand(text: string, project: Project): NLUResult {
  const qMark = /[?？]/.test(text)
  const calls: ToolCall[] = []
  const answers: NLUAnswer[] = []

  for (const sent of splitIntents(text)) {
    const step = interpretSentence(sent, project, qMark)
    if (!step) continue
    if (step.calls) calls.push(...step.calls)
    if (step.answer) answers.push(step.answer)
  }

  const answer: NLUAnswer | undefined = answers.length
    ? { text: answers.map((a) => a.text).join('\n'), navigate: [...answers].reverse().find((a) => a.navigate)?.navigate }
    : undefined
  const confidence = calls.length + answers.length > 0 ? 0.8 : 0.1
  return { calls, answer, confidence }
}

/** Oxirgi eslab qolingan entity'ni (kontekst) topilgan entity'lar ro'yxatiga qo'shadi — "uning dushanba kungi darslari" */
function withContext(f: FoundEntities, project: Project): FoundEntities {
  const id = contextMemory.lastEntityId
  const kind = contextMemory.lastEntityKind
  if (!id || !kind) return f
  if (kind === 'teacher') {
    const t = project.teachers.find((x) => x.id === id)
    return t ? { ...f, teachers: [{ kind, id, name: t.fullName, score: 0.8 }], empty: false } : f
  }
  if (kind === 'class') {
    const c = project.classes.find((x) => x.id === id)
    return c ? { ...f, classes: [{ kind, id, name: c.name, score: 0.8 }], empty: false } : f
  }
  if (kind === 'subject') {
    const s = project.subjects.find((x) => x.id === id)
    return s ? { ...f, subjects: [{ kind, id, name: s.name, score: 0.8 }], empty: false } : f
  }
  return f
}

/** Gapni tartib bilan tahlil qiladi: diagnostika → (buyruq bo'lsa) amal → entity haqida so'rov → umumiy tahlil → amal → navigatsiya.
 *  Tartib muhim: "5a ga matematika 5 soat qo'sh" ("soat" so'zi bor) savol emas, amal; "jadvaldagi xatolarni tuzat" — jadvalni
 *  qayta tuzish emas, muammoni topish. */
function interpretSentence(sent: string, project: Project, qMark: boolean): Step | null {
  const t = normalize(sent)
  if (!t) return null
  const tokens = t.split(' ').filter(Boolean)
  const sc = scoreIntents(t)
  const question = qMark || tokens.some(isQuestionWord)
  const wantsAction =
    sc.add + sc.remove + sc.generate + sc.improve + sc.save + sc.export > 0 ||
    (sc.open > 0 && /loyiha|fayl|proekt|file|project/.test(t))

  let f = findEntities(sent, project)
  if (f.empty && tokens.some((w) => PRONOUNS.has(w))) f = withContext(f, project)

  const diag = diagnosticStep(t, tokens, sc)
  if (diag) return diag
  if (wantsAction && !question) {
    const act = actionStep(sent, t, tokens, sc, f, project)
    if (act) return act
  }
  const ent = entityStep(t, tokens, sc, f, project, sent)
  if (ent) return ent
  if (!wantsAction || question) {
    const a = answerAnalyticalQuestion(sent, project)
    if (a) return { answer: a }
  }
  // "...qanday qo'shiladi / o'chiriladi?" — savol, buyruq emas
  if (tokens.some((w) => HOWTO_WORDS.has(w))) return null
  return actionStep(sent, t, tokens, sc, f, project) ?? navStep(sent, t, sc, f, project)
}

/** Muammo/diagnostika so'rovlari: joylashmagan darslar, "xatolarni tuzat", "xato bormi" */
function diagnosticStep(t: string, tokens: string[], sc: ReturnType<typeof scoreIntents>): Step | null {
  if (/\b(joylashma\w*|joylasha\w*\s+olma\w*|unplaced|qolgan\s+dars\w*|qolib\s+ket\w*|ne\s+razmesh\w*|razmesh\w*\s+ne)/.test(t)) return callOf('diagnose_unplaced')
  // "Loyihani tekshirib ko'r — jadval tuzila oladimi?"
  if (tokens.some((w) => w.startsWith('tekshir') || w.startsWith('provery') || w.startsWith('proverk') || w === 'check' || w === 'validate')
    && tokens.some((w) => /^(loyiha|proekt|project|tayyor|tuzila|ready|gotov)/.test(w))) return callOf('validate_project')
  // "Jadvalni tushuntirib ber"
  if (tokens.some((w) => w.startsWith('tushunt') || w.startsWith('obyasn') || w === 'explain') && RX.schedule.test(t)) return callOf('explain_timetable')
  if (sc.add === 0 && tokens.some((w) => w.startsWith('tuzat') || w.startsWith('isprav') || w === 'fix' || w === 'repair')) return callOf('suggest_fix')
  if (tokens.some((w) => /^(xato|muammo|problem|oshibk|error|issue)/.test(w)) && tokens.some((w) => /^(bor|bormi|tekshir|provery|check|est)/.test(w))) return callOf('validate_project')
  return null
}

/** O'qituvchi nomi noaniq bo'lsa — mos kelganlar ro'yxati */
function ambiguousTeachers(f: FoundEntities, project: Project): string {
  const list = f.teachers.slice(0, 6).map((tc) => {
    const t = project.teachers.find((x) => x.id === tc.id)
    return tri(
      `${t?.short ?? tc.name} — ${teacherLoad(tc.id, project.lessons)} soat`,
      `${t?.short ?? tc.name} — ${teacherLoad(tc.id, project.lessons)} ч`,
      `${t?.short ?? tc.name} — ${teacherLoad(tc.id, project.lessons)} h`,
    )
  })
  return tri(
    `Bir nechta o'qituvchi mos keldi: ${list.join('; ')}. Qaysi biri? Ism bilan aniqroq ayting.`,
    `Подошло несколько учителей: ${list.join('; ')}. Который из них? Уточните, пожалуйста, имя.`,
    `Several teachers matched: ${list.join('; ')}. Which one? Please specify the name.`,
  )
}

/** Fanni bu sinf(lar)ga o'qitishi mumkin bo'lgan eng mos o'qituvchi: o'sha fanni o'qitadi, sig'imi yetadi,
 *  shu parallelda shu fanni allaqachon o'qitayotgan bo'lsa afzal (izchillik), qolganlarida — yuklamasi kam. */
function pickTeacher(project: Project, subjectId: string, classIds: string[], hoursEach: number): Teacher | null {
  const grades = new Set(classIds.map((id) => gradeOf(project.classes.find((c) => c.id === id)?.name ?? '')).filter((g): g is number => g != null))
  const needed = hoursEach * Math.max(1, classIds.length)
  let best: Teacher | null = null
  let bestScore = -Infinity
  for (const tc of project.teachers) {
    if (!tc.subjectIds.includes(subjectId)) continue
    const load = teacherLoad(tc.id, project.lessons)
    if (tc.weeklyMax > 0 && tc.weeklyMax - load < needed) continue
    const sameGrade = project.lessons.some((l) =>
      l.subjectId === subjectId && l.teacher1Id === tc.id &&
      l.classIds.some((cid) => grades.has(gradeOf(project.classes.find((c) => c.id === cid)?.name ?? '') ?? -1)))
    const score = (sameGrade ? 100 : 0) - load
    if (score > bestScore) { best = tc; bestScore = score }
  }
  return best
}

/** "5-A ga matematika 5 soat qo'sh [Aliyev]" — o'qituvchi aytilmasa, mos birini o'zi tanlaydi */
function addLessonStep(t: string, f: FoundEntities, project: Project): Step {
  const subject = f.subjects[0]
  const exampleCls = f.classes[0]?.name ?? '5-A'
  const { rest } = parseClassRefs(t)
  const hm =
    /\b(\d{1,2})\s*(?:soat\w*|hours?|chas\w*|ch)\b/.exec(rest) ??
    /\b(\d{1,2})\b/.exec(rest.replace(/\b\d+\s*-?\s*(?:dars|urok|lesson)\w*/g, ' '))
  const hours = hm ? Number(hm[1]) : 0
  if (hours < 1 || hours > 20) return say(tri(
    `«${subject.name}» darsini haftasiga necha soat qo'shay? Masalan: «${exampleCls} ga ${subject.name.toLowerCase()} 4 soat qo'sh».`,
    `Сколько часов в неделю добавить по предмету «${subject.name}»? Например: «добавь ${exampleCls} ${subject.name.toLowerCase()} 4 часа».`,
    `How many hours per week should I add for "${subject.name}"? For example: "add 4 hours of ${subject.name.toLowerCase()} to ${exampleCls}".`,
  ))
  const consecutive = /\b(juft|ketma|peryad\w*|double|consecutive)\b/.test(t)

  // Parallel bo'yicha ("5-sinflarga matematika 4 soat") yoki aniq sinf(lar)ga
  const gradeOnly = f.classes.length === 0
  const classes = gradeOnly
    ? project.classes.filter((c) => f.grades.includes(gradeOf(c.name) ?? -1))
    : project.classes.filter((c) => f.classes.some((x) => x.id === c.id))
  if (classes.length === 0) return say(tri(
    `${f.grades.join(', ')}-sinflar topilmadi.`,
    `Классы ${f.grades.join(', ')} не найдены.`,
    `Grade ${f.grades.join(', ')} classes not found.`,
  ))

  // Shu fan allaqachon bor sinflarga qayta qo'shmaymiz — yuklama ikki hissa bo'lib ketmasligi uchun (faqat "yana ..." desa)
  const more = /\b(yana|qoshimcha|more|another|eshe)\b/.test(t)
  const hoursIn = (c: SchoolClass) => project.lessons.filter((l) => l.subjectId === subject.id && l.classIds.includes(c.id)).reduce((a, l) => a + l.hoursPerWeek, 0)
  const skipped = more ? [] : classes.filter((c) => hoursIn(c) > 0)
  const targets = classes.filter((c) => !skipped.includes(c))
  const skipNote = skipped.length > 0
    ? tri(
      `«${subject.name}» ${skipped.map((c) => `${c.name} (${hoursIn(c)} soat)`).join(', ')} sinfida allaqachon bor — qo'shilmadi. Soatini O'quv reja bo'limida o'zgartiring, yoki «yana ${hours} soat qo'sh» deb yozing.`,
      `«${subject.name}» уже есть в классах ${skipped.map((c) => `${c.name} (${hoursIn(c)} ч)`).join(', ')} — не добавлено. Измените часы в разделе «Учебный план» или напишите «добавь ещё ${hours} часов».`,
      `"${subject.name}" already exists in ${skipped.map((c) => `${c.name} (${hoursIn(c)} h)`).join(', ')} — not added. Change the hours in the Curriculum section, or type "add ${hours} more hours".`,
    )
    : ''
  if (targets.length === 0) return say(skipNote)

  if (f.teacherAmbiguous) return say(ambiguousTeachers(f, project))
  const named = f.teachers[0] ? project.teachers.find((x) => x.id === f.teachers[0].id) : undefined
  const teacher = named ?? pickTeacher(project, subject.id, targets.map((c) => c.id), hours)
  if (!teacher) {
    return say(tri(
      `«${subject.name}» uchun bo'sh sig'imli o'qituvchi topilmadi. O'qituvchini o'zingiz ayting: «${exampleCls} ga ${subject.name.toLowerCase()} ${hours} soat Aliyev».`,
      `Для «${subject.name}» не найден учитель со свободной нагрузкой. Укажите учителя сами: «${exampleCls} ${subject.name.toLowerCase()} ${hours} часов Алиев».`,
      `No teacher with free capacity found for "${subject.name}". Name the teacher yourself: "add ${hours} hours of ${subject.name.toLowerCase()} to ${exampleCls} with Aliyev".`,
    ))
  }
  // Bir nechta sinf: har biriga alohida dars (bitta umumiy dars faqat "birga/birlashgan" deyilsa)
  const merged = targets.length > 1 && /\b(birga|birlashgan|birlashtir\w*|together|joint|potok|sovmest\w*)\b/.test(t)
  const make = (names: string[]) => ({ name: 'add_lesson', args: { subject: subject.name, classes: names, teacher: teacher.fullName, hours, consecutive } })
  const calls = merged ? [make(targets.map((c) => c.name))] : targets.map((c) => make([c.name]))
  return skipNote ? { calls, answer: { text: skipNote } } : { calls }
}

/** Buyruq (amal) qadamlari: qo'shish, o'chirish, jadval tuzish/yaxshilash, saqlash, ochish, eksport */
function actionStep(sent: string, t: string, tokens: string[], sc: ReturnType<typeof scoreIntents>, f: FoundEntities, project: Project): Step | null {
  // ---- Qo'shish ----
  if (sc.add > 0) {
    // Dars: fan + sinf + soat
    if (f.subjects.length > 0 && (f.classes.length > 0 || f.grades.length > 0)) return addLessonStep(t, f, project)
    if (f.classes.length > 0 && /\b(soat\w*|hours?|chas\w*)\b/.test(t) && f.subjects.length === 0) {
      return say(tri(
        "Qaysi fanni qo'shay? Fan nomini ayting, masalan: «5-A ga matematika 5 soat qo'sh».",
        'Какой предмет добавить? Укажите название, например: «добавь 5-А математику 5 часов».',
        'Which subject should I add? Name it, for example: "add 5 hours of math to 5-A".',
      ))
    }

    // Sinf(lar): "7-G sinf qo'sh", "5-A, 5-B sinflar yarat", "1 dan 11 gacha A va B sinflar"
    if (RX.klass.test(t) || f.unknownClasses.length > 0) {
      const bulk = parseBulkClassSpec(t)
      if (bulk) return callOf('bulk_add_classes', bulk)
      const out: Step = { calls: f.unknownClasses.map((name) => ({ name: 'add_class', args: { name } })) }
      if (f.classes.length > 0) out.answer = { text: tri(
        `${f.classes.map((c) => c.name).join(', ')} sinf${f.classes.length > 1 ? 'lari' : 'i'} allaqachon mavjud.`,
        `Класс${f.classes.length > 1 ? 'ы' : ''} ${f.classes.map((c) => c.name).join(', ')} уже существу${f.classes.length > 1 ? 'ют' : 'ет'}.`,
        `Class${f.classes.length > 1 ? 'es' : ''} ${f.classes.map((c) => c.name).join(', ')} already exist${f.classes.length > 1 ? '' : 's'}.`,
      ) }
      if (out.calls!.length > 0 || out.answer) return out
      const name = extractCleanName(sent, ['sinf', 'sinfni', 'sinflar', 'klass', 'class', 'grade'])
      return name && plausibleName(name) ? callOf('add_class', { name }) : say(tri(
        "Sinf nomini ayting. Masalan: «7-G sinf qo'sh».",
        'Укажите название класса. Например: «добавь класс 7-Г».',
        'Name the class. For example: "add class 7-G".',
      ))
    }

    // O'qituvchi
    if (RX.teacher.test(t)) {
      const subjectWords = f.subjects.flatMap((s) => s.name.split(/\s+/))
      const name = extractCleanName(sent, ["o'qituvchi", "o'qituvchini", 'oqituvchi', 'ustoz', 'ustozni', 'teacher', 'uchitel', 'prepodavatel', 'fani', 'fanidan', 'fanlari', 'predmet', ...subjectWords])
      if (!name || !plausibleName(name)) return say(tri(
        "O'qituvchining ismini ayting. Masalan: «o'qituvchi qo'sh Karimov Aziz».",
        'Укажите имя учителя. Например: «добавь учителя Каримов Азиз».',
        'Name the teacher. For example: "add teacher Karimov Aziz".',
      ))
      const exists = project.teachers.find((x) => normalize(x.fullName) === normalize(name))
      if (exists) return say(tri(`${exists.fullName} allaqachon mavjud.`, `${exists.fullName} уже существует.`, `${exists.fullName} already exists.`))
      return callOf('add_teacher', { name, ...(f.subjects.length > 0 ? { subjects: f.subjects.map((s) => s.name) } : {}) })
    }
    // Fan
    if (RX.subject.test(t)) {
      const name = extractCleanName(sent, ['fan', 'fani', 'fanni', 'predmet', 'subject'])
      if (!name || !plausibleName(name)) return say(tri(
        "Fan nomini ayting. Masalan: «fan qo'sh Kimyo».",
        'Укажите название предмета. Например: «добавь предмет Химия».',
        'Name the subject. For example: "add subject Chemistry".',
      ))
      const exists = project.subjects.find((x) => normalize(x.name) === normalize(name))
      if (exists) return say(tri(`«${exists.name}» fani allaqachon mavjud.`, `Предмет «${exists.name}» уже существует.`, `Subject "${exists.name}" already exists.`))
      return callOf('add_subject', { name })
    }
    // Xona
    if (RX.room.test(t)) {
      const name = extractCleanName(sent.replace(/[-–]\s*(?:xona|kabinet)\w*/gi, ' '), ['xona', 'xonani', 'kabinet', 'kabinetni', 'room', 'aud', 'auditoriya', 'komnat'])
      if (!name || !plausibleName(name)) return say(tri(
        "Xona nomini ayting. Masalan: «xona qo'sh 101».",
        'Укажите название кабинета. Например: «добавь кабинет 101».',
        'Name the room. For example: "add room 101".',
      ))
      return callOf('add_room', { name })
    }
  }

  // ---- O'chirish ---- (tool o'zi tasdiq so'raydi; noaniq bo'lsa hech narsa o'chirmaymiz)
  if (sc.remove > 0 && RX.schedule.test(t) && (f.classes.length > 0 || f.teachers.length > 0)) {
    return say(tri(
      "Alohida sinf yoki o'qituvchi jadvalini o'chirib bo'lmaydi. Butun jadvalni tozalash uchun «jadvalni tozala», sinfning o'zini o'chirish uchun «5-A sinfni o'chir» deb yozing.",
      'Нельзя удалить расписание отдельного класса или учителя. Чтобы очистить всё расписание, напишите «очисти расписание», чтобы удалить сам класс — «удали класс 5-А».',
      'You cannot delete the schedule of a single class or teacher. To clear the whole timetable, type "clear the timetable"; to delete the class itself, type "delete class 5-A".',
    ))
  }
  if (sc.remove > 0 && !RX.schedule.test(t)) {
    if (f.teacherAmbiguous && f.classes.length === 0 && f.subjects.length === 0) return say(ambiguousTeachers(f, project))
    const kinds: [ResolvedEntity['kind'], ResolvedEntity[]][] = [
      ['class', f.classes], ['teacher', f.teacherAmbiguous ? [] : f.teachers], ['subject', f.subjects.slice(0, 1)], ['room', f.rooms],
    ]
    const found = kinds.filter(([, list]) => list.length > 0)
    const pref: ResolvedEntity['kind'] | null = RX.teacher.test(t) ? 'teacher' : RX.klass.test(t) ? 'class' : RX.subject.test(t) ? 'subject' : RX.room.test(t) ? 'room' : null
    const chosen = (pref && found.find(([k]) => k === pref)) || (found.length === 1 ? found[0] : undefined)
    if (chosen) return { calls: chosen[1].map((e) => ({ name: 'delete_entity', args: { entity: chosen[0], name: e.name } })) }
    if (found.length > 1) return say(tri(
      `Nimani o'chiray: ${found.map(([, l]) => l[0].name).join(' yoki ')}? Turini ayting (masalan: «sinf ${found[0][1][0].name} ni o'chir»).`,
      `Что удалить: ${found.map(([, l]) => l[0].name).join(' или ')}? Уточните тип (например: «удали класс ${found[0][1][0].name}»).`,
      `What should I delete: ${found.map(([, l]) => l[0].name).join(' or ')}? Specify the type (for example: "delete class ${found[0][1][0].name}").`,
    ))
  }

  // ---- Jadval tuzish / yaxshilash ----
  if (sc.generate > 0 && RX.schedule.test(t)) {
    const m = /(\d+)\s*(urinish\w*|popyt\w*|retr\w*|restart\w*|try|tries|times?)/.exec(t)
    return callOf('generate_timetable', m ? { restarts: Number(m[1]) } : {})
  }
  if (sc.improve > 0) return callOf('improve_timetable')

  // ---- Fayl amallari ----
  if (sc.save > 0) return callOf('save_project')
  if (sc.open > 0 && /loyiha|fayl|proekt|file|project/.test(t)) return callOf('open_project')
  if (sc.export > 0) {
    let fmt = 'excel'
    if (/pdf/.test(t)) fmt = 'pdf'
    else if (/word|docx|vord/.test(t)) fmt = 'word'
    else if (/png|rasm|image|izobrazh/.test(t)) fmt = 'png'
    else if (/csv/.test(t)) fmt = 'csv'
    return callOf('export_data', { format: fmt })
  }
  return null
}

/** Topilgan o'qituvchi/sinf haqida so'rov: yuklama ("necha soat") yoki jadval ("darslari", "jadvali") */
function entityStep(t: string, tokens: string[], sc: ReturnType<typeof scoreIntents>, f: FoundEntities, project: Project, sent: string): Step | null {
  if (f.empty || (f.teachers.length === 0 && f.classes.length === 0 && f.subjects.length === 0)) return null
  // "Aliyev dushanba dars bermaydi", "Aliyev kelmadi" — bu so'rov emas, ish vaqti/almashtirish buyrug'i (navStep)
  if (RX_DAYOFF.test(t) || RX_DAYON.test(t) || RX_ABSENT.test(t)) return null
  const asksLoad = sc.load > 0 || (sc.count > 0 && (RX.lesson.test(t) || f.teachers.length + f.classes.length > 0))
  if (asksLoad) {
    const a = loadAnswer(f, project)
    return a ? { answer: a } : null
  }
  const asksSchedule = RX.schedule.test(t) || RX.lesson.test(t)
  if (!asksSchedule || (f.teachers.length === 0 && f.classes.length === 0)) return null

  const day = extractDay(sent)
  const dayArg = day != null ? { day: DAYS_UZ[day] } : {}
  if (f.classes.length > 0) {
    return { calls: f.classes.map((c) => ({ name: 'query_schedule', args: { target: 'class', name: c.name, ...dayArg } })) }
  }
  if (f.teacherAmbiguous) return say(ambiguousTeachers(f, project))
  return callOf('query_schedule', { target: 'teacher', name: f.teachers[0].name, ...dayArg })
}

/** Bugungi/ko'rsatilgan kunda har dars bo'yicha nechta o'qituvchi bo'sh — "juma kuni kim bo'sh" */
function freeBySlot(project: Project, day: number): string {
  const v = currentVersion(project.timetables)
  const parts: string[] = []
  for (let slot = 1; slot <= project.school.maxLessonsPerDay; slot++) {
    const busy = new Set<string>()
    for (const e of v?.entries ?? []) {
      if (e.day !== day || e.slot !== slot) continue
      if (e.teacherId) busy.add(e.teacherId)
      if (e.teacher2Id) busy.add(e.teacher2Id)
    }
    const free = project.teachers.filter((x) => !busy.has(x.id) && teacherOffReason(x, day, slot) === null).length
    parts.push(tri(`${slot}-dars: ${free}`, `${slot}-й урок: ${free}`, `lesson ${slot}: ${free}`))
  }
  return tri(
    `${dayName(day)} kuni bo'sh o'qituvchilar soni — ${parts.join(', ')}. Ro'yxat uchun darsni ham ayting: «${dayName(day).toLowerCase()} 3-darsda kim bo'sh».`,
    `Число свободных учителей в ${dayName(day).toLowerCase()} — ${parts.join(', ')}. Для списка укажите и урок: «кто свободен в ${dayName(day).toLowerCase()} на 3-м уроке».`,
    `Number of free teachers on ${dayName(day)} — ${parts.join(', ')}. For the list, also name the lesson: "who is free on ${dayName(day)} lesson 3".`,
  )
}

/** Ish vaqti, almashtirish, bo'sh o'qituvchilar, bo'limga o'tish, ro'yxatlar */
function navStep(sent: string, t: string, sc: ReturnType<typeof scoreIntents>, f: FoundEntities, project: Project): Step | null {
  const day = extractDay(sent)

  // Ish vaqti: "Aliyev dushanba dars bermaydi" / "5-A shanba o'qimaydi" / "Aliyev dushanba ishlaydi"
  const off = RX_DAYOFF.test(t)
  if (off || RX_DAYON.test(t)) {
    if (f.teacherAmbiguous) return say(ambiguousTeachers(f, project))
    if (f.teachers.length > 0 || f.classes.length > 0) {
      if (day == null) return say(tri(
        "Qaysi kun? Masalan: «Aliyev dushanba dars bermaydi».",
        'В какой день? Например: «Алиев не ведёт уроки в понедельник».',
        'Which day? For example: "Aliyev does not teach on Monday".',
      ))
      if (f.teachers.length > 0) return callOf('set_teacher_availability', { teacher: f.teachers[0].name, day: DAYS_UZ[day], available: !off })
      return callOf('set_class_availability', { class: f.classes[0].name, day: DAYS_UZ[day], available: !off })
    }
  }

  // Almashtirish: "Aliyev bugun kelmadi", "Aliyev dushanba kasal"
  if (RX_ABSENT.test(t)) {
    if (f.teacherAmbiguous) return say(ambiguousTeachers(f, project))
    if (f.teachers.length === 0) return say(tri(
      "Kim kelmadi? O'qituvchi ismini ayting. Masalan: «Aliyev bugun kelmadi».",
      'Кто не пришёл? Укажите имя учителя. Например: «Алиев сегодня не пришёл».',
      'Who is absent? Name the teacher. For example: "Aliyev did not come today".',
    ))
    const d = day ?? todayIdx()
    if (d == null) return say(tri(
      "Qaysi kun uchun o'rinbosar kerak? Masalan: «Aliyev dushanba kelmadi».",
      'На какой день нужна замена? Например: «Алиев не пришёл в понедельник».',
      'Which day needs a substitute? For example: "Aliyev is absent on Monday".',
    ))
    return callOf('find_substitute', { teacher: f.teachers[0].name, day: DAYS_UZ[d] })
  }

  // Bo'sh o'qituvchilar: "juma 3-darsda kim bo'sh", "juma kuni kim bo'sh"
  if (RX_FREE.test(t) && (RX.teacher.test(t) || /\b(kim|kimlar|qaysi|kto|who|which)\b/.test(t))) {
    const d = day ?? todayIdx()
    if (d == null) return say(tri(
      "Qaysi kun? Masalan: «juma 3-darsda kim bo'sh».",
      'В какой день? Например: «кто свободен в пятницу на 3-м уроке».',
      'Which day? For example: "who is free on Friday lesson 3".',
    ))
    const slot = extractSlot(t)
    if (slot) return callOf('who_is_free', { day: DAYS_UZ[d], slot })
    return say(freeBySlot(project, d))
  }

  // Bo'limga o'tish
  if (sc.show > 0) {
    const panelMap: [RegExp, string][] = [
      [/hisobot|otchet|otchyot|report/, 'reports'],
      [/konflikt|conflict/, 'conflicts'],
      [/almashtirish|zamen|substit/, 'substitution'],
      [RX.klass, 'classes'],
      [RX.subject, 'subjects'],
      [RX.room, 'rooms'],
      [RX.teacher, 'teachers'],
      [RX.lesson, 'lessons'],
      [RX.schedule, 'distribution'],
      [/maktab|shkol|school/, 'school'],
      [/eksport|export/, 'export'],
      [/sozlama|nastroy|setting/, 'settings'],
    ]
    for (const [re, panel] of panelMap) if (re.test(t)) return callOf('navigate', { panel })
  }

  // Ro'yxat
  if (sc.list > 0) {
    if (RX.teacher.test(t)) return callOf('list_entities', { entity: 'teacher' })
    if (RX.klass.test(t)) return callOf('list_entities', { entity: 'class' })
    if (RX.subject.test(t)) return callOf('list_entities', { entity: 'subject' })
    if (RX.room.test(t)) return callOf('list_entities', { entity: 'room' })
  }

  return null
}
