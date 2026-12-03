// ============================================================
// AI yordamchi — bilimlar bazasi (Knowledge Base).
// Offline fallback — parser tushunmasa, shu yerdan javob izlaydi.
// Har yozuv: kalit so'zlar, savol va javob (o'zbek tilida).
// Fuzzy matching orqali mos yozuvni topadi.
// ============================================================

import { latinize } from './offlineNLU'
import { useLang, type Lang } from '@/i18n'

/** Boshqa tildagi (ru/en) savol, javob va kalit so'zlar. Kalit so'zlar foydalanuvchi qaysi tilda yozsa ham
 *  yozuvni topish uchun ishlatiladi; javob esa interfeys tilida ko'rsatiladi. */
export interface KBTranslation {
  question: string
  answer: string
  keywords: string[]
}

export interface KBEntry {
  id: string
  keywords: string[]
  question: string
  answer: string
  category: 'usage' | 'schedule' | 'troubleshoot' | 'feature' | 'general' | 'concept'
  ru?: KBTranslation
  en?: KBTranslation
}

/** Yozuvning interfeys tilidagi savoli va javobi (tarjima yo'q bo'lsa — o'zbekcha) */
export function kbText(entry: KBEntry, lang: Lang = useLang.getState().lang): { question: string; answer: string } {
  const tr = lang === 'ru' ? entry.ru : lang === 'en' ? entry.en : undefined
  return tr ? { question: tr.question, answer: tr.answer } : { question: entry.question, answer: entry.answer }
}

export const KNOWLEDGE_BASE: KBEntry[] = [
  // ============ SINF QO'SHISH ============
  {
    id: 'add-class',
    keywords: ['sinf', 'qoshish', "qo'shish", 'class', 'yangi sinf', 'sinf yaratish', 'klass'],
    question: "Sinf qanday qo'shiladi?",
    answer: "Sinflar bo'limiga o'ting va \"+\" tugmasini bosing. Sinf nomini kiriting (masalan \"5-A\"). Shuningdek, menga \"5-A sinf qo'sh\" deb yozing — men o'zim qo'shaman. Ko'p sinf kerak bo'lsa \"1-dan 11-gacha A va B sinflar yarat\" deb buyruq bering.",
    category: 'usage',
    ru: {
      question: "Как добавить класс?",
      answer: "Перейдите в раздел «Классы» и нажмите кнопку «+». Введите название класса (например, «5-А»). Также вы можете написать мне «Добавь класс 5-А» — я добавлю его сам. Если нужно много классов, дайте команду «Создай классы А и Б с 1-го по 11-й».",
      keywords: ["класс", "добавить класс", "создать класс", "новый класс", "как добавить класс", "добавь класс", "создай классы"],
    },
    en: {
      question: "How do I add a class?",
      answer: "Go to the Classes section and click the \"+\" button. Enter the class name (for example \"5-A\"). You can also write to me \"Add class 5-A\" and I will add it myself. If you need many classes, give the command \"Create classes A and B from 1 to 11\".",
      keywords: ["class", "add class", "new class", "create class", "how do I add a class", "add classes", "create classes"],
    },
  },
  // ============ O'QITUVCHI ============
  {
    id: 'add-teacher',
    keywords: ['oqituvchi', "o'qituvchi", 'teacher', 'ustoz', 'muallim', 'pedagogg', 'yangi oqituvchi'],
    question: "O'qituvchi qanday qo'shiladi?",
    answer: "O'qituvchilar bo'limiga o'ting va \"+\" tugmasini bosing. Ism, familiya va fan(lar)ini tanlang. Menga ham \"Yangi o'qituvchi: Aliyev Vali\" deb yozsangiz, men o'zim qo'shaman. Ko'p o'qituvchi kerak bo'lsa \"30 ta o'qituvchi qo'sh\" deb ayting.",
    category: 'usage',
    ru: {
      question: "Как добавить учителя?",
      answer: "Перейдите в раздел «Учителя» и нажмите кнопку «+». Введите имя, фамилию и выберите предмет(ы). Если вы напишете мне «Новый учитель: Алиев Вали», я добавлю его сам. Если нужно много учителей, скажите «Добавь 30 учителей».",
      keywords: ["учитель", "добавить учителя", "новый учитель", "педагог", "как добавить учителя", "преподаватель", "добавь учителя"],
    },
    en: {
      question: "How do I add a teacher?",
      answer: "Go to the Teachers section and click the \"+\" button. Enter the first name and last name and select the subject(s). If you write to me \"New teacher: Aliyev Vali\", I will add them myself. If you need many teachers, say \"Add 30 teachers\".",
      keywords: ["teacher", "add teacher", "new teacher", "create teacher", "how do I add a teacher", "add teachers", "instructor"],
    },
  },
  // ============ FAN ============
  {
    id: 'add-subject',
    keywords: ['fan', 'predmet', 'subject', 'yangi fan', 'fan qoshish', "fan qo'shish"],
    question: "Fan (predmet) qanday qo'shiladi?",
    answer: "Fanlar bo'limiga o'ting va \"+\" tugmasini bosing. Fan nomini kiriting (masalan \"Matematika\"). Menga \"Matematika fani qo'sh\" deb ham yozishingiz mumkin. Standart fanlar kerak bo'lsa \"17 ta fan qo'sh\" deng — asosiy maktab fanlari avtomatik qo'shiladi.",
    category: 'usage',
    ru: {
      question: "Как добавить предмет?",
      answer: "Перейдите в раздел «Предметы» и нажмите кнопку «+». Введите название предмета (например, «Математика»). Вы также можете написать мне «Добавь предмет Математика». Если нужны стандартные предметы, скажите «Добавь 17 предметов» — основные школьные предметы будут добавлены автоматически.",
      keywords: ["предмет", "добавить предмет", "новый предмет", "как добавить предмет", "дисциплина", "добавь предмет"],
    },
    en: {
      question: "How do I add a subject?",
      answer: "Go to the Subjects section and click the \"+\" button. Enter the subject name (for example \"Mathematics\"). You can also write to me \"Add subject Mathematics\". If you need the standard subjects, say \"Add 17 subjects\" — the main school subjects will be added automatically.",
      keywords: ["subject", "add subject", "new subject", "create subject", "how do I add a subject", "add subjects"],
    },
  },
  // ============ XONA ============
  {
    id: 'add-room',
    keywords: ['xona', 'kabinet', 'room', 'auditoriya', 'yangi xona', 'xona qoshish'],
    question: "Xona (kabinet) qanday qo'shiladi?",
    answer: "Xonalar bo'limiga o'ting va \"+\" tugmasini bosing. Xona nomini/raqamini kiriting (masalan \"101\"). Menga \"101 xona qo'sh\" deb yozing. Ko'p xona kerak bo'lsa \"30 ta xona qo'sh\" deng.",
    category: 'usage',
    ru: {
      question: "Как добавить кабинет?",
      answer: "Перейдите в раздел «Кабинеты» и нажмите кнопку «+». Введите название/номер кабинета (например, «101»). Напишите мне «Добавь кабинет 101». Если нужно много кабинетов, скажите «Добавь 30 кабинетов».",
      keywords: ["кабинет", "добавить кабинет", "новый кабинет", "аудитория", "как добавить кабинет", "добавь кабинет"],
    },
    en: {
      question: "How do I add a room?",
      answer: "Go to the Rooms section and click the \"+\" button. Enter the room name/number (for example \"101\"). Write to me \"Add room 101\". If you need many rooms, say \"Add 30 rooms\".",
      keywords: ["room", "add room", "new room", "classroom", "how do I add a room", "add rooms"],
    },
  },
  // ============ DARS (TAQSIMOT) ============
  {
    id: 'add-lesson',
    keywords: ['dars', 'taqsimot', 'lesson', 'soat', 'haftalik', 'dars qoshish', "dars qo'shish", 'urok'],
    question: "Dars (taqsimot) qanday qo'shiladi?",
    answer: "Darslar (Taqsimot) bo'limiga o'ting va \"+\" tugmasini bosing. Fan, sinf(lar), o'qituvchi va haftalik soatni tanlang. Masalan: \"5-A sinfga Matematikadan 4 soat dars qo'sh, o'qituvchi Aliyev\". Bu o'quv rejaning asosiy bandi — jadval aynan shu darslar asosida tuziladi.",
    category: 'usage',
    ru: {
      question: "Как добавить урок (распределение)?",
      answer: "Перейдите в раздел «Уроки» (Распределение) и нажмите кнопку «+». Выберите предмет, класс(ы), учителя и количество часов в неделю. Например: «Добавь урок математики для 5-А, 4 часа в неделю, учитель Алиев». Это основной пункт учебного плана — расписание составляется именно на основе этих уроков.",
      keywords: ["урок", "распределение", "добавить урок", "часы", "часов в неделю", "нагрузка", "добавь урок", "как добавить урок"],
    },
    en: {
      question: "How do I add a lesson (distribution)?",
      answer: "Go to the Lessons (Distribution) section and click the \"+\" button. Select the subject, class(es), teacher and weekly hours. For example: \"Add 4 hours of Mathematics lessons to class 5-A, teacher Aliyev\". This is the main item of the curriculum — the timetable is built exactly from these lessons.",
      keywords: ["lesson", "distribution", "add lesson", "hours", "weekly hours", "workload", "assign lesson", "how do I add a lesson"],
    },
  },
  // ============ JADVAL TUZISH ============
  {
    id: 'generate-timetable',
    keywords: ['jadval', 'tuzish', 'generate', 'avtomatik', 'yaratish', 'raspisaniye', 'schedule'],
    question: "Jadval qanday tuziladi?",
    answer: "Avval barcha sinflar, fanlar, o'qituvchilar va darslarni kiritib bo'ling. Keyin menga \"jadval tuz\" deb yozing yoki Taqsimot sahifasidagi \"Avtomatik\" tugmasini bosing. Algoritm bir necha urinish qilib eng yaxshi variantni tanlaydi. Natijada barcha darslar ish kunlari va soatlarga taqsimlanadi.",
    category: 'schedule',
    ru: {
      question: "Как составить расписание?",
      answer: "Сначала введите все классы, предметы, учителей и уроки. Затем напишите мне «Составь расписание» или нажмите кнопку «Автоматически» на странице «Распределение». Алгоритм делает несколько попыток и выбирает лучший вариант. В результате все уроки распределяются по рабочим дням и часам.",
      keywords: ["расписание", "составить расписание", "создать расписание", "автоматически", "как составить расписание", "составь расписание", "сгенерировать расписание"],
    },
    en: {
      question: "How do I generate the timetable?",
      answer: "First enter all classes, subjects, teachers and lessons. Then write to me \"Generate the timetable\" or click the \"Automatic\" button on the Distribution page. The algorithm makes several attempts and chooses the best variant. As a result, all lessons are distributed across working days and hours.",
      keywords: ["timetable", "schedule", "generate timetable", "create timetable", "automatic", "how do I generate the timetable", "generate schedule"],
    },
  },
  // ============ JOYLASHMAGAN DARSLAR ============
  {
    id: 'unplaced-lessons',
    keywords: ['joylashmagan', 'joylashmadi', 'qoldi', 'unplaced', 'tushib qoldi', 'joylanmadi', 'sig\'may'],
    question: "Nega ba'zi darslar joylashmay qoldi?",
    answer: "Darslar joylashmasligi bir necha sababdan bo'ladi:\n1. O'qituvchining haftalik norma yoki kunlik sig'imi yetmaydi — normani oshiring.\n2. Ish kunlari kam (5 kun bo'lsa 6 ga o'tkazib ko'ring).\n3. O'qituvchi soni yetarli emas — yangi o'qituvchi qo'shing.\n4. Metodik kunlar yoki availability cheklovlari juda ko'p.\n\n\"Nega joylashmadi?\" deb so'rang — men aniq sababni aytaman.",
    category: 'troubleshoot',
    ru: {
      question: "Почему некоторые уроки не разместились?",
      answer: "Уроки могут не разместиться по нескольким причинам:\n1. Учителю не хватает недельной нормы или дневной вместимости — увеличьте норму.\n2. Мало рабочих дней (если их 5, попробуйте перейти на 6).\n3. Учителей недостаточно — добавьте нового учителя.\n4. Слишком много методических дней или ограничений доступности.\n\nСпросите «Почему не разместились?» — я назову точную причину.",
      keywords: ["не разместились", "не разместился", "неразмещённые", "не поместились", "не влезли", "почему не разместились", "не хватает мест"],
    },
    en: {
      question: "Why were some lessons not placed?",
      answer: "Lessons may not be placed for several reasons:\n1. The teacher's weekly norm or daily capacity is not enough — increase the norm.\n2. There are too few working days (if there are 5, try switching to 6).\n3. There are not enough teachers — add a new teacher.\n4. There are too many methodical days or availability restrictions.\n\nAsk \"Why weren't they placed?\" — I will tell you the exact reason.",
      keywords: ["unplaced", "not placed", "left out", "didn't fit", "why not placed", "why weren't lessons placed", "unplaced lessons"],
    },
  },
  // ============ JADVAL YAXSHILASH ============
  {
    id: 'improve-timetable',
    keywords: ['yaxshilash', 'optimize', 'oyna', 'bo\'shliq', 'gap', 'darcha', 'oynalar'],
    question: "Tuzilgan jadvalni qanday yaxshilash mumkin?",
    answer: "\"Yaxshila\" deb yozing yoki Taqsimot sahifasida \"Yaxshilash\" tugmasini bosing. Bu o'qituvchi va sinf oynalarini (bo'shliqlarini) kamaytiradi. Bir necha marta takrorlash mumkin — har safar biroz yaxshilanadi.",
    category: 'schedule',
    ru: {
      question: "Как улучшить составленное расписание?",
      answer: "Напишите «Улучши» или нажмите кнопку «Улучшить» на странице «Распределение». Это уменьшает окна (пропуски) у учителей и классов. Можно повторять несколько раз — каждый раз результат немного улучшается.",
      keywords: ["улучшить", "оптимизировать", "окна", "окна учителей", "пропуски", "как улучшить расписание", "улучши"],
    },
    en: {
      question: "How can I improve the generated timetable?",
      answer: "Write \"Improve\" or click the \"Improve\" button on the Distribution page. This reduces the gaps for teachers and classes. You can repeat it several times — each time it gets a little better.",
      keywords: ["improve", "optimize", "gaps", "teacher gaps", "how to improve the timetable", "improve timetable", "reduce gaps"],
    },
  },
  // ============ EKSPORT ============
  {
    id: 'export',
    keywords: ['eksport', 'yuklab olish', 'excel', 'pdf', 'word', 'png', 'csv', 'chiqarish', 'download', 'fayl'],
    question: "Jadvalni qanday eksport qilish mumkin?",
    answer: "\"Excelga eksport qil\" deb yozing. 5 ta format bor: Excel (.xlsx), PDF, Word (.docx), PNG (rasm), CSV. Masalan: \"PDF ga eksport qil\" yoki \"PNG rasm qil\". Eksport bo'limidan ham tanlash mumkin.",
    category: 'usage',
    ru: {
      question: "Как экспортировать расписание?",
      answer: "Напишите «Экспортируй в Excel». Доступно 5 форматов: Excel (.xlsx), PDF, Word (.docx), PNG (изображение), CSV. Например: «Экспортируй в PDF» или «Сделай PNG-картинку». Формат также можно выбрать в разделе «Экспорт».",
      keywords: ["экспорт", "экспортировать", "скачать расписание", "excel", "pdf", "word", "png", "csv", "выгрузить"],
    },
    en: {
      question: "How do I export the timetable?",
      answer: "Type \"Export to Excel\". There are 5 formats: Excel (.xlsx), PDF, Word (.docx), PNG (image), CSV. For example: \"Export to PDF\" or \"Make a PNG image\". You can also choose a format in the \"Export\" section.",
      keywords: ["export", "how to export", "export timetable", "download", "excel", "pdf", "word", "png", "csv"],
    },
  },
  // ============ SAQLASH / OCHISH ============
  {
    id: 'save-open',
    keywords: ['saqlash', 'saqla', 'ochish', 'yuklash', 'fayl', 'loyiha', 'jadval fayl'],
    question: "Loyihani qanday saqlash va ochish mumkin?",
    answer: "\"Saqla\" deb yozing — loyiha .jadval fayliga saqlanadi. \"Och\" deb yozsangiz — avval saqlangan faylni ochadi. Dastur avtomatik backup ham yaratadi. \"Yangi loyiha\" deb boshlang — eskisi avtomatik saqlanadi.",
    category: 'usage',
    ru: {
      question: "Как сохранить и открыть проект?",
      answer: "Напишите «Сохрани» — проект будет сохранён в файл .jadval. Если напишете «Открой» — откроется ранее сохранённый файл. Программа также автоматически создаёт резервную копию. Начните с команды «Новый проект» — предыдущий проект сохранится автоматически.",
      keywords: ["сохранить", "сохрани", "открыть", "открой", "загрузить проект", "как сохранить", "файл .jadval"],
    },
    en: {
      question: "How do I save and open a project?",
      answer: "Type \"Save\" — the project is saved to a .jadval file. If you type \"Open\", it opens a previously saved file. The program also creates a backup automatically. Start with \"New project\" — the previous one is saved automatically.",
      keywords: ["save", "save project", "open", "open project", "load", "how to save", ".jadval file"],
    },
  },
  // ============ WEEKLYMAX (HAFTALIK NORMA) ============
  {
    id: 'weekly-max',
    keywords: ['weeklymax', 'haftalik', 'norma', 'maksimal', 'soat norma', 'haftalik norma'],
    question: "weeklyMax (haftalik norma) nima?",
    answer: "weeklyMax — o'qituvchining haftada maksimal qancha soat dars o'qitishi mumkinligini belgilaydi. Masalan, weeklyMax=24 bo'lsa — haftada 24 soatdan ko'p dars joylashtirilmaydi. Bu o'qituvchining yuklamasini tartibga solishda muhim. O'qituvchi sahifasidan yoki menga \"Aliyev normasi 20 soat\" deb yozib o'zgartirish mumkin.",
    category: 'concept',
    ru: {
      question: "Что такое weeklyMax (недельная норма)?",
      answer: "weeklyMax — определяет, какое максимальное количество часов в неделю может вести учитель. Например, если weeklyMax=24, то на неделю не будет назначено более 24 часов занятий. Это важно для регулирования нагрузки учителя. Изменить можно на странице «Учителя» или написав мне: «Норма Алиева 20 часов».",
      keywords: ["weeklymax", "недельная норма", "норма часов", "максимум часов", "недельный лимит", "нагрузка учителя"],
    },
    en: {
      question: "What is weeklyMax (weekly limit)?",
      answer: "weeklyMax — sets the maximum number of hours per week a teacher can teach. For example, if weeklyMax=24, no more than 24 hours of lessons per week will be scheduled. This is important for managing a teacher's workload. You can change it on the \"Teachers\" page or by telling me: \"Aliyev's limit is 20 hours\".",
      keywords: ["weeklymax", "weekly limit", "hour limit", "maximum hours", "teacher workload", "weekly norm"],
    },
  },
  // ============ AVAILABILITY GRID ============
  {
    id: 'availability',
    keywords: ['availability', 'ish vaqti', 'band', 'dam', 'kun', 'dars bermaydi', 'imkoniyat'],
    question: "Availability grid (ish vaqti jadvali) nima?",
    answer: "Har o'qituvchi va sinfning qaysi kun, qaysi soatda ishlashi mumkinligini belgilash. Yashil katak = ishlaydi, qizil = dam. Masalan: \"Aliyev dushanba kuni dars bermaydi\" deb yozing. O'qituvchilar sahifasida katakchalarni bosib ham sozlash mumkin.",
    category: 'concept',
    ru: {
      question: "Что такое Availability grid (сетка рабочего времени)?",
      answer: "Это настройка того, в какие дни и в какие часы может работать каждый учитель и класс. Зелёная клетка = работает, красная = выходной. Например, напишите: «Алиев не работает в понедельник». Настроить можно и на странице «Учителя», нажимая на клетки.",
      keywords: ["availability", "рабочее время", "сетка рабочего времени", "сетка доступности", "выходной день", "график работы", "доступность"],
    },
    en: {
      question: "What is the Availability grid (working-hours grid)?",
      answer: "It sets on which days and at which hours each teacher and class can work. Green cell = works, red = day off. For example, type: \"Aliyev doesn't work on Monday\". You can also set it up on the \"Teachers\" page by clicking the cells.",
      keywords: ["availability", "availability grid", "working hours", "working-hours grid", "busy", "day off", "teacher availability"],
    },
  },
  // ============ VALIDATOR ============
  {
    id: 'validator',
    keywords: ['tekshirish', 'validator', 'validate', 'tayyor', 'tayyormi', 'loyiha tekshirish'],
    question: "Validator nima tekshiradi?",
    answer: "Validator loyihani jadval tuzishdan oldin tekshiradi: o'qituvchilar yetarlimi, soatlar sig'adimi, cheklovlar bir-biriga zidmi. \"Tekshir\" deb yozing — men loyihangizni tahlil qilaman va muammolarni ko'rsataman. Xatolar bo'lsa, jadval tuzish qiyin yoki imkonsiz bo'lishi haqida ogohlantiraman.",
    category: 'concept',
    ru: {
      question: "Что проверяет валидатор?",
      answer: "Валидатор проверяет проект перед составлением расписания: достаточно ли учителей, хватает ли часов, не противоречат ли друг другу ограничения. Напишите «Проверь» — я проанализирую ваш проект и покажу проблемы. Если есть ошибки, я предупрежу, что составить расписание будет трудно или невозможно.",
      keywords: ["проверка", "валидатор", "проверить проект", "проверь", "готов ли проект", "валидация"],
    },
    en: {
      question: "What does the validator check?",
      answer: "The validator checks the project before generating the timetable: whether there are enough teachers, whether the hours fit, whether constraints contradict each other. Type \"Check\" — I will analyze your project and show the problems. If there are errors, I will warn you that generating the timetable may be difficult or impossible.",
      keywords: ["validator", "validate", "check project", "check", "is the project ready", "validation"],
    },
  },
  // ============ KONFLIKTLAR ============
  {
    id: 'conflicts',
    keywords: ['konflikt', "to'qnashuv", 'toqnashuv', 'ziddiyat', 'bir vaqtda', 'clash'],
    question: "Konflikt (to'qnashuv) nima?",
    answer: "Konflikt — bir o'qituvchi yoki sinf bir vaqtda ikki joyda dars berishi/o'qishi. Bu qat'iy xato va bo'lmasligi kerak. \"Konfliktlar bormi?\" deb so'rang — men tekshirib aytaman. Konfliktlar bo'limi barcha to'qnashuvlarni ko'rsatadi. Jadval qayta tuzilsa yoki qo'lda tuzatilsa hal bo'ladi.",
    category: 'concept',
    ru: {
      question: "Что такое конфликт?",
      answer: "Конфликт — когда один учитель или класс ведёт/учится одновременно в двух местах. Это жёсткая ошибка, и её быть не должно. Спросите «Есть ли конфликты?» — я проверю и отвечу. Раздел «Конфликты» показывает все пересечения. Они устраняются, если пересоставить расписание или исправить его вручную.",
      keywords: ["конфликт", "конфликты", "пересечение", "накладка", "есть ли конфликты", "одновременно"],
    },
    en: {
      question: "What is a conflict?",
      answer: "A conflict is when one teacher or class teaches/studies in two places at the same time. This is a hard error and must not happen. Ask \"Are there any conflicts?\" — I will check and tell you. The \"Conflicts\" section shows all clashes. They are resolved when the timetable is regenerated or fixed manually.",
      keywords: ["conflict", "conflicts", "clash", "overlap", "are there conflicts", "double booking"],
    },
  },
  // ============ ALMASHTIRISH ============
  {
    id: 'substitution',
    keywords: ['almashtirish', "o'rinbosar", 'kelmadi', 'kasal', 'substitute', 'zamena'],
    question: "O'qituvchi kelmasa nima qilish kerak?",
    answer: "\"Aliyev kelmadi dushanba, kim almashtiradi?\" deb yozing. Men shu kungi bo'sh va fanni o'qitadigan o'qituvchilarni topib tavsiya qilaman. Almashtirish bo'limida ham batafsil ko'rish mumkin.",
    category: 'usage',
    ru: {
      question: "Что делать, если учитель не пришёл?",
      answer: "Напишите: «Алиев не пришёл в понедельник, кто заменит?». Я найду и порекомендую учителей, которые в этот день свободны и ведут этот предмет. Подробнее можно посмотреть и в разделе «Замена».",
      keywords: ["замена", "заменить", "не пришёл", "заболел", "подмена", "кто заменит"],
    },
    en: {
      question: "What should I do if a teacher is absent?",
      answer: "Type: \"Aliyev is absent on Monday, who will substitute?\". I will find and recommend teachers who are free that day and teach the subject. You can also see the details in the \"Substitution\" section.",
      keywords: ["substitution", "substitute", "absent", "sick", "replace teacher", "who will cover"],
    },
  },
  // ============ NAVBAT (SHIFT) ============
  {
    id: 'shift',
    keywords: ['navbat', 'smena', 'shift', '1-navbat', '2-navbat', 'birinchi navbat'],
    question: "Navbatlar (shift) qanday ishlaydi?",
    answer: "JadvalPro bir nechta navbatni qo'llab-quvvatlaydi. Maktab sozlamalarida navbatlar sonini belgilang, har sinfga navbat biriktiring. 1-navbat odatda ertalab, 2-navbat kundan keyin o'qiydi. Sinflar bo'limida har sinfning navbatini o'zgartirish mumkin.",
    category: 'concept',
    ru: {
      question: "Как работают смены?",
      answer: "JadvalPro поддерживает несколько смен. В настройках школы задайте количество смен и назначьте каждому классу смену. 1-я смена обычно учится утром, 2-я смена — после обеда. В разделе «Классы» можно изменить смену каждого класса.",
      keywords: ["смена", "смены", "первая смена", "вторая смена", "1-я смена", "2-я смена"],
    },
    en: {
      question: "How do shifts work?",
      answer: "JadvalPro supports multiple shifts. In the school settings, set the number of shifts and assign a shift to each class. The 1st shift usually studies in the morning, the 2nd shift in the afternoon. In the \"Classes\" section you can change each class's shift.",
      keywords: ["shift", "shifts", "first shift", "second shift", "1st shift", "2nd shift"],
    },
  },
  // ============ METODIK KUN ============
  {
    id: 'methodical-day',
    keywords: ['metodik', 'metodicheskiy', 'dam kun', 'metodik kun'],
    question: "Metodik kun nima?",
    answer: "Metodik kun — o'qituvchi dars bermay, tayyorgarlik va malaka oshirish bilan shug'ullanadigan kun. Bu kunlarda algoritm o'qituvchiga dars joylashmaydi. Bir nechta metodik kun tanlash mumkin. O'qituvchi sahifasida yoki menga \"Aliyev metodik kunlar — chorshanba, juma\" deb belgilang.",
    category: 'concept',
    ru: {
      question: "Что такое методический день?",
      answer: "Методический день — день, когда учитель не ведёт уроки, а занимается подготовкой и повышением квалификации. В такие дни алгоритм не ставит учителю уроки. Можно выбрать несколько методических дней. Задайте их на странице учителя или напишите мне: «Алиев методические дни — среда, пятница».",
      keywords: ["методический день", "методдень", "методические дни", "выходной учителя", "день без уроков"],
    },
    en: {
      question: "What is a methodical day?",
      answer: "A methodical day is a day when a teacher does not teach lessons and instead works on preparation and professional development. On these days the algorithm does not schedule lessons for the teacher. You can choose several methodical days. Set them on the teacher's page or tell me: \"Aliyev methodical days — Wednesday, Friday\".",
      keywords: ["methodical day", "methodical days", "teacher day off", "no lessons day", "day off"],
    },
  },
  // ============ CLOUD SYNC ============
  {
    id: 'cloud-sync',
    keywords: ['bulut', 'cloud', 'sinxronizatsiya', 'sync', 'onlayn', 'server', 'saqlash bulut'],
    question: "Bulut sinxronizatsiya qanday ishlaydi?",
    answer: "JadvalPro ma'lumotlarni bulutga saqlab, boshqa qurilmalardan ham foydalanish imkonini beradi. Sozlamalarda bulut hisobingizni ulang. Loyiha avtomatik sinxronizatsiya bo'ladi — boshqa kompyuter yoki telefondan ham ochish mumkin.",
    category: 'feature',
    ru: {
      question: "Как работает облачная синхронизация?",
      answer: "JadvalPro сохраняет данные в облаке, чтобы ими можно было пользоваться и с других устройств. Подключите свой облачный аккаунт в разделе «Настройки». Проект синхронизируется автоматически — его можно открыть и на другом компьютере или телефоне.",
      keywords: ["облако", "облачная синхронизация", "синхронизация", "онлайн", "сервер", "сохранение в облако", "облачный аккаунт"],
    },
    en: {
      question: "How does cloud sync work?",
      answer: "JadvalPro saves your data to the cloud so you can use it from other devices too. Connect your cloud account in Settings. The project syncs automatically — you can open it on another computer or phone as well.",
      keywords: ["cloud", "cloud sync", "sync", "synchronization", "online", "server", "save to cloud"],
    },
  },
  // ============ TEMPLATE ============
  {
    id: 'templates',
    keywords: ['shablon', 'template', 'namuna', 'demo', 'tayyor', 'misol'],
    question: "Tayyor namuna (demo) ma'lumotlar bormi?",
    answer: "Ha! \"Namuna yukla\" yoki \"demo\" deb yozing — tayyor maktab ma'lumotlari (sinflar, fanlar, o'qituvchilar, darslar) yuklanadi. Bu dasturni sinab ko'rish uchun juda qulay. O'z maktabingizni kiritishdan oldin demo bilan mashq qiling.",
    category: 'usage',
    ru: {
      question: "Есть ли готовые примеры данных (демо)?",
      answer: "Да! Напишите «Загрузи пример» или «демо» — загрузятся готовые данные школы (классы, предметы, учителя, уроки). Это очень удобно, чтобы попробовать программу. Прежде чем вводить данные своей школы, потренируйтесь на демо.",
      keywords: ["шаблон", "пример", "образец", "демо", "готовые данные", "тестовые данные"],
    },
    en: {
      question: "Is there ready-made sample (demo) data?",
      answer: "Yes! Type \"Load sample\" or \"demo\" — ready-made school data (classes, subjects, teachers, lessons) will be loaded. This is very handy for trying out the program. Practice with the demo before entering your own school.",
      keywords: ["template", "sample", "sample data", "demo", "example", "ready-made data"],
    },
  },
  // ============ ADMIN / FOYDALANUVCHILAR ============
  {
    id: 'accounts',
    keywords: ['hisob', 'foydalanuvchi', 'login', 'parol', 'admin', 'zavuch', "o'qituvchi hisob"],
    question: "Hisoblar (admin, zavuch) qanday sozlanadi?",
    answer: "JadvalPro 4 ta rolni qo'llab-quvvatlaydi: Admin (to'liq huquq), Zavuch (jadval tuzish), O'qituvchi (faqat o'z jadvalini ko'rish) va O'quvchi. Sozlamalar bo'limidan yangi foydalanuvchilar qo'shish va rollarini belgilash mumkin. Har kim o'z login va paroli bilan kiradi.",
    category: 'feature',
    ru: {
      question: "Как настроить аккаунты (админ, завуч)?",
      answer: "JadvalPro поддерживает 4 роли: Админ (полные права), Завуч (составление расписания), Учитель (только просмотр своего расписания) и Ученик. В разделе «Настройки» можно добавлять новых пользователей и назначать им роли. Каждый входит со своим логином и паролем.",
      keywords: ["аккаунт", "пользователь", "логин", "пароль", "админ", "завуч", "аккаунт учителя"],
    },
    en: {
      question: "How do I set up accounts (admin, vice principal)?",
      answer: "JadvalPro supports 4 roles: Admin (full rights), Vice Principal (building the timetable), Teacher (view own timetable only) and Student. In Settings you can add new users and assign their roles. Everyone logs in with their own username and password.",
      keywords: ["account", "user", "login", "password", "admin", "vice principal", "teacher account"],
    },
  },
  // ============ KUNLIK SIG'IM ============
  {
    id: 'daily-capacity',
    keywords: ['kunlik', 'sigim', "sig'im", 'dailycapacity', 'kuniga', 'maksimal dars'],
    question: "Kunlik sig'im (dailyCapacity) nima?",
    answer: "Kunlik sig'im — o'qituvchining bitta kunda maksimal nechta dars o'tishi mumkinligini belgilaydi. Masalan, dailyCapacity=6 bo'lsa — bir kunda 6 darsdan ko'p joylashtirilmaydi. O'qituvchi sahifasidan yoki menga \"Aliyev kuniga 7 dars\" deb yozib o'zgartirish mumkin.",
    category: 'concept',
    ru: {
      question: "Что такое дневная норма (dailyCapacity)?",
      answer: "Дневная норма определяет, какое максимальное число уроков учитель может провести за один день. Например, если dailyCapacity=6, в один день не будет поставлено больше 6 уроков. Изменить её можно на странице учителя или написав мне: «Алиев 7 уроков в день».",
      keywords: ["дневная норма", "дневная ёмкость", "дневной лимит", "уроков в день", "максимум уроков", "dailyCapacity"],
    },
    en: {
      question: "What is daily capacity (dailyCapacity)?",
      answer: "Daily capacity sets the maximum number of lessons a teacher can teach in a single day. For example, if dailyCapacity=6, no more than 6 lessons will be scheduled in one day. You can change it on the teacher's page or by telling me: \"Aliyev 7 lessons per day\".",
      keywords: ["daily capacity", "daily limit", "dailyCapacity", "lessons per day", "max lessons", "maximum lessons per day"],
    },
  },
  // ============ BO'LIMLAR ============
  {
    id: 'navigate-panels',
    keywords: ["bo'lim", 'panel', 'sahifa', 'navigatsiya', "o'tish", 'ochish', 'qayerda'],
    question: "Dasturning bo'limlari qayerda?",
    answer: "Chap menyuda barcha bo'limlar bor: Bosh sahifa, Maktab, Sinflar, Fanlar, Xonalar, O'qituvchilar, Darslar, Taqsimot (jadval), Ko'rinishlar, Konfliktlar, Almashtirish, Hisobotlar, Eksport, Sozlamalar. Menga \"fanlar bo'limini och\" deb yozsangiz — tezda o'tkazaman.",
    category: 'usage',
    ru: {
      question: "Где находятся разделы программы?",
      answer: "В левом меню находятся все разделы: Главная, Школа, Классы, Предметы, Кабинеты, Учителя, Уроки, Распределение (расписание), Виды расписания, Конфликты, Замена, Отчёты, Экспорт, Настройки. Если напишете мне «Открой раздел Предметы» — я быстро переведу вас туда.",
      keywords: ["раздел", "разделы", "панель", "перейти", "открыть", "где находится", "меню"],
    },
    en: {
      question: "Where are the program's sections?",
      answer: "All sections are in the left menu: Home, School, Classes, Subjects, Rooms, Teachers, Lessons, Distribution (timetable), Timetable views, Conflicts, Substitution, Reports, Export, Settings. If you tell me \"Open the Subjects section\", I will take you there quickly.",
      keywords: ["section", "panel", "navigation", "go to", "open", "where is", "menu"],
    },
  },
  // ============ JUFT DARS ============
  {
    id: 'consecutive',
    keywords: ['juft', 'ketma-ket', 'consecutive', 'para', '2 soat', 'ikki soat', 'uzluksiz'],
    question: "Juft (ketma-ket) darslar qanday belgilanadi?",
    answer: "Dars qo'shayotganda \"Juft dars\" belgilasangiz — bu fan bitta kunda ketma-ket 2 soat bo'lib joylashtiriladi (masalan 3-4 soat). Laboratoriya, jismoniy tarbiya kabi fanlar uchun kerak. Darslar sahifasida tahrirlash orqali yoqish mumkin.",
    category: 'concept',
    ru: {
      question: "Как задать сдвоенные (подряд идущие) уроки?",
      answer: "Если при добавлении урока отметить «Сдвоенный урок», этот предмет будет ставиться в один день подряд по 2 урока (например, 3-й и 4-й). Это нужно для таких предметов, как лабораторные работы и физкультура. Включить это можно, отредактировав урок в разделе «Уроки».",
      keywords: ["сдвоенный урок", "сдвоенные уроки", "спаренные уроки", "подряд", "два урока подряд", "2 часа подряд", "пара"],
    },
    en: {
      question: "How do I set up double (consecutive) lessons?",
      answer: "If you tick \"Double lesson\" when adding a lesson, this subject will be scheduled as 2 lessons in a row on the same day (for example, periods 3-4). This is needed for subjects such as laboratory work and physical education. You can turn it on by editing the lesson in the Lessons section.",
      keywords: ["double lesson", "double lessons", "consecutive", "back to back", "two lessons in a row", "2 hours in a row", "pair", "continuous"],
    },
  },
  // ============ QONGIIROQ JADVALI ============
  {
    id: 'bell-times',
    keywords: ["qo'ng'iroq", 'qongiroq', 'bell', 'vaqt', 'dars vaqti', 'tanaffus', 'peremen'],
    question: "Qo'ng'iroq jadvali qanday sozlanadi?",
    answer: "Maktab sozlamalarida dars davomiyligi (daqiqa) va tanaffus davomiyligini belgilang. Masalan: dars 45 daqiqa, tanaffus 10 daqiqa. Menga \"dars 40 daqiqa, tanaffus 15 daqiqa\" deb ham yozishingiz mumkin.",
    category: 'usage',
    ru: {
      question: "Как настроить расписание звонков?",
      answer: "В настройках школы задайте длительность урока (в минутах) и длительность перемены. Например: урок 45 минут, перемена 10 минут. Можно также написать мне: «урок 40 минут, перемена 15 минут».",
      keywords: ["звонок", "звонки", "расписание звонков", "время урока", "перемена", "длительность урока", "время занятий"],
    },
    en: {
      question: "How do I set up the bell schedule?",
      answer: "In the school settings, set the lesson duration (in minutes) and the break duration. For example: lesson 45 minutes, break 10 minutes. You can also tell me: \"lesson 40 minutes, break 15 minutes\".",
      keywords: ["bell", "bells", "bell schedule", "lesson time", "break", "lesson duration", "class time"],
    },
  },
  // ============ HISOBOTLAR ============
  {
    id: 'reports',
    keywords: ['hisobot', 'statistika', 'tahlil', 'report', 'sifat', 'natija'],
    question: "Hisobotlar bo'limi nima ko'rsatadi?",
    answer: "Hisobotlar bo'limi jadval sifatini tahlil qiladi: har o'qituvchining yuklamasi, sinf dars taqsimoti, kunlar bo'yicha balans, oynalar soni va boshqa ko'rsatkichlar. \"Jadval sifati\" deb so'rang — men qisqacha aytaman.",
    category: 'usage',
    ru: {
      question: "Что показывает раздел «Отчёты»?",
      answer: "Раздел «Отчёты» анализирует качество расписания: нагрузку каждого учителя, распределение уроков по классам, баланс по дням, количество окон и другие показатели. Спросите «Качество расписания» — я отвечу кратко.",
      keywords: ["отчёт", "отчет", "статистика", "анализ", "качество расписания", "результаты"],
    },
    en: {
      question: "What does the Reports section show?",
      answer: "The Reports section analyzes the quality of the timetable: each teacher's workload, the lesson distribution per class, the balance across days, the number of gaps and other indicators. Ask \"Timetable quality\" and I will give you a short summary.",
      keywords: ["report", "reports", "statistics", "analysis", "timetable quality", "results"],
    },
  },
  // ============ TUZATISH ============
  {
    id: 'how-to-fix',
    keywords: ['tuzatish', 'xato', 'muammo', 'hal', 'yechim', 'ishlamayapti', 'fix', 'error'],
    question: "Xato/muammoni qanday tuzatish kerak?",
    answer: "\"Qanday tuzatish kerak?\" deb yozing — men loyihangizni tahlil qilib, aniq maslahatlar beraman. Maslahatlar odatda: o'qituvchi normasi oshirish, yangi o'qituvchi/xona qo'shish, cheklovlarni yumshatish, yoki ish kunlari sonini o'zgartirish bo'ladi.",
    category: 'troubleshoot',
    ru: {
      question: "Как исправить ошибку или проблему?",
      answer: "Напишите «Как исправить?» — я проанализирую ваш проект и дам конкретные советы. Обычно это: увеличить норму учителя, добавить нового учителя или кабинет, смягчить ограничения либо изменить количество рабочих дней.",
      keywords: ["исправить", "как исправить", "ошибка", "проблема", "решение", "не работает", "что делать", "не получается"],
    },
    en: {
      question: "How do I fix an error or problem?",
      answer: "Type \"How do I fix it?\" — I will analyze your project and give specific advice. The advice is usually: increase a teacher's norm, add a new teacher or room, relax the constraints, or change the number of working days.",
      keywords: ["fix", "how to fix", "error", "problem", "solution", "not working", "what to do", "issue"],
    },
  },
  // ============ TIL O'ZGARTIRISH ============
  {
    id: 'language',
    keywords: ['til', 'ozbekcha', 'ruscha', 'inglizcha', 'language', 'uzbek', 'tilni'],
    question: "Dastur tilini qanday o'zgartirish mumkin?",
    answer: "Menga \"tilni ruscha qil\" yoki \"english\" deb yozing. Sozlamalar bo'limidan ham tanlash mumkin. 3 til qo'llab-quvvatlanadi: O'zbek (lotin), Rus, Ingliz.",
    category: 'usage',
    ru: {
      question: "Как изменить язык программы?",
      answer: "Напишите мне «Переключи язык на русский» или «English». Язык также можно выбрать в разделе «Настройки». Поддерживаются 3 языка: узбекский (латиница), русский, английский.",
      keywords: ["язык", "сменить язык", "изменить язык", "русский", "английский", "узбекский", "переключить язык"],
    },
    en: {
      question: "How do I change the program language?",
      answer: "Write to me \"Switch the language to Russian\" or \"English\". You can also choose it in the Settings section. 3 languages are supported: Uzbek (Latin), Russian, English.",
      keywords: ["language", "change language", "switch language", "set language", "russian", "english", "uzbek"],
    },
  },
  // ============ TEMA (RANGLAR) ============
  {
    id: 'theme',
    keywords: ["qorong'u", 'tema', 'rang', 'dark', 'light', 'mavzu', 'rejim'],
    question: "Rang mavzusini qanday o'zgartirish mumkin?",
    answer: "\"Qorong'u rejim\" yoki \"yorug' rejim\" deb yozing. Sozlamalar bo'limida turli ranglar mavjud. Dastur ko'z uchun qulay tungi va kunduzgi rejimlarni qo'llab-quvvatlaydi.",
    category: 'usage',
    ru: {
      question: "Как изменить цветовую тему?",
      answer: "Напишите «Включи тёмный режим» или «Включи светлый режим». В разделе «Настройки» доступны разные цвета. Программа поддерживает ночной и дневной режимы, удобные для глаз.",
      keywords: ["тёмная тема", "темный режим", "тема", "цвет", "светлая тема", "режим", "оформление"],
    },
    en: {
      question: "How do I change the color theme?",
      answer: "Type \"Turn on dark mode\" or \"Turn on light mode\". Various colors are available in the Settings section. The program supports night and day modes that are easy on the eyes.",
      keywords: ["dark mode", "dark", "light", "light mode", "theme", "color", "mode"],
    },
  },
  // ============ BO'SH O'QITUVCHI ============
  {
    id: 'free-teachers',
    keywords: ["bo'sh", 'bosh', 'free', 'band emas', 'kim bosh'],
    question: "Qaysi o'qituvchilar bo'sh ekanini qanday bilish mumkin?",
    answer: "\"Dushanba 3-darsda kim bo'sh?\" deb so'rang — men shu vaqtda dars bermay turgan barcha o'qituvchilarni ko'rsataman. Bu almashtirish yoki qo'shimcha dars tayinlash uchun foydali.",
    category: 'usage',
    ru: {
      question: "Как узнать, какие учителя свободны?",
      answer: "Спросите «Кто свободен в понедельник на 3-м уроке?» — я покажу всех учителей, которые в это время не ведут уроки. Это полезно для замены или назначения дополнительного урока.",
      keywords: ["свободен", "свободные", "кто свободен", "свободные учителя", "не заняты"],
    },
    en: {
      question: "How can I find out which teachers are free?",
      answer: "Ask \"Who is free on Monday during lesson 3?\" — I will show all the teachers who are not teaching at that time. This is useful for substitutions or assigning an extra lesson.",
      keywords: ["free", "free teachers", "who is free", "available", "not busy"],
    },
  },
  // ============ BACKUP ============
  {
    id: 'backup',
    keywords: ['backup', 'zaxira', 'rezerv', 'nusxa', 'himoya'],
    question: "Backup (zaxira nusxa) qanday yaratiladi?",
    answer: "\"Backup\" deb yozing — men hozirgi holatning zaxira nusxasini yarataman. Dastur muhim o'zgarishlardan oldin (yangi loyiha, jadval tuzish) avtomatik backup ham yaratadi. Zaxira nusxalar brauzer xotirasida saqlanadi.",
    category: 'usage',
    ru: {
      question: "Как создать резервную копию (backup)?",
      answer: "Напишите «Резервная копия» — я создам резервную копию текущего состояния. Программа также автоматически создаёт резервную копию перед важными изменениями (новый проект, составление расписания). Резервные копии хранятся в памяти браузера.",
      keywords: ["резервная копия", "бэкап", "бекап", "копия", "резерв"],
    },
    en: {
      question: "How do I create a backup?",
      answer: "Type \"Backup\" — I will create a backup copy of the current state. The program also creates a backup automatically before important changes (a new project, generating the timetable). Backups are stored in the browser's memory.",
      keywords: ["backup", "back up", "copy", "save a copy", "protection"],
    },
  },
  // ============ PARALLEL DARSLAR ============
  {
    id: 'grade-lessons',
    keywords: ['parallel', 'barcha', 'hammaga', 'butun sinf', 'parallelga'],
    question: "Barcha parallel sinflarga bir xil darsni qanday qo'shish mumkin?",
    answer: "\"Barcha 5-sinflarga matematikadan 4 soat qo'sh\" deb yozing. Dastur 5-A, 5-B, 5-V va barcha 5-sinflarga avtomatik dars yaratadi. Bu vaqtni juda tejaydi.",
    category: 'usage',
    ru: {
      question: "Как добавить один и тот же урок всем параллельным классам?",
      answer: "Напишите «Добавь всем 5 классам 4 часа математики». Программа автоматически создаст уроки для 5-А, 5-Б, 5-В и всех 5-х классов. Это очень экономит время.",
      keywords: ["параллель", "параллельные классы", "все классы", "всем классам", "весь параллельный"],
    },
    en: {
      question: "How do I add the same lesson to all parallel classes?",
      answer: "Type \"Add 4 hours of math to all 5-grade classes\". The program automatically creates the lesson for 5-A, 5-B, 5-V and all 5th-grade classes. This saves a lot of time.",
      keywords: ["parallel", "parallel classes", "all classes", "all grades", "whole grade"],
    },
  },
  // ============ UNDO / ORTGA ============
  {
    id: 'undo',
    keywords: ['orqaga', 'qaytarish', 'undo', 'bekor', 'ortga'],
    question: "Oxirgi amalni qanday bekor qilish mumkin?",
    answer: "\"Orqaga\" deb yozing — men oxirgi amalni bekor qilaman. Dastur har qadamni xotirada saqlaydi, shuning uchun bitta qadam orqaga qaytish mumkin.",
    category: 'usage',
    ru: {
      question: "Как отменить последнее действие?",
      answer: "Напишите «Назад» — я отменю последнее действие. Программа сохраняет каждый шаг в памяти, поэтому можно вернуться на один шаг назад.",
      keywords: ["назад", "отменить", "отмена", "вернуть", "откатить"],
    },
    en: {
      question: "How do I undo the last action?",
      answer: "Type \"Undo\" — I will cancel the last action. The program keeps every step in memory, so you can go back one step.",
      keywords: ["undo", "cancel", "revert", "go back", "rollback"],
    },
  },
  // ============ DASTUR HAQIDA ============
  {
    id: 'about-app',
    keywords: ['jadvalpro', 'dastur', 'nima', 'haqida', 'programma', 'ilova', 'about'],
    question: "JadvalPro nima?",
    answer: "JadvalPro — maktab dars jadvalini avtomatik tuzish dasturi. O'qituvchilar, sinflar, fanlar va darslarni kiritib, bir tugma bilan professional jadval olasiz. Offline ishlaydi (internet shart emas), barcha ma'lumotlar faqat sizning qurilmangizda saqlanadi.",
    category: 'general',
    ru: {
      question: "Что такое JadvalPro?",
      answer: "JadvalPro — программа для автоматического составления школьного расписания. Вы вводите учителей, классы, предметы и уроки и одной кнопкой получаете профессиональное расписание. Работает офлайн (интернет не нужен), все данные хранятся только на вашем устройстве.",
      keywords: ["jadvalpro", "программа", "приложение", "что такое", "о программе", "для чего", "что это"],
    },
    en: {
      question: "What is JadvalPro?",
      answer: "JadvalPro is a program for automatically building a school timetable. You enter teachers, classes, subjects and lessons, and get a professional timetable with one button. It works offline (no internet needed), and all data is stored only on your device.",
      keywords: ["jadvalpro", "app", "program", "what is", "about", "what does it do", "what is this"],
    },
  },
  // ============ QANDAY BOSHLASH ============
  {
    id: 'getting-started',
    keywords: ['boshlash', 'qanday', "boshla'moq", 'birinchi', 'qadam', 'start', 'boshlanish', 'nimadan boshlash'],
    question: "Nimadan boshlash kerak?",
    answer: "Tartib quyidagicha:\n1. Maktab ma'lumotlarini kiriting (nom, ish kunlari)\n2. Sinflar qo'shing (masalan \"1-dan 11-gacha A va B yarat\")\n3. Fanlar qo'shing (\"17 ta fan qo'sh\")\n4. O'qituvchilar qo'shing\n5. Darslar (taqsimot) kiriting — har sinf uchun qaysi fan, necha soat\n6. \"Jadval tuz\" buyrug'i bilan avtomatik jadval oling!\n\nSinab ko'rish uchun \"demo\" deb yozing — tayyor namuna yuklanadi.",
    category: 'general',
    ru: {
      question: "С чего начать?",
      answer: "Порядок такой:\n1. Введите данные школы (название, рабочие дни)\n2. Добавьте классы (например, «Добавь классы с 1-го по 11-й, А и Б»)\n3. Добавьте предметы («Добавь 17 предметов»)\n4. Добавьте учителей\n5. Введите уроки (распределение) — какой предмет и сколько часов у каждого класса\n6. Получите расписание автоматически командой «Составь расписание»!\n\nЧтобы попробовать, напишите «демо» — загрузится готовый пример.",
      keywords: ["начать", "с чего начать", "как начать", "первый шаг", "первые шаги", "порядок", "инструкция", "как пользоваться"],
    },
    en: {
      question: "Where should I start?",
      answer: "The order is as follows:\n1. Enter the school info (name, working days)\n2. Add classes (for example, \"Add classes 1 to 11, A and B\")\n3. Add subjects (\"Add 17 subjects\")\n4. Add teachers\n5. Enter lessons (distribution) — which subject and how many hours for each class\n6. Get the timetable automatically with the \"Generate the timetable\" command!\n\nTo try it out, type \"demo\" — a ready-made sample will be loaded.",
      keywords: ["start", "getting started", "how to start", "where to start", "first step", "first steps", "begin", "how to use"],
    },
  },
  // ============ ISH KUNLARI ============
  {
    id: 'work-days',
    keywords: ['ish kuni', 'ish kunlari', 'hafta', '5 kun', '6 kun', 'shanba', 'workdays'],
    question: "Ish kunlari sonini qanday o'zgartirish mumkin?",
    answer: "Maktab sozlamalarida \"Ish kunlari\" ni 5 yoki 6 qilib belgilang. 6 kun bo'lsa shanba ham kiritiladi. Ko'proq ish kuni = ko'proq dars joylashadi. Menga \"ish kunlari 6\" deb ham yozishingiz mumkin.",
    category: 'usage',
    ru: {
      question: "Как изменить количество рабочих дней?",
      answer: "В настройках школы установите «Рабочие дни» равными 5 или 6. Если 6 дней, добавляется и суббота. Больше рабочих дней — больше уроков помещается. Можно также написать мне «рабочие дни 6».",
      keywords: ["рабочие дни", "рабочих дней", "сколько дней", "неделя", "5 дней", "6 дней", "суббота"],
    },
    en: {
      question: "How do I change the number of working days?",
      answer: "In the school settings, set \"Working days\" to 5 or 6. If it is 6 days, Saturday is included too. More working days means more lessons fit in. You can also write \"working days 6\" to me.",
      keywords: ["working days", "work days", "days per week", "how many days", "5 days", "6 days", "saturday"],
    },
  },
  // ============ JADVAL TOZALASH ============
  {
    id: 'clear-timetable',
    keywords: ['tozalash', 'tozala', "o'chirish", 'jadval ochir', 'qayta', 'boshidan'],
    question: "Jadvalni qanday tozalash mumkin?",
    answer: "\"Jadvalni tozala\" deb yozing — oxirgi tuzilgan jadval o'chiriladi. Keyin qaytadan \"jadval tuz\" bilan yangi jadval tuzish mumkin. Darslar va ma'lumotlar saqlanib qoladi, faqat jadval (joylashtirilgan katak)lar tozalanadi.",
    category: 'usage',
    ru: {
      question: "Как очистить расписание?",
      answer: "Напишите «Очисти расписание» — последнее составленное расписание будет удалено. Затем можно снова составить новое командой «Составь расписание». Уроки и данные сохраняются, очищаются только ячейки расписания (размещённые уроки).",
      keywords: ["очистить", "очисти", "удалить расписание", "сбросить", "заново", "стереть расписание"],
    },
    en: {
      question: "How do I clear the timetable?",
      answer: "Type \"Clear the timetable\" — the most recently built timetable will be deleted. After that you can build a new one again with \"Generate the timetable\". Lessons and data are kept; only the timetable cells (placed lessons) are cleared.",
      keywords: ["clear", "clear timetable", "clear schedule", "delete timetable", "reset", "start over"],
    },
  },
  // ============ OVOZ BILAN BOSHQARISH ============
  {
    id: 'voice',
    keywords: ['ovoz', 'mikrofon', 'gapirish', 'aytish', 'voice', 'speech', 'gapirib'],
    question: "Ovoz bilan qanday boshqarish mumkin?",
    answer: "Mikrofon tugmasini bosing va buyruqni ayting. Masalan: \"Jadval tuz\" yoki \"Aliyev yuklamasi\". Brauzer ruxsat so'rasa \"Ruxsat berish\" ni bosing. O'zbek tili qo'llab-quvvatlanmasa — ruscha yoki inglizchada sinab ko'ring.",
    category: 'usage',
    ru: {
      question: "Как управлять голосом?",
      answer: "Нажмите кнопку микрофона и произнесите команду. Например: «Составь расписание» или «Нагрузка Алиева». Если браузер запросит разрешение, нажмите «Разрешить». Если узбекский язык не поддерживается — попробуйте по-русски или по-английски.",
      keywords: ["голос", "микрофон", "говорить", "сказать", "голосовое управление", "голосовая команда", "распознавание речи"],
    },
    en: {
      question: "How can I control the app by voice?",
      answer: "Press the microphone button and say a command. For example: \"Generate the timetable\" or \"Aliyev workload\". If the browser asks for permission, click \"Allow\". If Uzbek is not supported, try Russian or English.",
      keywords: ["voice", "microphone", "mic", "speak", "voice control", "voice command", "speech"],
    },
  },
  // ============ AI REJIMLAR ============
  {
    id: 'ai-modes',
    keywords: ['aqlli', 'offline', 'rejim', 'ai', 'sun\'iy', 'intellekt', 'api', 'kalit'],
    question: "AI rejimlar qanday ishlaydi?",
    answer: "Ikki rejim bor:\n1. Offline rejim (standart) — internet kerak emas, buyruqlarni o'zi tushunadi. Oddiy buyruqlar uchun yetarli.\n2. Aqlli rejim — API kalit kiritilganda yoqiladi. Erkin tabiiy tilda yozishingiz mumkin, AI har qanday so'rovni tushunadi. Groq bepul va juda tez (tavsiya). Sozlamalar tugmasidan API kalitni kiriting.",
    category: 'feature',
    ru: {
      question: "Как работают режимы ИИ?",
      answer: "Есть два режима:\n1. Офлайн-режим (по умолчанию) — интернет не нужен, команды понимаются самостоятельно. Достаточно для простых команд.\n2. Умный режим — включается, когда введён API-ключ. Можно писать свободным естественным языком, ИИ понимает любой запрос. Groq бесплатный и очень быстрый (рекомендуется). Введите API-ключ через кнопку «Настройки».",
      keywords: ["умный режим", "офлайн", "режим", "режимы", "ии", "искусственный интеллект", "api", "ключ"],
    },
    en: {
      question: "How do the AI modes work?",
      answer: "There are two modes:\n1. Offline mode (default) — no internet needed, it understands commands on its own. Enough for simple commands.\n2. Smart mode — turns on when an API key is entered. You can write in free natural language, and the AI understands any request. Groq is free and very fast (recommended). Enter the API key via the \"Settings\" button.",
      keywords: ["smart mode", "offline", "mode", "modes", "ai", "artificial intelligence", "api", "key"],
    },
  },
  // ============ BEPUL KALIT ============
  {
    id: 'free-api-key',
    keywords: ['bepul', 'groq', 'api kalit', 'kalitsiz', 'qanday olish', 'tekin'],
    question: "Bepul API kalit qanday olish mumkin?",
    answer: "Groq bepul va eng tez variant:\n1. console.groq.com/keys ga o'ting\n2. Google hisobingiz bilan kiring (karta kerak emas)\n3. \"Create API Key\" bosing\n4. Kalitni nusxalang (gsk_... bilan boshlanadi)\n5. Sozlamalarda \"Groq\" tanlang va kalitni joylashtiring\n\nBu kuniga minglab so'rov beradi, muddat yo'q.",
    category: 'feature',
    ru: {
      question: "Как получить бесплатный API-ключ?",
      answer: "Groq — бесплатный и самый быстрый вариант:\n1. Перейдите на console.groq.com/keys\n2. Войдите через аккаунт Google (карта не нужна)\n3. Нажмите «Create API Key»\n4. Скопируйте ключ (начинается с gsk_...)\n5. В «Настройки» выберите «Groq» и вставьте ключ\n\nЭто даёт тысячи запросов в день, без срока действия.",
      keywords: ["бесплатно", "groq", "api ключ", "без ключа", "как получить", "бесплатный ключ"],
    },
    en: {
      question: "How do I get a free API key?",
      answer: "Groq is the free and fastest option:\n1. Go to console.groq.com/keys\n2. Sign in with your Google account (no card needed)\n3. Click \"Create API Key\"\n4. Copy the key (it starts with gsk_...)\n5. In \"Settings\" choose \"Groq\" and paste the key\n\nIt gives thousands of requests per day, with no expiry.",
      keywords: ["free", "groq", "api key", "without key", "how to get", "free key"],
    },
  },
]

// ============================================================
// FUZZY MATCHING — bilimlar bazasidan mos yozuvni topish
// ============================================================

/** Oddiy Levenshtein distance */
function levDist(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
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

/** Normalizatsiya — kichik harf, o' → o, g' → g, kirill → lotin (ruscha so'rov ruscha kalit so'zlarga mos kelishi uchun) */
function norm(s: string): string {
  return latinize(s.toLowerCase()
    .replace(/[''`´ʼ]/g, "'")
    .replace(/o'/g, 'o').replace(/g'/g, 'g')
    .replace(/o`/g, 'o').replace(/g`/g, 'g'))
    .replace(/[.,!?;:«»""]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Savol va yordamchi so'zlar (norm() dan keyingi — lotin ko'rinishida): ular har qanday "qanday/как/how ..." savolda uchrab,
 *  yozuvni noto'g'ri tanlatadi. Qidiruvda ham, indeksda ham tashlanadi. */
const STOP_WORDS = new Set([
  'qanday', 'nima', 'nega', 'qayerda', 'qaysi', 'bilan', 'uchun', 'kerak', 'mumkin', 'bormi', 'boladi', 'qilish', 'qilinadi',
  'kak', 'chto', 'pochemu', 'gde', 'eto', 'est', 'esli', 'dlya', 'mozhno', 'nuzhno', 'yest', 'kakoy', 'kakie',
  'how', 'what', 'why', 'where', 'when', 'does', 'the', 'and', 'for', 'with', 'can', 'are', 'you', 'your', 'should', 'would', 'there',
  'is', 'do', 'to', 'of', 'in', 'on', 'my', 'me', 'it', 'be', 'if', 'or', 'an', 'as', 'at', 'by',
  'da', 'ni', 'ga', 'dan', 'va', 'ha', 'li', 'mi', 'bu', 'shu', 'ham', 'yoki', 'chi', 'ekan', 'na', 'ne', 'po', 'iz', 'za', 'ot',
])

export interface KBMatch {
  entry: KBEntry
  score: number
}

/** Yozuvning bitta tildagi ko'rinishi: shu tilning kalit so'zlari va savoli */
interface KBVariant { keywords: string[]; question: string }

function variantsOf(e: KBEntry): KBVariant[] {
  const v: KBVariant[] = [{ keywords: e.keywords, question: e.question }]
  if (e.ru) v.push({ keywords: e.ru.keywords, question: e.ru.question })
  if (e.en) v.push({ keywords: e.en.keywords, question: e.en.question })
  return v
}

/** Matnni so'zlarga ajratadi (lotinlashgan, belgilarsiz, savol/yordamchi so'zlarsiz) */
function tokensOf(s: string): string[] {
  return norm(s).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
}

/** Ikki so'z bir asosdan ekanmi: aynan teng, bir-birining boshi ("sinf" ↔ "sinflar", "klass" ↔ "klassov", "teacher" ↔ "teachers")
 *  yoki bitta harf xatosi (uzun so'zlarda) */
function sameStem(a: string, b: string): boolean {
  if (a === b) return true
  const min = Math.min(a.length, b.length)
  if (min >= 4 && Math.abs(a.length - b.length) <= 5 && (a.startsWith(b) || b.startsWith(a))) return true
  return min >= 6 && Math.abs(a.length - b.length) <= 1 && levDist(a, b) <= 1
}

interface KBDoc { id: string; toks: string[]; phrases: string[] }
let kbIndex: KBDoc[] | null = null

/** Indeks: yozuv × til = bitta "hujjat" (kalit so'zlar + savol so'zlari). Birinchi qidiruvda quriladi. */
function getIndex(): KBDoc[] {
  if (kbIndex) return kbIndex
  const docs: KBDoc[] = []
  for (const e of KNOWLEDGE_BASE) {
    for (const v of variantsOf(e)) {
      docs.push({
        id: e.id,
        toks: Array.from(new Set(tokensOf(v.keywords.join(' ') + ' ' + v.question))),
        phrases: v.keywords.map(norm).filter((k) => k.includes(' ')),
      })
    }
  }
  kbIndex = docs
  return docs
}

/** Yozuvlarni so'rovga moslik bo'yicha tartiblaydi.
 *  Ball = so'rovning "ma'lumotli" so'zlarining qanchasi hujjatda borligi (kam yozuvda uchraydigan so'z — og'irroq: "export" > "timetable")
 *  + hujjat so'zlarining qanchasi mos kelgani (aniqroq hujjat) + kalit ibora to'liq uchrasa bonus. */
function rankEntries(query: string): { id: string; score: number }[] {
  const qn = norm(query).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const qt = Array.from(new Set(tokensOf(query)))
  if (qt.length === 0) return []
  const docs = getIndex()

  // Har so'zning og'irligi (IDF): nechta hujjatda uchraydi
  const idf = new Map<string, number>()
  for (const t of qt) {
    let df = 0
    for (const d of docs) if (d.toks.some((x) => sameStem(t, x))) df++
    idf.set(t, Math.log(1 + docs.length / Math.max(df, 0.5)))
  }
  const total = qt.reduce((acc, t) => acc + (idf.get(t) ?? 0), 0)

  const best = new Map<string, number>()
  for (const d of docs) {
    let matched = 0
    const used = new Set<string>()
    for (const t of qt) {
      const hit = d.toks.find((x) => sameStem(t, x))
      if (hit) { matched += idf.get(t) ?? 0; used.add(hit) }
    }
    if (matched === 0) continue
    let phrase = 0
    for (const k of d.phrases) if (` ${qn} `.includes(` ${k} `)) phrase += 0.15
    const score = matched / total + 0.1 * (used.size / d.toks.length) + Math.min(phrase, 0.3)
    if (score > (best.get(d.id) ?? 0)) best.set(d.id, score)
  }
  return Array.from(best, ([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score)
}

const entryById = (id: string): KBEntry => KNOWLEDGE_BASE.find((e) => e.id === id) as KBEntry

/**
 * Foydalanuvchi savoliga mos bilimlar bazasi yozuvini topish. Uch tilning (uz/ru/en) kalit so'zlari birga qidiriladi —
 * foydalanuvchi qaysi tilda yozsa ham topiladi; javob esa interfeys tilida ko'rsatiladi (kbText).
 * @param query — foydalanuvchi matni
 * @param minScore — minimal mos kelish bali. Standart 0.4 (nomaqbul so'rovlar ~0.3 dan past, to'g'rilari ~0.5 dan yuqori)
 * @returns Eng mos yozuv yoki null
 */
export function searchKnowledge(query: string, minScore = 0.4): KBMatch | null {
  const top = rankEntries(query)[0]
  return top && top.score >= minScore ? { entry: entryById(top.id), score: top.score } : null
}

/**
 * Ko'p mos kelgan yozuvlarni topish (top N).
 */
export function searchKnowledgeMulti(query: string, maxResults = 3, minScore = 0.35): KBMatch[] {
  return rankEntries(query)
    .filter((r) => r.score >= minScore)
    .slice(0, maxResults)
    .map((r) => ({ entry: entryById(r.id), score: r.score }))
}
