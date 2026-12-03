// ============================================================
// AI yordamchi — TOOL REGISTRY
// Bu dasturdagi HAR QANDAY ishni bajara oladigan "asboblar" to'plami.
// Ham offline parser, ham LLM (Claude) shu bitta registrdan foydalanadi.
// Har tool: nomi, tavsifi, parametrlari (LLM JSON-schema uchun) va run().
// ============================================================
import type {
  Project, SchoolClass, Subject, Room, Teacher, Lesson, TimetableVersion, Shift,
} from '@/types'
import type { GenerateOptions } from '@/engine/generate'
import { newClass, newSubject, newRoom, newTeacher, newLesson } from '@/data/factories'
import { buildDemoProject } from '@/data/seed'
import { classLoad, teacherLoad, subjectLoad, countHardViolations } from '@/features/_shared/compute'
import { DAYS_UZ } from '@/constants'
import { currentVersion } from '@/features/_shared/versions'
import { teacherOffReason } from '@/engine/teacherDays'
import { confirmAsync } from '@/store/confirm'
import { tri, dayName } from '@/i18n'
import { normalize } from './offlineNLU'

// --------- Tiplar ---------

export type ParamType = 'string' | 'number' | 'boolean' | 'string[]'

export interface ToolParam {
  name: string
  type: ParamType
  description: string
  required?: boolean
  enum?: string[]
}

export interface ToolResult {
  ok: boolean
  message: string
  /** Bajarilgandan keyin o'tiladigan panel (ixtiyoriy) */
  navigate?: string
}

/** Tool bajarilganda beriladigan kontekst — barcha imkoniyatlar shu yerda */
export interface ToolContext {
  getProject: () => Project
  // Store mutatsiyalari
  addTeacher: (t: Teacher) => void
  updateTeacher: (id: string, patch: Partial<Teacher>) => void
  removeTeacher: (id: string) => void
  addClass: (c: SchoolClass) => void
  updateClass: (id: string, patch: Partial<SchoolClass>) => void
  removeClass: (id: string) => void
  addSubject: (s: Subject) => void
  updateSubject: (id: string, patch: Partial<Subject>) => void
  removeSubject: (id: string) => void
  addRoom: (r: Room) => void
  updateRoom: (id: string, patch: Partial<Room>) => void
  removeRoom: (id: string) => void
  addLesson: (l: Lesson) => void
  updateLesson: (id: string, patch: Partial<Lesson>) => void
  removeLesson: (id: string) => void
  addMany: (entity: 'classes' | 'subjects' | 'rooms' | 'teachers' | 'lessons', items: { id: string }[]) => void
  updateSchool: (patch: Partial<Project['school']>) => void
  setProject: (p: Project) => void
  newProject: () => void
  markSaved: () => void
  addTimetable: (v: TimetableVersion) => void
  addGeneratedTimetable: (v: TimetableVersion) => void
  updateTimetable: (id: string, patch: Partial<TimetableVersion>) => void
  removeTimetable: (id: string) => void
  // UI
  setActivePanel: (id: string) => void
  setTheme: (t: string) => void
  getTheme: () => string
  setLang: (l: 'uz' | 'ru' | 'en') => void
  back: () => void
  // Jadval generatsiyasi (async — AIAssistantPage ulaydi)
  generate: (opts: GenerateOptions, onProgress?: (p: number, m: string) => void) => Promise<TimetableVersion>
  improve: (onProgress?: (p: number, m: string) => void) => Promise<TimetableVersion>
  // IO
  saveProject: () => void | Promise<void>
  openProject: () => Promise<Project | null>
  exportData: (format: 'excel' | 'pdf' | 'word' | 'png' | 'csv') => Promise<string>
  backup: () => Promise<void>
  toast: { success: (m: string) => void; error: (m: string) => void; info: (m: string) => void }
}

export interface ToolDef {
  name: string
  description: string
  params: ToolParam[]
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult> | ToolResult
}

// --------- Yordamchilar ---------

const s = (v: unknown): string => (v == null ? '' : String(v)).trim()
const n = (v: unknown): number | undefined => {
  if (v == null || v === '') return undefined
  const x = Number(v)
  return Number.isFinite(x) ? x : undefined
}
const titleCase = (x: string) => x.split(' ').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : '')).join(' ').trim()

/** Fuzzy entity qidirish nom/qisqa bo'yicha */
function findEntity<T extends { id: string; fullName?: string; name?: string; short?: string }>(
  list: T[], query: string,
): T | null {
  const q = query.toLowerCase().trim()
  if (!q) return null
  const nameOf = (x: T) => (x.fullName ?? x.name ?? '').toLowerCase()
  const shortOf = (x: T) => (x.short ?? '').toLowerCase()
  return (
    list.find((x) => nameOf(x) === q || shortOf(x) === q) ||
    list.find((x) => nameOf(x).startsWith(q) || shortOf(x).startsWith(q)) ||
    list.find((x) => nameOf(x).includes(q) || shortOf(x).includes(q)) ||
    foldedFind(list, query, nameOf, shortOf)
  )
}

/** "Yoldoshev" ↔ "Yo'ldoshev", "5a" / "5 A" / "5-А" ↔ "5-A": apostrof, defis, bo'shliq va kirill/lotin farqisiz solishtirish */
function foldedFind<T>(list: T[], query: string, nameOf: (x: T) => string, shortOf: (x: T) => string): T | null {
  const fold = (x: string) => normalize(x).replace(/[^a-z0-9]/g, '')
  const fq = fold(query)
  if (!fq) return null
  return (
    list.find((x) => fold(nameOf(x)) === fq || fold(shortOf(x)) === fq) ||
    list.find((x) => fold(nameOf(x)).startsWith(fq) || fold(shortOf(x)).startsWith(fq)) ||
    (fq.length >= 3 ? list.find((x) => fold(nameOf(x)).includes(fq)) : undefined) ||
    null
  )
}

type AnyEntity = 'teacher' | 'class' | 'subject' | 'room' | 'lesson'
function listForEntity(p: Project, e: AnyEntity) {
  return e === 'teacher' ? p.teachers : e === 'class' ? p.classes : e === 'subject' ? p.subjects : e === 'room' ? p.rooms : p.lessons
}
function entityUz(e: AnyEntity, plural = false): string {
  const m: Record<AnyEntity, [string, string]> = {
    teacher: [tri("o'qituvchi", 'учитель', 'teacher'), tri("o'qituvchilar", 'учителя', 'teachers')],
    class: [tri('sinf', 'класс', 'class'), tri('sinflar', 'классы', 'classes')],
    subject: [tri('fan', 'предмет', 'subject'), tri('fanlar', 'предметы', 'subjects')],
    room: [tri('xona', 'кабинет', 'room'), tri('xonalar', 'кабинеты', 'rooms')],
    lesson: [tri('dars', 'урок', 'lesson'), tri('darslar', 'уроки', 'lessons')],
  }
  return plural ? m[e][1] : m[e][0]
}
function panelForEntity(e: AnyEntity): string {
  return { teacher: 'teachers', class: 'classes', subject: 'subjects', room: 'rooms', lesson: 'lessons' }[e]
}

/** Kun nomini 0..5 indeksga aylantirish (dushanba=0). RU/EN ham. */
function parseDay(x: string): number | null {
  const t = x.toLowerCase().trim()
  const maps: [RegExp, number][] = [
    [/^(du|dush|понед|ponedel|mon)/, 0], [/^(se|sesh|втор|vtorn|tue)/, 1], [/^(ch|chor|сред|sred|wed)/, 2],
    [/^(pa|paysh|четв|chetv|thu)/, 3], [/^(ju|jum|пятн|pyatn|fri)/, 4], [/^(sh|shan|суб|subbot|sat)/, 5],
  ]
  for (const [re, i] of maps) if (re.test(t)) return i
  const num = Number(t)
  if (Number.isFinite(num) && num >= 1 && num <= 6) return num - 1
  return null
}

/** Jadvaldan sinf/o'qituvchi uchun yozuvlarni olish */
function entriesFor(v: { entries: { classId: string; teacherId: string; day: number; slot: number; lessonId: string }[] }, key: 'classId' | 'teacherId', id: string) {
  return v.entries.filter((e) => e[key] === id).sort((a, b) => a.day - b.day || a.slot - b.slot)
}

// --------- TOOL REGISTRY ---------

export const TOOLS: ToolDef[] = [
  // ============ YARATISH ============
  {
    name: 'add_teacher',
    description: "Yangi o'qituvchi qo'shadi. Ismi, o'qitadigan fanlari, haftalik norma, kunlik sig'im va metodik kunini belgilash mumkin.",
    params: [
      { name: 'name', type: 'string', description: "O'qituvchining to'liq ismi (F.I.Sh.)", required: true },
      { name: 'subjects', type: 'string[]', description: "O'qitadigan fan nomlari ro'yxati (ixtiyoriy)" },
      { name: 'weeklyMax', type: 'number', description: 'Haftalik maksimal soat (ixtiyoriy, standart 24)' },
      { name: 'dailyCapacity', type: 'number', description: "Kunlik maksimal dars soni (ixtiyoriy, standart 6)" },
      { name: 'methodicalDays', type: 'string[]', description: "Metodik kun nomlari: Dushanba..Shanba (ixtiyoriy, bir yoki bir nechta)" },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const name = titleCase(s(a.name))
      if (!name) return { ok: false, message: tri("O'qituvchi ismini ayting.", 'Укажите имя учителя.', "Please provide the teacher's name.") }
      const t = newTeacher(p.school, name)
      const wk = n(a.weeklyMax); if (wk != null) t.weeklyMax = wk
      const dc = n(a.dailyCapacity); if (dc != null) t.dailyCapacity = dc
      const subs = Array.isArray(a.subjects) ? a.subjects.map(s) : []
      if (subs.length) {
        t.subjectIds = subs.map((sn) => findEntity(p.subjects, sn)?.id).filter(Boolean) as string[]
      }
      const mdList = Array.isArray(a.methodicalDays) ? a.methodicalDays.map(s) : a.methodicalDays ? [s(a.methodicalDays)] : []
      if (mdList.length) {
        const days: number[] = []
        for (const md of mdList) {
          const idx = DAYS_UZ.findIndex((d) => d.toLowerCase().startsWith(md.toLowerCase().slice(0, 3)))
          if (idx >= 0 && !days.includes(idx)) days.push(idx)
        }
        t.methodicalDays = days.sort((a, b) => a - b)
      }
      ctx.addTeacher(t)
      return { ok: true, message: tri(`✓ "${name}" o'qituvchi qo'shildi.`, `✓ Учитель "${name}" добавлен.`, `✓ Teacher "${name}" added.`), navigate: 'teachers' }
    },
  },
  {
    name: 'add_class',
    description: "Yangi sinf qo'shadi. Nomi, navbati, binosi va sinf rahbarini belgilash mumkin.",
    params: [
      { name: 'name', type: 'string', description: 'Sinf nomi, masalan "5-A"', required: true },
      { name: 'shift', type: 'number', description: 'Navbat raqami (1, 2, 3...) — ixtiyoriy' },
      { name: 'building', type: 'string', description: 'Bino nomi (ixtiyoriy)' },
      { name: 'classTeacher', type: 'string', description: "Sinf rahbari o'qituvchi ismi (ixtiyoriy)" },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const name = s(a.name)
      if (!name) return { ok: false, message: tri('Sinf nomini ayting.', 'Укажите название класса.', 'Please provide the class name.') }
      const c = newClass(p.school, name)
      c.short = name
      const sh = n(a.shift); if (sh && sh >= 1) c.shiftIndex = sh
      const b = s(a.building); if (b) c.building = b
      const ct = s(a.classTeacher)
      if (ct) { const t = findEntity(p.teachers, ct); if (t) c.classTeacherId = t.id }
      ctx.addClass(c)
      return { ok: true, message: tri(`✓ "${name}" sinfi qo'shildi.`, `✓ Класс "${name}" добавлен.`, `✓ Class "${name}" added.`), navigate: 'classes' }
    },
  },
  {
    name: 'add_subject',
    description: "Yangi fan qo'shadi.",
    params: [{ name: 'name', type: 'string', description: 'Fan nomi, masalan "Matematika"', required: true }],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const name = titleCase(s(a.name))
      if (!name) return { ok: false, message: tri('Fan nomini ayting.', 'Укажите название предмета.', 'Please provide the subject name.') }
      ctx.addSubject(newSubject(p.school, name, p.subjects.length))
      return { ok: true, message: tri(`✓ "${name}" fani qo'shildi.`, `✓ Предмет "${name}" добавлен.`, `✓ Subject "${name}" added.`), navigate: 'subjects' }
    },
  },
  {
    name: 'add_room',
    description: "Yangi xona (kabinet) qo'shadi. Sig'imi va turini belgilash mumkin.",
    params: [
      { name: 'name', type: 'string', description: 'Xona nomi/raqami, masalan "101"', required: true },
      { name: 'capacity', type: 'number', description: "Sig'imi (o'quvchilar soni) — ixtiyoriy" },
      { name: 'type', type: 'string', description: 'Xona turi, masalan "Fizika laboratoriyasi" — ixtiyoriy' },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const name = s(a.name)
      if (!name) return { ok: false, message: tri('Xona nomini ayting.', 'Укажите название кабинета.', 'Please provide the room name.') }
      const r = newRoom(p.school, name)
      const cap = n(a.capacity); if (cap != null) r.capacity = cap
      const ty = s(a.type); if (ty) r.type = ty
      ctx.addRoom(r)
      return { ok: true, message: tri(`✓ "${name}" xonasi qo'shildi.`, `✓ Кабинет "${name}" добавлен.`, `✓ Room "${name}" added.`), navigate: 'rooms' }
    },
  },
  {
    name: 'add_lesson',
    description: "Yangi dars qo'shadi: fan + sinf(lar) + o'qituvchi + haftalik soat. Bu o'quv rejaning asosiy bandi.",
    params: [
      { name: 'subject', type: 'string', description: 'Fan nomi', required: true },
      { name: 'classes', type: 'string[]', description: 'Sinf nomlari (bitta yoki bir nechta — birlashgan dars)', required: true },
      { name: 'teacher', type: 'string', description: "O'qituvchi ismi", required: true },
      { name: 'hours', type: 'number', description: 'Haftalik soat', required: true },
      { name: 'consecutive', type: 'boolean', description: 'Juft (ketma-ket) dars bo\'lsinmi — ixtiyoriy' },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const subj = findEntity(p.subjects, s(a.subject))
      if (!subj) return { ok: false, message: tri(`"${s(a.subject)}" fani topilmadi. Avval fanni qo'shing.`, `Предмет "${s(a.subject)}" не найден. Сначала добавьте предмет.`, `Subject "${s(a.subject)}" not found. Add the subject first.`) }
      const teacher = findEntity(p.teachers, s(a.teacher))
      if (!teacher) return { ok: false, message: tri(`"${s(a.teacher)}" o'qituvchi topilmadi.`, `Учитель "${s(a.teacher)}" не найден.`, `Teacher "${s(a.teacher)}" not found.`) }
      const clsNames = Array.isArray(a.classes) ? a.classes.map(s) : [s(a.classes)]
      const clsIds: string[] = []
      for (const cn of clsNames) {
        const c = findEntity(p.classes, cn)
        if (!c) return { ok: false, message: tri(`"${cn}" sinfi topilmadi.`, `Класс "${cn}" не найден.`, `Class "${cn}" not found.`) }
        clsIds.push(c.id)
      }
      const hours = n(a.hours) ?? 1
      const l = newLesson(p.school)
      l.subjectId = subj.id
      l.classIds = clsIds
      l.teacher1Id = teacher.id
      l.hoursPerWeek = hours
      l.consecutive = a.consecutive === true
      ctx.addLesson(l)
      const clsLabel = clsNames.join(', ')
      return { ok: true, message: tri(`✓ Dars qo'shildi: ${subj.name} — ${clsLabel} — ${teacher.short} (${hours} soat).`, `✓ Урок добавлен: ${subj.name} — ${clsLabel} — ${teacher.short} (${hours} ч).`, `✓ Lesson added: ${subj.name} — ${clsLabel} — ${teacher.short} (${hours} h).`), navigate: 'lessons' }
    },
  },
  {
    name: 'bulk_add_classes',
    description: 'Ko\'p sinfni bir vaqtda yaratadi, masalan 1-sinfdan 11-sinfgacha A va B harflar bilan.',
    params: [
      { name: 'fromGrade', type: 'number', description: 'Boshlang\'ich sinf raqami, masalan 1', required: true },
      { name: 'toGrade', type: 'number', description: 'Oxirgi sinf raqami, masalan 11', required: true },
      { name: 'letters', type: 'string[]', description: 'Harflar ro\'yxati, masalan ["A","B"]', required: true },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const from = n(a.fromGrade) ?? 1
      const to = n(a.toGrade) ?? from
      const letters = (Array.isArray(a.letters) ? a.letters.map(s) : [s(a.letters)]).filter(Boolean)
      if (letters.length === 0) return { ok: false, message: tri('Harflarni ayting, masalan A, B.', 'Укажите буквы, например A, B.', 'Please provide the letters, e.g. A, B.') }
      if (to < from || to - from > 15) return { ok: false, message: tri("Sinf oralig'i noto'g'ri.", 'Неверный диапазон классов.', 'Invalid grade range.') }
      const created: SchoolClass[] = []
      for (let g = from; g <= to; g++) {
        for (const L of letters) {
          const name = `${g}-${L.toUpperCase()}`
          const c = newClass(p.school, name)
          c.short = name
          created.push(c)
        }
      }
      ctx.addMany('classes', created)
      return { ok: true, message: tri(`✓ ${created.length} ta sinf yaratildi (${from}-${to}, ${letters.join('/')}).`, `✓ Создано классов: ${created.length} (${from}-${to}, ${letters.join('/')}).`, `✓ ${created.length} classes created (${from}-${to}, ${letters.join('/')}).`), navigate: 'classes' }
    },
  },

  {
    name: 'bulk_add_classes_simple',
    description: "N ta oddiy sinf qo'shish — 1-A, 2-A, 3-A, ... (fuqalarsiz).",
    params: [{ name: 'count', type: 'number', description: 'Nechta sinf', required: true }],
    run: (a, ctx) => {
      const count = Math.max(1, Math.min(100, n(a.count) ?? 11))
      const p = ctx.getProject()
      const existing = new Set(p.classes.map((c) => c.name))
      const created: SchoolClass[] = []
      // 1-A, 2-A, ..., 11-A, 1-B, 2-B, ...
      const letters = ['A', 'B', 'V', 'G', 'D', 'E']
      let placed = 0
      for (const L of letters) {
        for (let g = 1; g <= 11 && placed < count; g++) {
          const name = `${g}-${L}`
          if (existing.has(name)) continue
          const c = newClass(p.school, name)
          c.short = name
          created.push(c)
          existing.add(name)
          placed++
        }
        if (placed >= count) break
      }
      ctx.addMany('classes', created)
      return { ok: true, message: tri(`✓ ${created.length} ta sinf qo'shildi.`, `✓ Добавлено классов: ${created.length}.`, `✓ ${created.length} classes added.`), navigate: 'classes' }
    },
  },

  {
    name: 'bulk_add_subjects',
    description: "N ta fan qo'shish — standart maktab dasturidan: Matematika, Ona tili, O'qish, Rus tili, Ingliz tili, Fizika, Kimyo, Biologiya, Geografiya, Tarix, Adabiyot, Jismoniy tarbiya, Informatika, Musiqa, Tasviriy san'at, Texnologiya, Tarbiyaviy soat...",
    params: [{ name: 'count', type: 'number', description: 'Nechta fan (standart 17)', required: true }],
    run: (a, ctx) => {
      const count = Math.max(1, Math.min(50, n(a.count) ?? 17))
      const DEFAULT_SUBJECTS: { name: string; short: string }[] = [
        { name: 'Matematika', short: 'Mate' },
        { name: 'Ona tili', short: 'Ona' },
        { name: "O'qish", short: "O'qi" },
        { name: 'Rus tili', short: 'Rus' },
        { name: 'Ingliz tili', short: 'Ingl' },
        { name: 'Fizika', short: 'Fiz' },
        { name: 'Kimyo', short: 'Kim' },
        { name: 'Biologiya', short: 'Biol' },
        { name: 'Geografiya', short: 'Geo' },
        { name: 'Tarix', short: 'Tar' },
        { name: 'Adabiyot', short: 'Adab' },
        { name: 'Jismoniy tarbiya', short: 'Jism' },
        { name: 'Informatika', short: 'Inf' },
        { name: 'Musiqa', short: 'Musi' },
        { name: "Tasviriy san'at", short: 'Tasv' },
        { name: 'Texnologiya', short: 'Texn' },
        { name: 'Tarbiyaviy soat', short: 'Tarb' },
        { name: 'Astronomiya', short: 'Astr' },
        { name: 'Iqtisod', short: 'Iqt' },
        { name: 'Huquq', short: 'Huq' },
        { name: 'Milliy g\'oya', short: 'Mill' },
        { name: 'Chaqiriqqa tayyorgarlik', short: 'Chaq' },
      ]
      const p = ctx.getProject()
      const existing = new Set(p.subjects.map((s) => s.name.toLowerCase()))
      const created: Subject[] = []
      let i = 0
      for (const sd of DEFAULT_SUBJECTS) {
        if (created.length >= count) break
        if (existing.has(sd.name.toLowerCase())) continue
        const sub = newSubject(p.school, sd.name, p.subjects.length + created.length)
        sub.short = sd.short
        created.push(sub)
        i++
      }
      ctx.addMany('subjects', created)
      return { ok: true, message: tri(`✓ ${created.length} ta fan qo'shildi.`, `✓ Добавлено предметов: ${created.length}.`, `✓ ${created.length} subjects added.`), navigate: 'subjects' }
    },
  },

  {
    name: 'bulk_add_teachers',
    description: "N ta o'qituvchi qo'shish — ism/familiyalar avtomatik generatsiya qilinadi.",
    params: [{ name: 'count', type: 'number', description: 'Nechta o\'qituvchi (standart 30)', required: true }],
    run: (a, ctx) => {
      const count = Math.max(1, Math.min(200, n(a.count) ?? 30))
      const SURNAMES = ['Aliyev', 'Soliyev', 'Qodirov', 'Yoqubov', 'Yusupov', 'Rahimov', 'Toshev', 'Karimov', 'Ismoilov', 'Nazarov', 'Mirzayev', 'Olimov', 'Jo\'rayev', 'Abdullayev', 'Hamidov', 'Eshonqulov', 'Boboqulov', 'Rustamov', 'Ergashev', 'Umarov', 'G\'ulomov', 'Normatov', 'Komilov', 'Vohidov', 'Qosimov', 'Sulaymonov', 'Xo\'jayev', 'Nurmatov', 'Saidov', 'Mahmudov']
      const FEMALE_SURNAMES = SURNAMES.map((s) => s + 'a')
      const FIRST_INITIALS = ['V', 'A', 'D', 'B', 'M', 'K', 'J', 'S', 'R', 'G', 'N', 'U', 'T', 'E', 'I', 'F']
      const p = ctx.getProject()
      const existingNames = new Set(p.teachers.map((t) => t.fullName.toLowerCase()))
      const created: Teacher[] = []
      let attempts = 0
      while (created.length < count && attempts < count * 10) {
        attempts++
        const isFemale = created.length % 3 === 0  // ~1/3 ayol o'qituvchilar
        const sur = isFemale
          ? FEMALE_SURNAMES[Math.floor(Math.random() * FEMALE_SURNAMES.length)]
          : SURNAMES[Math.floor(Math.random() * SURNAMES.length)]
        const init1 = FIRST_INITIALS[Math.floor(Math.random() * FIRST_INITIALS.length)]
        const init2 = FIRST_INITIALS[Math.floor(Math.random() * FIRST_INITIALS.length)]
        const fullName = `${sur} ${init1}.${init2}.`
        if (existingNames.has(fullName.toLowerCase())) continue
        existingNames.add(fullName.toLowerCase())
        const t = newTeacher(p.school, fullName)
        t.short = `${sur.slice(0, 6)} ${init1}.`
        created.push(t)
      }
      ctx.addMany('teachers', created)
      return { ok: true, message: tri(`✓ ${created.length} ta o'qituvchi qo'shildi.`, `✓ Добавлено учителей: ${created.length}.`, `✓ ${created.length} teachers added.`), navigate: 'teachers' }
    },
  },

  {
    name: 'bulk_add_rooms',
    description: "N ta xona qo'shish — raqamlar bilan (101, 102, ..., 201, 202, ...).",
    params: [
      { name: 'count', type: 'number', description: 'Nechta xona (standart 30)', required: true },
      { name: 'startFloor', type: 'number', description: 'Boshlang\'ich qavat (standart 1)' },
    ],
    run: (a, ctx) => {
      const count = Math.max(1, Math.min(200, n(a.count) ?? 30))
      const startFloor = Math.max(1, n(a.startFloor) ?? 1)
      const p = ctx.getProject()
      const existing = new Set(p.rooms.map((r) => r.name))
      const created: Room[] = []
      let floor = startFloor
      let room = 1
      while (created.length < count) {
        const name = `${floor}${String(room).padStart(2, '0')}`
        if (!existing.has(name)) {
          const r = newRoom(p.school, name)
          r.short = name
          r.capacity = 30
          created.push(r)
          existing.add(name)
        }
        room++
        if (room > 20) {
          floor++
          room = 1
          if (floor > 10) break
        }
      }
      ctx.addMany('rooms', created)
      return { ok: true, message: tri(`✓ ${created.length} ta xona qo'shildi.`, `✓ Добавлено кабинетов: ${created.length}.`, `✓ ${created.length} rooms added.`), navigate: 'rooms' }
    },
  },

  // ============ TAHRIRLASH ============
  {
    name: 'update_teacher',
    description: "O'qituvchi ma'lumotlarini o'zgartiradi: haftalik norma, kunlik sig'im, metodik kunlar.",
    params: [
      { name: 'name', type: 'string', description: "O'qituvchi ismi", required: true },
      { name: 'weeklyMax', type: 'number', description: 'Yangi haftalik maksimal soat (ixtiyoriy)' },
      { name: 'dailyCapacity', type: 'number', description: 'Yangi kunlik sig\'im (ixtiyoriy)' },
      { name: 'methodicalDays', type: 'string[]', description: 'Metodik kun nomlari yoki "yo\'q" (ixtiyoriy)' },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const t = findEntity(p.teachers, s(a.name))
      if (!t) return { ok: false, message: tri(`"${s(a.name)}" o'qituvchi topilmadi.`, `Учитель "${s(a.name)}" не найден.`, `Teacher "${s(a.name)}" not found.`) }
      const patch: Partial<Teacher> = {}
      const wk = n(a.weeklyMax); if (wk != null) patch.weeklyMax = wk
      const dc = n(a.dailyCapacity); if (dc != null) patch.dailyCapacity = dc
      const mdInput = Array.isArray(a.methodicalDays) ? a.methodicalDays.map(s) : a.methodicalDays ? [s(a.methodicalDays)] : []
      if (mdInput.length) {
        if (mdInput.some((m) => /yo'q|yoq|нет|none/i.test(m))) {
          patch.methodicalDays = []
        } else {
          const days: number[] = []
          for (const md of mdInput) {
            const idx = DAYS_UZ.findIndex((d) => d.toLowerCase().startsWith(md.toLowerCase().slice(0, 3)))
            if (idx >= 0 && !days.includes(idx)) days.push(idx)
          }
          patch.methodicalDays = days.sort((a, b) => a - b)
        }
      }
      if (Object.keys(patch).length === 0) return { ok: false, message: tri('Nimani o\'zgartirishni aniq ayting (norma, sig\'im, metodik kunlar).', 'Уточните, что изменить (норма, вместимость, методические дни).', 'Please specify what to change (weekly limit, daily capacity, methodical days).') }
      ctx.updateTeacher(t.id, patch)
      return { ok: true, message: tri(`✓ ${t.short} ma'lumotlari yangilandi.`, `✓ Данные ${t.short} обновлены.`, `✓ ${t.short} details updated.`), navigate: 'teachers' }
    },
  },
  {
    name: 'update_class',
    description: 'Sinf ma\'lumotlarini o\'zgartiradi: navbat, bino, sinf rahbari.',
    params: [
      { name: 'name', type: 'string', description: 'Sinf nomi', required: true },
      { name: 'shift', type: 'number', description: 'Yangi navbat raqami (ixtiyoriy)' },
      { name: 'building', type: 'string', description: 'Yangi bino (ixtiyoriy)' },
      { name: 'classTeacher', type: 'string', description: 'Sinf rahbari ismi (ixtiyoriy)' },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const c = findEntity(p.classes, s(a.name))
      if (!c) return { ok: false, message: tri(`"${s(a.name)}" sinfi topilmadi.`, `Класс "${s(a.name)}" не найден.`, `Class "${s(a.name)}" not found.`) }
      const patch: Partial<SchoolClass> = {}
      const sh = n(a.shift); if (sh && sh >= 1) patch.shiftIndex = sh
      const b = s(a.building); if (b) patch.building = b
      const ct = s(a.classTeacher)
      if (ct) { const t = findEntity(p.teachers, ct); if (t) patch.classTeacherId = t.id }
      if (Object.keys(patch).length === 0) return { ok: false, message: tri('Nimani o\'zgartirishni ayting (navbat, bino, rahbar).', 'Уточните, что изменить (смена, здание, классный руководитель).', 'Please specify what to change (shift, building, class teacher).') }
      ctx.updateClass(c.id, patch)
      return { ok: true, message: tri(`✓ ${c.name} yangilandi.`, `✓ ${c.name} обновлён.`, `✓ ${c.name} updated.`), navigate: 'classes' }
    },
  },
  {
    name: 'rename_entity',
    description: "O'qituvchi, sinf, fan yoki xona nomini o'zgartiradi.",
    params: [
      { name: 'entity', type: 'string', description: 'Tur', required: true, enum: ['teacher', 'class', 'subject', 'room'] },
      { name: 'from', type: 'string', description: 'Joriy nomi', required: true },
      { name: 'to', type: 'string', description: 'Yangi nomi', required: true },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const entity = s(a.entity) as AnyEntity
      const from = s(a.from); const to = s(a.to)
      if (!to) return { ok: false, message: tri('Yangi nomni ayting.', 'Укажите новое название.', 'Please provide the new name.') }
      const list = listForEntity(p, entity) as { id: string; fullName?: string; name?: string }[]
      const found = findEntity(list, from)
      if (!found) return { ok: false, message: tri(`"${from}" ${entityUz(entity)} topilmadi.`, `Не найдено: "${from}" (${entityUz(entity)}).`, `"${from}" (${entityUz(entity)}) not found.`) }
      if (entity === 'teacher') ctx.updateTeacher(found.id, { fullName: titleCase(to) })
      else if (entity === 'class') ctx.updateClass(found.id, { name: to, short: to })
      else if (entity === 'subject') ctx.updateSubject(found.id, { name: titleCase(to) })
      else if (entity === 'room') ctx.updateRoom(found.id, { name: to })
      return { ok: true, message: tri(`✓ Nomi o'zgartirildi: "${to}".`, `✓ Название изменено: "${to}".`, `✓ Renamed to "${to}".`), navigate: panelForEntity(entity) }
    },
  },
  {
    name: 'assign_subject_to_teacher',
    description: "O'qituvchiga fan biriktiradi (o'qituvchi shu fanni o'qitadi).",
    params: [
      { name: 'teacher', type: 'string', description: "O'qituvchi ismi", required: true },
      { name: 'subject', type: 'string', description: 'Fan nomi', required: true },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const t = findEntity(p.teachers, s(a.teacher))
      if (!t) return { ok: false, message: tri(`"${s(a.teacher)}" o'qituvchi topilmadi.`, `Учитель "${s(a.teacher)}" не найден.`, `Teacher "${s(a.teacher)}" not found.`) }
      const subj = findEntity(p.subjects, s(a.subject))
      if (!subj) return { ok: false, message: tri(`"${s(a.subject)}" fani topilmadi.`, `Предмет "${s(a.subject)}" не найден.`, `Subject "${s(a.subject)}" not found.`) }
      if (t.subjectIds.includes(subj.id)) return { ok: true, message: tri(`${t.short} allaqachon ${subj.name} fanini o'qitadi.`, `${t.short} уже преподаёт предмет ${subj.name}.`, `${t.short} already teaches ${subj.name}.`) }
      ctx.updateTeacher(t.id, { subjectIds: [...t.subjectIds, subj.id] })
      return { ok: true, message: tri(`✓ ${t.short}ga "${subj.name}" fani biriktirildi.`, `✓ Учителю ${t.short} назначен предмет "${subj.name}".`, `✓ Subject "${subj.name}" assigned to ${t.short}.`), navigate: 'teachers' }
    },
  },

  // ============ O'CHIRISH ============
  {
    name: 'delete_entity',
    description: "O'qituvchi, sinf, fan, xona yoki darsni o'chiradi.",
    params: [
      { name: 'entity', type: 'string', description: 'Tur', required: true, enum: ['teacher', 'class', 'subject', 'room', 'lesson'] },
      { name: 'name', type: 'string', description: 'O\'chiriladigan element nomi', required: true },
    ],
    run: async (a, ctx) => {
      const p = ctx.getProject()
      const entity = s(a.entity) as AnyEntity
      const list = listForEntity(p, entity) as { id: string; fullName?: string; name?: string }[]
      const found = findEntity(list, s(a.name))
      if (!found) return { ok: false, message: tri(`"${s(a.name)}" nomli ${entityUz(entity)} topilmadi.`, `Не найдено: "${s(a.name)}" (${entityUz(entity)}).`, `"${s(a.name)}" (${entityUz(entity)}) not found.`) }
      const label = found.fullName ?? found.name ?? ''
      // Bu qaytarib bo'lmaydigan amal (bog'langan darslar va jadval yozuvlari ham o'chadi) — doim tasdiq so'raymiz
      const ok = await confirmAsync({
        title: tri(`${label} o'chirilsinmi?`, `Удалить ${label}?`, `Delete ${label}?`),
        message: tri(`"${label}" (${entityUz(entity)}) o'chiriladi. Unga bog'langan darslar va jadval yozuvlari ham olib tashlanadi.`, `"${label}" (${entityUz(entity)}) будет удалён. Связанные уроки и записи расписания также будут удалены.`, `"${label}" (${entityUz(entity)}) will be deleted. Related lessons and timetable entries will also be removed.`),
        confirmText: tri("Ha, o'chir", 'Да, удалить', 'Yes, delete'),
        tone: 'danger',
      })
      if (!ok) return { ok: false, message: tri('Bekor qilindi — hech narsa o‘chirilmadi.', 'Отменено — ничего не удалено.', 'Cancelled — nothing was deleted.') }
      await ctx.backup().catch(() => {})
      if (entity === 'teacher') ctx.removeTeacher(found.id)
      else if (entity === 'class') ctx.removeClass(found.id)
      else if (entity === 'subject') ctx.removeSubject(found.id)
      else if (entity === 'room') ctx.removeRoom(found.id)
      else if (entity === 'lesson') ctx.removeLesson(found.id)
      return { ok: true, message: tri(`✓ "${label}" o'chirildi.`, `✓ "${label}" удалён.`, `✓ "${label}" deleted.`), navigate: panelForEntity(entity) }
    },
  },

  // ============ JADVAL ============
  {
    name: 'generate_timetable',
    description: "Avtomatik dars jadvalini tuzadi. Bu dasturning asosiy vazifasi. Bir necha urinish qilib eng yaxshisini saqlaydi.",
    params: [
      { name: 'restarts', type: 'number', description: 'Urinishlar soni 1-10 (ko\'proq = yaxshiroq, lekin sekinroq). Standart 3.' },
    ],
    run: async (a, ctx) => {
      const p = ctx.getProject()
      if (p.lessons.length === 0) return { ok: false, message: tri('Avval darslarni kiriting — jadval tuzish uchun o\'quv reja kerak.', 'Сначала введите уроки — для составления расписания нужен учебный план.', 'Add lessons first — a curriculum is required to build the timetable.') }
      ctx.setActivePanel('distribution')
      const restarts = Math.min(10, Math.max(1, n(a.restarts) ?? 3))
      const v = await ctx.generate({ seed: Math.floor(Math.random() * 1e9), considerRooms: true, spreadDays: true, minimizeGaps: true, restarts, autoRelax: true })
      ctx.addGeneratedTimetable(v)
      const total = v.stats.placed + v.stats.unplaced
      if (v.stats.unplaced === 0) {
        return { ok: true, message: tri(`✓ Jadval tayyor! Barcha ${v.stats.placed} dars joylashtirildi. Qat'iy to'qnashuv: ${v.stats.hardViolations}, o'qituvchi oynalari: ${v.stats.teacherGaps}.`, `✓ Расписание готово! Все ${v.stats.placed} уроков размещены. Жёстких конфликтов: ${v.stats.hardViolations}, окон у учителей: ${v.stats.teacherGaps}.`, `✓ Timetable ready! All ${v.stats.placed} lessons placed. Hard conflicts: ${v.stats.hardViolations}, teacher gaps: ${v.stats.teacherGaps}.`) }
      }
      // Unplaced > 0 — foydalanuvchiga aqlli tushuntirish va amaliy tavsiya
      const pct = Math.round((v.stats.placed / total) * 100)
      const proj = ctx.getProject()
      const workDays = proj.school.workDays
      const nClasses = proj.classes.length
      const capacity = nClasses * workDays * proj.school.maxLessonsPerDay
      const reasonLines: string[] = []
      // Aniq sabab (qaysi o'qituvchi/dars, necha soat yetishmaydi) — loyiha tekshiruvidan
      const { validateProject } = await import('@/engine/validate')
      const real = validateProject(proj).issues.filter((i) => i.severity !== 'info').slice(0, 4)
      if (real.length > 0) {
        for (const i of real) reasonLines.push(`• ${i.message}${i.hint ? ` → ${i.hint}` : ''}`)
      } else if (total > capacity) {
        reasonLines.push(tri(`• Umumiy soatlar (${total}) sinflarning fizik sig'imidan (${capacity} = ${nClasses} sinf × ${workDays} kun × ${proj.school.maxLessonsPerDay} dars) oshib ketdi.`, `• Общее число часов (${total}) превышает физическую вместимость классов (${capacity} = ${nClasses} классов × ${workDays} дней × ${proj.school.maxLessonsPerDay} уроков).`, `• Total hours (${total}) exceed the physical capacity of classes (${capacity} = ${nClasses} classes × ${workDays} days × ${proj.school.maxLessonsPerDay} lessons).`))
        reasonLines.push(tri(`• Yechim: Maktab → "Kuniga maksimal dars" ni 7-8 ga oshiring, YOKI ish kunlari sonini 6 ga ko'tiring, YOKI darslar sonini kamaytiring.`, `• Решение: Школа → увеличьте "Максимум уроков в день" до 7-8, ИЛИ увеличьте число рабочих дней до 6, ИЛИ уменьшите количество уроков.`, `• Fix: School → raise "Max lessons per day" to 7-8, OR increase work days to 6, OR reduce the number of lessons.`))
      } else {
        reasonLines.push(tri(`• O'qituvchilar yoki xonalar yetarli emas bo'lishi mumkin — Konfliktlar bo'limida tekshiring.`, `• Возможно, не хватает учителей или кабинетов — проверьте в разделе «Конфликты».`, `• There may not be enough teachers or rooms — check the Conflicts section.`))
        reasonLines.push(tri(`• Yechim: Ba'zi o'qituvchilarning kunlik sig'im/haftalik normasini oshiring, yoki yangi o'qituvchi/xona qo'shing.`, `• Решение: увеличьте дневную вместимость/недельную норму некоторых учителей или добавьте нового учителя/кабинет.`, `• Fix: increase some teachers' daily capacity/weekly limit, or add a new teacher/room.`))
      }
      return { ok: true, message: tri(`✓ Jadval tuzildi: ${v.stats.placed}/${total} dars (${pct}%) joylashtirildi.\n\n${v.stats.unplaced} dars joylashmadi, sabablari:\n${reasonLines.join('\n')}`, `✓ Расписание составлено: размещено ${v.stats.placed}/${total} уроков (${pct}%).\n\nНе размещено уроков: ${v.stats.unplaced}, причины:\n${reasonLines.join('\n')}`, `✓ Timetable built: ${v.stats.placed}/${total} lessons (${pct}%) placed.\n\n${v.stats.unplaced} lessons could not be placed, reasons:\n${reasonLines.join('\n')}`) }
    },
  },
  {
    name: 'improve_timetable',
    description: "Mavjud jadvalni yaxshilaydi — o'qituvchi va sinf oynalarini (darchalarni) kamaytiradi.",
    params: [],
    run: async (_a, ctx) => {
      const p = ctx.getProject()
      const latest = currentVersion(p.timetables)
      if (!latest || latest.entries.length === 0) return { ok: false, message: tri('Avval jadval tuzing.', 'Сначала составьте расписание.', 'Build a timetable first.') }
      ctx.setActivePanel('distribution')
      const v = await ctx.improve()
      ctx.addGeneratedTimetable(v)
      return { ok: true, message: tri(`✓ Yaxshilandi — o'qituvchi oynalari: ${v.stats.teacherGaps}. Yana takrorlab yanada kamaytirish mumkin.`, `✓ Улучшено — окон у учителей: ${v.stats.teacherGaps}. Можно повторить, чтобы уменьшить ещё.`, `✓ Improved — teacher gaps: ${v.stats.teacherGaps}. Run again to reduce further.`) }
    },
  },

  // ============ TAHLIL / SAVOL ============
  {
    name: 'count_entities',
    description: "Nechta o'qituvchi/sinf/fan/xona/dars borligini aytadi.",
    params: [{ name: 'entity', type: 'string', description: 'Tur', required: true, enum: ['teacher', 'class', 'subject', 'room', 'lesson'] }],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const entity = s(a.entity) as AnyEntity
      const cnt = listForEntity(p, entity).length
      return { ok: true, message: tri(`${titleCase(entityUz(entity, true))}: ${cnt} ta.`, `${titleCase(entityUz(entity, true))}: ${cnt}.`, `${titleCase(entityUz(entity, true))}: ${cnt}.`) }
    },
  },
  {
    name: 'list_entities',
    description: "O'qituvchi/sinf/fan/xona ro'yxatini ko'rsatadi.",
    params: [{ name: 'entity', type: 'string', description: 'Tur', required: true, enum: ['teacher', 'class', 'subject', 'room', 'lesson'] }],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const entity = s(a.entity) as AnyEntity
      const list = listForEntity(p, entity) as { fullName?: string; name?: string }[]
      if (list.length === 0) return { ok: true, message: tri(`Hali hech qanday ${entityUz(entity)} yo'q.`, `Пока нет ни одной записи (${entityUz(entity)}).`, `No ${entityUz(entity)} yet.`) }
      const names = list.slice(0, 30).map((x) => x.fullName ?? x.name ?? '').join(', ')
      const more = list.length > 30 ? tri(` …va yana ${list.length - 30} ta.`, ` …и ещё ${list.length - 30}.`, ` …and ${list.length - 30} more.`) : ''
      return { ok: true, message: `${titleCase(entityUz(entity, true))} (${list.length}): ${names}.${more}`, navigate: panelForEntity(entity) }
    },
  },
  {
    name: 'teacher_load',
    description: "Bitta o'qituvchining haftalik yuklamasini (soatini) aytadi.",
    params: [{ name: 'teacher', type: 'string', description: "O'qituvchi ismi", required: true }],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const t = findEntity(p.teachers, s(a.teacher))
      if (!t) return { ok: false, message: tri(`"${s(a.teacher)}" o'qituvchi topilmadi.`, `Учитель "${s(a.teacher)}" не найден.`, `Teacher "${s(a.teacher)}" not found.`) }
      const load = teacherLoad(t.id, p.lessons)
      return { ok: true, message: tri(`${t.short} yuklamasi: ${load} soat/hafta (norma: ${t.weeklyMax}).`, `Нагрузка ${t.short}: ${load} ч/нед (норма: ${t.weeklyMax}).`, `${t.short} load: ${load} h/week (limit: ${t.weeklyMax}).`) }
    },
  },
  {
    name: 'busiest_teacher',
    description: "Eng band (eng ko'p yuklamali) o'qituvchini topadi.",
    params: [],
    run: (_a, ctx) => {
      const p = ctx.getProject()
      if (p.teachers.length === 0) return { ok: false, message: tri("Hali o'qituvchilar yo'q.", 'Учителей пока нет.', 'No teachers yet.') }
      const ranked = p.teachers.map((t) => ({ t, load: teacherLoad(t.id, p.lessons) })).sort((x, y) => y.load - x.load)
      const top = ranked[0]
      return { ok: true, message: tri(`Eng band o'qituvchi: ${top.t.short} — ${top.load} soat/hafta.`, `Самый загруженный учитель: ${top.t.short} — ${top.load} ч/нед.`, `Busiest teacher: ${top.t.short} — ${top.load} h/week.`) }
    },
  },
  {
    name: 'class_load',
    description: 'Bitta sinfning haftalik yuklamasini (umumiy soatini) aytadi.',
    params: [{ name: 'class', type: 'string', description: 'Sinf nomi', required: true }],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const c = findEntity(p.classes, s(a.class))
      if (!c) return { ok: false, message: tri(`"${s(a.class)}" sinfi topilmadi.`, `Класс "${s(a.class)}" не найден.`, `Class "${s(a.class)}" not found.`) }
      return { ok: true, message: tri(`${c.name} yuklamasi: ${classLoad(c.id, p.lessons)} soat/hafta.`, `Нагрузка ${c.name}: ${classLoad(c.id, p.lessons)} ч/нед.`, `${c.name} load: ${classLoad(c.id, p.lessons)} h/week.`) }
    },
  },
  {
    name: 'schedule_stats',
    description: "Oxirgi tuzilgan jadval sifati haqida ma'lumot: joylashtirilgan darslar, qat'iy buzilishlar, o'qituvchi oynalari.",
    params: [],
    run: (_a, ctx) => {
      const p = ctx.getProject()
      const v = currentVersion(p.timetables)
      if (!v) return { ok: false, message: tri('Hali jadval tuzilmagan.', 'Расписание ещё не составлено.', 'No timetable built yet.') }
      const total = v.stats.placed + v.stats.unplaced
      return { ok: true, message: tri(`Oxirgi jadval "${v.name}": ${v.stats.placed}/${total} dars joylashgan, qat'iy buzilish ${v.stats.hardViolations}, o'qituvchi oynalari ${v.stats.teacherGaps}, yumshoq jarima ${v.stats.softPenalty}.`, `Последнее расписание "${v.name}": размещено ${v.stats.placed}/${total} уроков, жёстких нарушений ${v.stats.hardViolations}, окон у учителей ${v.stats.teacherGaps}, мягкий штраф ${v.stats.softPenalty}.`, `Latest timetable "${v.name}": ${v.stats.placed}/${total} lessons placed, hard violations ${v.stats.hardViolations}, teacher gaps ${v.stats.teacherGaps}, soft penalty ${v.stats.softPenalty}.`) }
    },
  },

  // ============ FAYL / SOZLAMA ============
  {
    name: 'save_project',
    description: 'Loyihani faylga (.jadval) saqlaydi.',
    params: [],
    run: async (_a, ctx) => { await ctx.saveProject(); ctx.markSaved(); return { ok: true, message: tri('✓ Loyiha faylga saqlandi.', '✓ Проект сохранён в файл.', '✓ Project saved to file.') } },
  },
  {
    name: 'open_project',
    description: 'Saqlangan loyiha faylini ochadi.',
    params: [],
    run: async (_a, ctx) => {
      const p = await ctx.openProject()
      if (p) { ctx.setProject(p); return { ok: true, message: tri(`✓ "${p.school.name || 'Loyiha'}" ochildi.`, `✓ "${p.school.name || 'Loyiha'}" открыт.`, `✓ "${p.school.name || 'Loyiha'}" opened.`) } }
      return { ok: false, message: tri('Fayl tanlanmadi.', 'Файл не выбран.', 'No file selected.') }
    },
  },
  {
    name: 'new_project',
    description: 'Yangi bo\'sh loyiha boshlaydi (avval avto-backup qiladi).',
    params: [],
    run: async (_a, ctx) => {
      const p = ctx.getProject()
      if (p.classes.length > 0 || p.teachers.length > 0 || p.lessons.length > 0) {
        const ok = await confirmAsync({
          title: tri('Yangi loyiha boshlansinmi?', 'Начать новый проект?', 'Start a new project?'),
          message: tri("Joriy loyiha o'rniga bo'sh loyiha ochiladi (zaxira nusxa avtomatik saqlanadi).", 'Вместо текущего проекта будет открыт пустой проект (резервная копия сохранится автоматически).', 'A blank project will replace the current one (a backup is saved automatically).'),
          confirmText: tri('Ha, yangi loyiha', 'Да, новый проект', 'Yes, new project'),
          tone: 'danger',
        })
        if (!ok) return { ok: false, message: tri('Bekor qilindi — joriy loyiha o‘zgarmadi.', 'Отменено — текущий проект не изменён.', 'Cancelled — the current project is unchanged.') }
      }
      await ctx.backup().catch(() => {})
      ctx.newProject()
      return { ok: true, message: tri('✓ Yangi loyiha boshlandi.', '✓ Новый проект начат.', '✓ New project started.'), navigate: 'school' }
    },
  },
  {
    name: 'load_demo',
    description: 'Namuna (demo) maktab ma\'lumotlarini yuklaydi — sinab ko\'rish uchun.',
    params: [],
    run: async (_a, ctx) => {
      const p = ctx.getProject()
      if (p.classes.length > 0 || p.teachers.length > 0 || p.lessons.length > 0) {
        const ok = await confirmAsync({
          title: tri("Namuna ma'lumotlar yuklansinmi?", 'Загрузить демонстрационные данные?', 'Load sample data?'),
          message: tri("Joriy loyiha namuna ma'lumotlar bilan almashtiriladi (zaxira nusxa avtomatik saqlanadi).", 'Текущий проект будет заменён демонстрационными данными (резервная копия сохранится автоматически).', 'The current project will be replaced with sample data (a backup is saved automatically).'),
          confirmText: tri('Ha, yukla', 'Да, загрузить', 'Yes, load'),
          tone: 'danger',
        })
        if (!ok) return { ok: false, message: tri('Bekor qilindi — joriy loyiha o‘zgarmadi.', 'Отменено — текущий проект не изменён.', 'Cancelled — the current project is unchanged.') }
        await ctx.backup().catch(() => {})
      }
      ctx.setProject(buildDemoProject())
      return { ok: true, message: tri("✓ Namuna ma'lumotlar yuklandi.", '✓ Демонстрационные данные загружены.', '✓ Sample data loaded.'), navigate: 'dashboard' }
    },
  },
  {
    name: 'backup',
    description: 'Hozirgi holatning rezerv nusxasini yaratadi.',
    params: [],
    run: async (_a, ctx) => { await ctx.backup(); return { ok: true, message: tri('✓ Rezerv nusxa yaratildi.', '✓ Резервная копия создана.', '✓ Backup created.') } },
  },
  {
    name: 'export_data',
    description: "Ma'lumot yoki jadvalni faylga eksport qiladi (Excel, PDF, Word, PNG, CSV).",
    params: [{ name: 'format', type: 'string', description: 'Format', required: true, enum: ['excel', 'pdf', 'word', 'png', 'csv'] }],
    run: async (a, ctx) => {
      const fmt = s(a.format).toLowerCase() as 'excel' | 'pdf' | 'word' | 'png' | 'csv'
      const msg = await ctx.exportData(fmt)
      return { ok: true, message: msg }
    },
  },
  {
    name: 'set_language',
    description: "Dastur tilini o'zgartiradi (o'zbek, rus, ingliz).",
    params: [{ name: 'lang', type: 'string', description: 'Til', required: true, enum: ['uz', 'ru', 'en'] }],
    run: (a, ctx) => {
      const lang = s(a.lang).toLowerCase() as 'uz' | 'ru' | 'en'
      ctx.setLang(lang)
      const names = { uz: "O'zbek", ru: 'Русский', en: 'English' }
      return { ok: true, message: tri(`✓ Til: ${names[lang] ?? lang}`, `✓ Язык: ${names[lang] ?? lang}`, `✓ Language: ${names[lang] ?? lang}`) }
    },
  },
  {
    name: 'set_theme',
    description: "Rang mavzusini o'zgartiradi yoki qorong'u/yorug' rejimga o'tkazadi.",
    params: [{ name: 'theme', type: 'string', description: 'Mavzu id yoki "dark"/"light"/"qorong\'u"/"yorug\'"', required: true }],
    run: (a, ctx) => {
      const raw = s(a.theme).toLowerCase()
      let theme = raw
      if (/qorong|тёмн|темн|dark|night/.test(raw)) theme = 'dark'
      else if (/yorug|светл|light|oq/.test(raw)) theme = 'softgray'
      ctx.setTheme(theme)
      return { ok: true, message: tri(`✓ Mavzu: ${theme}`, `✓ Тема: ${theme}`, `✓ Theme: ${theme}`) }
    },
  },
  {
    name: 'set_school',
    description: "Maktab ma'lumotlarini o'rnatadi: nomi, ish kunlari soni.",
    params: [
      { name: 'name', type: 'string', description: 'Maktab nomi (ixtiyoriy)' },
      { name: 'workDays', type: 'number', description: 'Haftadagi ish kunlari (5 yoki 6) — ixtiyoriy' },
    ],
    run: (a, ctx) => {
      const patch: Partial<Project['school']> = {}
      const nm = s(a.name); if (nm) patch.name = nm
      const wd = n(a.workDays); if (wd && wd >= 1 && wd <= 7) patch.workDays = wd
      if (Object.keys(patch).length === 0) return { ok: false, message: tri('Maktab nomi yoki ish kunlarini ayting.', 'Укажите название школы или число рабочих дней.', 'Please provide the school name or work days.') }
      ctx.updateSchool(patch)
      return { ok: true, message: tri(`✓ Maktab ma'lumoti yangilandi.`, `✓ Данные школы обновлены.`, `✓ School details updated.`), navigate: 'school' }
    },
  },
  // ============ KUCHLI AMALLAR ============
  {
    name: 'set_teacher_availability',
    description: "O'qituvchining biror kunini ish/dam kuniga belgilaydi (masalan 'Aliyev dushanba kuni dars bermaydi').",
    params: [
      { name: 'teacher', type: 'string', description: "O'qituvchi ismi", required: true },
      { name: 'day', type: 'string', description: 'Kun nomi (Dushanba..Shanba)', required: true },
      { name: 'available', type: 'boolean', description: 'true = ishlaydi, false = dars bermaydi', required: true },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const t = findEntity(p.teachers, s(a.teacher))
      if (!t) return { ok: false, message: tri(`"${s(a.teacher)}" o'qituvchi topilmadi.`, `Учитель "${s(a.teacher)}" не найден.`, `Teacher "${s(a.teacher)}" not found.`) }
      const d = parseDay(s(a.day))
      if (d == null) return { ok: false, message: tri('Kunni aniq ayting (Dushanba..Shanba).', 'Укажите день (Понедельник..Суббота).', 'Please specify the day (Monday..Saturday).') }
      // LLM `a.available` ni string ("false"/"true") qaytarishi mumkin — kuchli boolean coercion
      const available = a.available === false || a.available === 'false' || a.available === 0 || a.available === '0' ? false : true
      const avail = t.availability.map((row, i) => (i === d ? row.map(() => available) : row.slice()))
      ctx.updateTeacher(t.id, { availability: avail })
      return { ok: true, message: tri(`✓ ${t.short} — ${dayName(d)} kuni ${available ? 'ishlaydi' : 'dars bermaydi'}.`, `✓ ${t.short} — ${dayName(d)}: ${available ? 'работает' : 'не ведёт уроки'}.`, `✓ ${t.short} — ${available ? 'works' : 'does not teach'} on ${dayName(d)}.`), navigate: 'teachers' }
    },
  },
  {
    name: 'set_class_availability',
    description: 'Sinfning biror kunini ish/dam kuniga belgilaydi.',
    params: [
      { name: 'class', type: 'string', description: 'Sinf nomi', required: true },
      { name: 'day', type: 'string', description: 'Kun nomi', required: true },
      { name: 'available', type: 'boolean', description: 'true = o\'qiydi, false = dars yo\'q', required: true },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const c = findEntity(p.classes, s(a.class))
      if (!c) return { ok: false, message: tri(`"${s(a.class)}" sinfi topilmadi.`, `Класс "${s(a.class)}" не найден.`, `Class "${s(a.class)}" not found.`) }
      const d = parseDay(s(a.day))
      if (d == null) return { ok: false, message: tri('Kunni aniq ayting.', 'Укажите день.', 'Please specify the day.') }
      const available = a.available === false || a.available === 'false' || a.available === 0 || a.available === '0' ? false : true
      const avail = c.availability.map((row, i) => (i === d ? row.map(() => available) : row.slice()))
      ctx.updateClass(c.id, { availability: avail })
      return { ok: true, message: tri(`✓ ${c.name} — ${dayName(d)} kuni ${available ? 'o\'qiydi' : 'dars yo\'q'}.`, `✓ ${c.name} — ${dayName(d)}: ${available ? 'учится' : 'уроков нет'}.`, `✓ ${c.name} — ${available ? 'has classes' : 'no classes'} on ${dayName(d)}.`), navigate: 'classes' }
    },
  },
  {
    name: 'add_lesson_to_grade',
    description: "Bir parallel (masalan barcha 5-sinflar: 5-A, 5-B...) ga bir xil darsni qo'shadi.",
    params: [
      { name: 'subject', type: 'string', description: 'Fan nomi', required: true },
      { name: 'grade', type: 'number', description: 'Sinf raqami (parallel), masalan 5', required: true },
      { name: 'teacher', type: 'string', description: "O'qituvchi ismi (ixtiyoriy — har sinfga bitta o'qituvchi)" },
      { name: 'hours', type: 'number', description: 'Haftalik soat', required: true },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const subj = findEntity(p.subjects, s(a.subject))
      if (!subj) return { ok: false, message: tri(`"${s(a.subject)}" fani topilmadi.`, `Предмет "${s(a.subject)}" не найден.`, `Subject "${s(a.subject)}" not found.`) }
      const grade = n(a.grade)
      if (!grade) return { ok: false, message: tri('Sinf raqamini ayting.', 'Укажите номер класса.', 'Please provide the grade number.') }
      const teacher = s(a.teacher) ? findEntity(p.teachers, s(a.teacher)) : null
      const hours = n(a.hours) ?? 1
      // Shu parallel sinflar: nomi "<grade>-" bilan boshlanadigan yoki raqami mos
      const classes = p.classes.filter((c) => {
        const m = /(\d+)/.exec(c.name)
        return m && Number(m[1]) === grade
      })
      if (classes.length === 0) return { ok: false, message: tri(`${grade}-sinflar topilmadi.`, `Классы ${grade}-й параллели не найдены.`, `No grade ${grade} classes found.`) }
      const lessons: Lesson[] = classes.map((c) => {
        const l = newLesson(p.school)
        l.subjectId = subj.id; l.classIds = [c.id]; l.hoursPerWeek = hours
        if (teacher) l.teacher1Id = teacher.id
        return l
      })
      ctx.addMany('lessons', lessons)
      return { ok: true, message: tri(`✓ ${classes.length} ta ${grade}-sinfga "${subj.name}" (${hours} soat) qo'shildi.`, `✓ "${subj.name}" (${hours} ч) добавлен в ${classes.length} классов ${grade}-й параллели.`, `✓ "${subj.name}" (${hours} h) added to ${classes.length} grade-${grade} classes.`), navigate: 'lessons' }
    },
  },
  {
    name: 'query_schedule',
    description: "Sinf yoki o'qituvchining jadvalini ko'rsatadi — qaysi kun, qaysi darslar. Kun berilsa faqat o'sha kun.",
    params: [
      { name: 'target', type: 'string', description: 'Tur', required: true, enum: ['class', 'teacher'] },
      { name: 'name', type: 'string', description: 'Sinf yoki o\'qituvchi nomi', required: true },
      { name: 'day', type: 'string', description: 'Kun (ixtiyoriy) — berilmasa butun hafta' },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const v = currentVersion(p.timetables)
      if (!v || v.entries.length === 0) return { ok: false, message: tri('Hali jadval tuzilmagan.', 'Расписание ещё не составлено.', 'No timetable built yet.') }
      const target = s(a.target) === 'teacher' ? 'teacher' : 'class'
      const list = target === 'teacher' ? p.teachers : p.classes
      const ent = findEntity(list as { id: string; fullName?: string; name?: string }[], s(a.name))
      if (!ent) return { ok: false, message: tri(`"${s(a.name)}" topilmadi.`, `"${s(a.name)}" не найден.`, `"${s(a.name)}" not found.`) }
      const dayFilter = s(a.day) ? parseDay(s(a.day)) : null
      let rows = entriesFor(v, target === 'teacher' ? 'teacherId' : 'classId', ent.id)
      if (dayFilter != null) rows = rows.filter((r) => r.day === dayFilter)
      if (rows.length === 0) return { ok: true, message: tri(`${ent.fullName ?? ent.name}: ${dayFilter != null ? dayName(dayFilter) + ' kuni ' : ''}dars yo'q.`, `${ent.fullName ?? ent.name}: ${dayFilter != null ? dayName(dayFilter) + ' — ' : ''}уроков нет.`, `${ent.fullName ?? ent.name}: no lessons${dayFilter != null ? ' on ' + dayName(dayFilter) : ''}.`) }
      const subjName = (lid: string) => { const l = p.lessons.find((x) => x.id === lid); return l ? (p.subjects.find((su) => su.id === l.subjectId)?.short ?? '?') : '?' }
      const byDay: Record<number, string[]> = {}
      for (const r of rows) { (byDay[r.day] ??= []).push(`${r.slot}-${subjName(r.lessonId)}`) }
      const parts = Object.entries(byDay).map(([d, items]) => `${dayName(Number(d))}: ${items.join(', ')}`)
      return { ok: true, message: tri(`${ent.fullName ?? ent.name} jadvali —\n${parts.join('\n')}`, `Расписание ${ent.fullName ?? ent.name} —\n${parts.join('\n')}`, `${ent.fullName ?? ent.name} schedule —\n${parts.join('\n')}`) }
    },
  },
  {
    name: 'who_is_free',
    description: "Berilgan kun va darsda qaysi o'qituvchilar bo'sh (band emas) ekanini aytadi.",
    params: [
      { name: 'day', type: 'string', description: 'Kun nomi', required: true },
      { name: 'slot', type: 'number', description: 'Dars raqami (1, 2, 3...)', required: true },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const v = currentVersion(p.timetables)
      const d = parseDay(s(a.day)); const slot = n(a.slot)
      if (d == null || !slot) return { ok: false, message: tri('Kun va dars raqamini aniq ayting.', 'Укажите день и номер урока.', 'Please specify the day and lesson number.') }
      const busy = new Set<string>()
      for (const e of v?.entries ?? []) {
        if (e.day !== d || e.slot !== slot) continue
        if (e.teacherId) busy.add(e.teacherId)
        if (e.teacher2Id) busy.add(e.teacher2Id)
      }
      // Band bo'lmagan, shuningdek shu kun metodik kuni emas va ish vaqti yopiq emas
      const free = p.teachers.filter((t) => !busy.has(t.id) && teacherOffReason(t, d, slot) === null)
      if (free.length === 0) return { ok: true, message: tri(`${dayName(d)} ${slot}-darsda hamma o'qituvchi band.`, `${dayName(d)}, урок ${slot}: все учителя заняты.`, `${dayName(d)}, lesson ${slot}: all teachers are busy.`) }
      const names = free.slice(0, 25).map((t) => t.short).join(', ')
      return { ok: true, message: tri(`${dayName(d)} ${slot}-darsda bo'sh (${free.length}): ${names}${free.length > 25 ? '…' : ''}.`, `${dayName(d)}, урок ${slot} — свободны (${free.length}): ${names}${free.length > 25 ? '…' : ''}.`, `${dayName(d)}, lesson ${slot} — free (${free.length}): ${names}${free.length > 25 ? '…' : ''}.`) }
    },
  },
  {
    name: 'find_substitute',
    description: "O'qituvchi kelmaganda uning darslarini kim almashtira olishini tavsiya qiladi (shu kun, bo'sh va fanni o'qitadigan o'qituvchilar).",
    params: [
      { name: 'teacher', type: 'string', description: "Kelmagan o'qituvchi ismi", required: true },
      { name: 'day', type: 'string', description: 'Kun nomi', required: true },
    ],
    run: (a, ctx) => {
      const p = ctx.getProject()
      const v = currentVersion(p.timetables)
      if (!v || v.entries.length === 0) return { ok: false, message: tri('Jadval tuzilmagan — almashtirishni hisoblab bo\'lmaydi.', 'Расписание не составлено — замену рассчитать нельзя.', 'No timetable built — cannot compute substitutions.') }
      const t = findEntity(p.teachers, s(a.teacher))
      if (!t) return { ok: false, message: tri(`"${s(a.teacher)}" o'qituvchi topilmadi.`, `Учитель "${s(a.teacher)}" не найден.`, `Teacher "${s(a.teacher)}" not found.`) }
      const d = parseDay(s(a.day))
      if (d == null) return { ok: false, message: tri('Kunni ayting.', 'Укажите день.', 'Please specify the day.') }
      const lessons = v.entries.filter((e) => e.teacherId === t.id && e.day === d).sort((x, y) => x.slot - y.slot)
      if (lessons.length === 0) return { ok: true, message: tri(`${t.short}ning ${dayName(d)} kuni darsi yo'q.`, `${dayName(d)}: у ${t.short} нет уроков.`, `${t.short} has no lessons on ${dayName(d)}.`) }
      const subjOf = (lid: string) => { const l = p.lessons.find((x) => x.id === lid); return l ? { subjId: l.subjectId, name: p.subjects.find((su) => su.id === l.subjectId)?.short ?? '?' } : null }
      const out: string[] = []
      for (const e of lessons) {
        const sub = subjOf(e.lessonId)
        const busy = new Set<string>()
        for (const x of v.entries) {
          if (x.day !== d || x.slot !== e.slot) continue
          if (x.teacherId && x.teacherId !== t.id) busy.add(x.teacherId)
          if (x.teacher2Id && x.teacher2Id !== t.id) busy.add(x.teacher2Id)
        }
        const cands = p.teachers.filter(
          (c) => c.id !== t.id && !busy.has(c.id) && teacherOffReason(c, d, e.slot) === null && (!sub || c.subjectIds.includes(sub.subjId)),
        )
        const best = cands.slice(0, 3).map((c) => c.short).join(', ') || tri('mos o\'rinbosar yo\'q', 'подходящей замены нет', 'no suitable substitute')
        out.push(tri(`${e.slot}-dars (${sub?.name ?? '?'}): ${best}`, `Урок ${e.slot} (${sub?.name ?? '?'}): ${best}`, `Lesson ${e.slot} (${sub?.name ?? '?'}): ${best}`))
      }
      return { ok: true, message: tri(`${t.short} o'rniga (${dayName(d)}):\n${out.join('\n')}`, `Вместо ${t.short} (${dayName(d)}):\n${out.join('\n')}`, `Substitutes for ${t.short} (${dayName(d)}):\n${out.join('\n')}`), navigate: 'substitution' }
    },
  },
  {
    name: 'find_conflicts',
    description: "Oxirgi jadvaldagi qat'iy to'qnashuvlar (bir vaqtda ikki joyda) sonini tekshiradi.",
    params: [],
    run: (_a, ctx) => {
      const p = ctx.getProject()
      const v = currentVersion(p.timetables)
      if (!v) return { ok: false, message: tri('Jadval tuzilmagan.', 'Расписание не составлено.', 'No timetable built.') }
      const hv = countHardViolations(v.entries)
      if (hv === 0) return { ok: true, message: tri('✓ Jadvalda qat\'iy to\'qnashuv yo\'q — toza.', '✓ Жёстких конфликтов в расписании нет — чисто.', '✓ No hard conflicts in the timetable — clean.') }
      return { ok: true, message: tri(`⚠ Jadvalda ${hv} ta qat'iy to'qnashuv bor. Konfliktlar bo'limida batafsil ko'ring.`, `⚠ В расписании ${hv} жёстких конфликтов. Подробнее — в разделе «Конфликты».`, `⚠ The timetable has ${hv} hard conflicts. See the Conflicts section for details.`), navigate: 'conflicts' }
    },
  },
  {
    name: 'clear_timetable',
    description: "Oxirgi tuzilgan jadvalni (yozuvlarini) tozalaydi/o'chiradi.",
    params: [],
    run: async (_a, ctx) => {
      const p = ctx.getProject()
      const v = currentVersion(p.timetables)
      if (!v) return { ok: false, message: tri('O\'chiriladigan jadval yo\'q.', 'Нет расписания для удаления.', 'No timetable to delete.') }
      const ok = await confirmAsync({
        title: tri('Jadval tozalansinmi?', 'Очистить расписание?', 'Clear the timetable?'),
        message: tri(`"${v.name}" jadvali o'chiriladi.`, `Расписание "${v.name}" будет удалено.`, `Timetable "${v.name}" will be deleted.`),
        confirmText: tri("Ha, o'chir", 'Да, удалить', 'Yes, delete'),
        tone: 'danger',
      })
      if (!ok) return { ok: false, message: tri('Bekor qilindi — jadval o‘zgarmadi.', 'Отменено — расписание не изменено.', 'Cancelled — the timetable is unchanged.') }
      ctx.removeTimetable(v.id)
      return { ok: true, message: tri(`✓ "${v.name}" jadvali o'chirildi.`, `✓ Расписание "${v.name}" удалено.`, `✓ Timetable "${v.name}" deleted.`) }
    },
  },
  {
    name: 'set_bell_times',
    description: 'Qo\'ng\'iroq jadvalini sozlaydi: dars davomiyligi, tanaffus.',
    params: [
      { name: 'lessonMin', type: 'number', description: 'Dars davomiyligi (daqiqa)' },
      { name: 'breakMin', type: 'number', description: 'Tanaffus davomiyligi (daqiqa)' },
    ],
    run: (a, ctx) => {
      const patch: Partial<Project['school']> = {}
      const lm = n(a.lessonMin); if (lm) patch.lessonMin = lm
      const bm = n(a.breakMin); if (bm != null) patch.breakMin = bm
      if (Object.keys(patch).length === 0) return { ok: false, message: tri('Dars yoki tanaffus daqiqasini ayting.', 'Укажите длительность урока или перемены (мин).', 'Please provide the lesson or break duration (min).') }
      ctx.updateSchool(patch)
      return { ok: true, message: tri('✓ Qo\'ng\'iroq jadvali yangilandi.', '✓ Расписание звонков обновлено.', '✓ Bell schedule updated.'), navigate: 'school' }
    },
  },
  {
    name: 'navigate',
    description: "Dasturning biror bo'limiga o'tadi.",
    params: [{ name: 'panel', type: 'string', description: 'Bo\'lim id', required: true, enum: ['dashboard', 'school', 'classes', 'subjects', 'rooms', 'teachers', 'lessons', 'curriculum', 'tariff', 'distribution', 'views', 'conflicts', 'substitution', 'reports', 'export', 'settings', 'lists'] }],
    run: (a, ctx) => {
      const panel = s(a.panel)
      ctx.setActivePanel(panel)
      return { ok: true, message: tri(`✓ Ochildi: ${panel}`, `✓ Открыто: ${panel}`, `✓ Opened: ${panel}`) }
    },
  },
  // ============ JADVAL TAHLILI (yangi, 2026-10-10) ============
  {
    name: 'validate_project',
    description: "Loyihani jadval tuzishga tayyormi deb tekshiradi: o'qituvchi yuklamasi, sinf sig'imi, metodik kun, umumiy balans. Jadval tuzmasdan oldin ishlatish uchun.",
    params: [],
    run: async (_a, ctx) => {
      const { validateProject } = await import('@/engine/validate')
      const p = ctx.getProject()
      const r = validateProject(p)
      if (r.ok) return { ok: true, message: tri('✓ Loyiha tayyor. Hech qanday muammo yo‘q — jadval muvaffaqiyatli tuziladi.', '✓ Проект готов. Проблем нет — расписание будет составлено успешно.', '✓ Project is ready. No issues — the timetable will build successfully.') }
      const lines: string[] = [r.summary, '']
      const errors = r.issues.filter((i) => i.severity === 'error')
      const warnings = r.issues.filter((i) => i.severity === 'warning')
      if (errors.length) {
        lines.push(tri('❌ XATOLAR:', '❌ ОШИБКИ:', '❌ ERRORS:'))
        errors.slice(0, 8).forEach((i) => {
          lines.push(`• ${i.message}${i.hint ? ` → ${i.hint}` : ''}`)
        })
        if (errors.length > 8) lines.push(tri(`  ... va yana ${errors.length - 8} ta`, `  ... и ещё ${errors.length - 8}`, `  ... and ${errors.length - 8} more`))
      }
      if (warnings.length) {
        lines.push('', tri('⚠ Ogohlantirishlar:', '⚠ Предупреждения:', '⚠ Warnings:'))
        warnings.slice(0, 5).forEach((i) => {
          lines.push(`• ${i.message}${i.hint ? ` → ${i.hint}` : ''}`)
        })
      }
      return { ok: !r.willFail, message: lines.join('\n') }
    },
  },
  {
    name: 'explain_timetable',
    description: 'Joriy jadval statistikasini tushuntiradi: nechta dars joylashgan, konfliktlar, bo‘shliqlar, qaysi o‘qituvchi qancha soat ishlaydi.',
    params: [],
    run: (_a, ctx) => {
      const p = ctx.getProject()
      const working = p.timetables.find((t) => t.name === 'Ishchi jadval') ?? currentVersion(p.timetables)
      if (!working || working.entries.length === 0) {
        return { ok: false, message: tri('Hali jadval tuzilmagan. "Jadval tuz" buyrug‘ini ishlating yoki Taqsimot → Avtomatik tugmasini bosing.', 'Расписание ещё не составлено. Используйте команду «Составь расписание» или нажмите Распределение → Автоматически.', 'No timetable built yet. Use the "Build timetable" command or press Distribution → Automatic.') }
      }
      const st = working.stats
      const totalLessons = p.lessons.reduce((a, l) => a + l.hoursPerWeek * Math.max(1, l.classIds.length), 0)
      const placedPct = Math.round((st.placed / Math.max(1, totalLessons)) * 100)
      const lines = [
        tri(`📅 Joriy jadval: "${working.name}"`, `📅 Текущее расписание: "${working.name}"`, `📅 Current timetable: "${working.name}"`),
        '',
        tri(`• Joylashtirilgan: ${st.placed} / ${totalLessons} (${placedPct}%)`, `• Размещено: ${st.placed} / ${totalLessons} (${placedPct}%)`, `• Placed: ${st.placed} / ${totalLessons} (${placedPct}%)`),
        tri(`• Qolgan: ${st.unplaced || 0}`, `• Осталось: ${st.unplaced || 0}`, `• Remaining: ${st.unplaced || 0}`),
        tri(`• Qattiq konfliktlar: ${st.hardViolations || 0}`, `• Жёсткие конфликты: ${st.hardViolations || 0}`, `• Hard conflicts: ${st.hardViolations || 0}`),
        tri(`• O'qituvchi oynalari (bo'shliqlar): ${st.teacherGaps || 0}`, `• Окна у учителей (пробелы): ${st.teacherGaps || 0}`, `• Teacher gaps: ${st.teacherGaps || 0}`),
        tri(`• Yumshoq jarima: ${st.softPenalty || 0}`, `• Мягкий штраф: ${st.softPenalty || 0}`, `• Soft penalty: ${st.softPenalty || 0}`),
      ]
      if (st.unplaced > 0) {
        lines.push('', tri('⚠ Darslar qolgan — "diagnose_unplaced" buyrug‘ini ishlating sabablarini bilish uchun.', '⚠ Остались уроки — используйте команду "diagnose_unplaced", чтобы узнать причины.', '⚠ Some lessons remain — use the "diagnose_unplaced" command to see the reasons.'))
      } else {
        lines.push('', tri('✓ Barcha darslar joylashtirilgan!', '✓ Все уроки размещены!', '✓ All lessons placed!'))
      }
      return { ok: true, message: lines.join('\n') }
    },
  },
  {
    name: 'diagnose_unplaced',
    description: 'Joylashmagan darslar sababini tushuntiradi: qaysi o‘qituvchi yetishmayapti, qaysi sinf sig‘maydi, qanday cheklov halaqit beradi.',
    params: [],
    run: async (_a, ctx) => {
      const { validateProject } = await import('@/engine/validate')
      const p = ctx.getProject()
      const v = validateProject(p)
      if (v.willFail) {
        return {
          ok: false,
          message: tri('Loyihada xato bor:\n', 'В проекте есть ошибки:\n', 'The project has errors:\n') + v.issues
            .filter((i) => i.severity === 'error')
            .slice(0, 5)
            .map((i) => `• ${i.message}${i.hint ? ` → ${i.hint}` : ''}`)
            .join('\n'),
        }
      }
      // Loyiha xatosi yo'q, lekin unplaced qolgan bo'lsa — joylashtirish qiyinligi
      const working = p.timetables.find((t) => t.name === 'Ishchi jadval') ?? currentVersion(p.timetables)
      if (!working || working.stats.unplaced === 0) {
        return { ok: true, message: tri('Hamma darslar joylashgan — hech qanday muammo yo‘q.', 'Все уроки размещены — проблем нет.', 'All lessons are placed — no issues.') }
      }
      // Taxminiy sabablar
      const reasons: string[] = []
      const totalLesson = p.lessons.reduce((a, l) => a + l.hoursPerWeek * Math.max(1, l.classIds.length), 0)
      const totalCap = p.teachers.reduce((a, t) => a + (t.weeklyMax > 0 ? t.weeklyMax : 24), 0)
      if (totalLesson > totalCap) {
        reasons.push(tri(`O'qituvchi haftalik maksimumlari jami ${totalCap} soat, lekin ${totalLesson} soat kerak. Yangi o'qituvchi qo'shing.`, `Суммарный недельный максимум учителей — ${totalCap} ч, а требуется ${totalLesson} ч. Добавьте нового учителя.`, `Teachers' weekly limits total ${totalCap} h, but ${totalLesson} h are needed. Add a new teacher.`))
      }
      for (const t of p.teachers) {
        const assigned = p.lessons
          .filter((l) => l.teacher1Id === t.id || l.teacher2Id === t.id)
          .reduce((a, l) => a + l.hoursPerWeek, 0)
        if (t.weeklyMax > 0 && assigned > t.weeklyMax) {
          reasons.push(tri(`${t.fullName}: ${assigned} soat tayinlangan, ${t.weeklyMax} soat ruxsat → cheklov sabab bir qism tushib qoladi`, `${t.fullName}: назначено ${assigned} ч при лимите ${t.weeklyMax} ч → из-за ограничения часть уроков выпадет`, `${t.fullName}: ${assigned} h assigned, ${t.weeklyMax} h allowed → some lessons will be dropped due to the limit`))
        }
      }
      // O'qituvchining ishlaydigan kunlari/vaqti yuklamaga yetmasa — aniq o'qituvchi, kunlar va yetishmayotgan soat
      for (const i of v.issues) {
        if (i.entity === 'teacher' && /ishlaydigan kun|barcha kunlar/.test(i.message)) {
          reasons.push(`${i.message}${i.hint ? ` → ${i.hint}` : ''}`)
        }
      }
      if (reasons.length === 0) {
        reasons.push(tri("Dars joylashishi uchun yetarli slot bor, lekin cheklovlar (metodik kun, availability grid, consecutive) bir-biri bilan konflikt bo'ldi. 'Yaxshilash' tugmasi yoki ko'proq urinish bilan qayta tuzing.", "Слотов для уроков достаточно, но ограничения (методические дни, сетка доступности, парные уроки) конфликтуют между собой. Пересоберите расписание кнопкой 'Улучшить' или с большим числом попыток.", "There are enough slots, but constraints (methodical days, availability grid, consecutive lessons) conflict with each other. Rebuild with the 'Improve' button or more restarts."))
      }
      return {
        ok: true,
        message:
          tri(`${working.stats.unplaced} ta dars joylashmay qoldi. Sabablari:\n`, `Не размещено уроков: ${working.stats.unplaced}. Причины:\n`, `${working.stats.unplaced} lessons could not be placed. Reasons:\n`) +
          reasons.map((r) => '• ' + r).join('\n'),
      }
    },
  },
  {
    name: 'suggest_fix',
    description: 'Loyihadagi muammolarni avtomatik tuzatish uchun qanday qadam qilish kerakligini maslahat beradi.',
    params: [],
    run: async (_a, ctx) => {
      const { validateProject } = await import('@/engine/validate')
      const r = validateProject(ctx.getProject())
      const hints = r.issues.filter((i) => i.hint).map((i) => `• ${i.hint}`)
      if (hints.length === 0) {
        return { ok: true, message: tri('✓ Loyihada hech qanday muammo yo‘q — birorta maslahat ham yo‘q.', '✓ В проекте нет проблем — советов нет.', '✓ No issues in the project — no suggestions.') }
      }
      return { ok: true, message: tri('Maslahatlar:\n', 'Советы:\n', 'Suggestions:\n') + hints.slice(0, 10).join('\n') }
    },
  },
]

/** Nom bo'yicha tool topish */
export function findTool(name: string): ToolDef | undefined {
  return TOOLS.find((t) => t.name === name)
}

/** LLM uchun tool'larni Anthropic input_schema formatiga aylantirish */
export function toolsForLLM() {
  return TOOLS.map((t) => {
    const props: Record<string, unknown> = {}
    const required: string[] = []
    for (const p of t.params) {
      const base: Record<string, unknown> =
        p.type === 'string[]'
          ? { type: 'array', items: { type: 'string' } }
          : { type: p.type === 'number' ? 'number' : p.type === 'boolean' ? 'boolean' : 'string' }
      base.description = p.description
      if (p.enum) base.enum = p.enum
      props[p.name] = base
      if (p.required) required.push(p.name)
    }
    return {
      name: t.name,
      description: t.description,
      input_schema: { type: 'object' as const, properties: props, required },
    }
  })
}
