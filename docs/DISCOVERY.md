# AI Discovery + RAG

Автономный обход источников → извлечение (Qwen/OpenAI или детерминированные правила) → валидация → перевод → дедупликация → очередь модерации → публикация в каталог.
Ассистент «Джарвис» отвечает по этому каталогу через RAG, а не «из головы модели».

## Актуальное состояние (апгрейд платформы, миграция 006)

Конвейер: **Discovery → Collection → Extraction → Validation → Deduplication → Moderation → Publication**.

| Этап / функция | Где |
| --- | --- |
| Сетевой слой: SSRF-защита, `robots.txt`, троттлинг по хостам, таймауты/лимиты | `src/lib/discovery/net.ts` |
| Источники: `rss`, `html`, `wp`, `telegram` (публичное веб-превью `t.me/s/<channel>`), `api` | `src/lib/discovery/collect.ts`, `sources.ts` |
| Реестр пользовательских источников + здоровье + история запусков | `src/lib/discovery/registry.ts` |
| Извлечение полей (тип, страна, возраст/классы, стоимость, гражданство, документы, организатор, ссылки) | `src/lib/discovery/extract.ts` |
| Валидация (обязательные поля, URL, прошедшие дедлайны, перевёрнутые диапазоны 1–12) | `src/lib/discovery/validate.ts` |
| Переводы EN/RU/KZ (`title_en/ru/kz`, `description_*`, `translation_status`) | `src/lib/discovery/translate.ts` |
| Хранилище (файлы `.data/` + Supabase при `DISCOVERY_STORE=supabase`) | `src/lib/discovery/store.ts`, `remote.ts` |
| Оркестратор + второй проход по дедлайнам + снятие просроченных | `src/lib/discovery/run.ts` |
| Каталог: объединение discovery + Supabase, фильтры RU/EN, рекомендации | `src/lib/catalog/filter.ts`, `server.ts` |
| Пользовательские данные (профиль, избранное, трекер, уведомления) | `src/lib/user/store.ts`, `server.ts`, `notifications.ts` |
| Админ-панель (очередь, источники, мониторинг) | `src/components/discovery/DiscoveryPanel.tsx` |

Публичный каталог `/api/catalog` отдаёт только опубликованное/одобренное и не показывает заглушки (`example.com`) и просроченные записи. Без `QWEN_API_KEY`/`OPENAI_API_KEY` извлечение работает по правилам, переводы помечаются как недоступные (без выдумывания текста). Пользовательские API (`/api/me/*`) требуют проверенный JWT Supabase; админ-API — `ADMIN_TOKEN` или JWT пользователя с `profiles.is_admin = true`. До применения миграции `supabase/migrations/006_platform_upgrade.sql` данные работают через файловый fallback в `.data/`.

## Компоненты

| Что | Файл |
| --- | --- |
| Реестр источников (RSS/HTML/WordPress REST) | `src/lib/discovery/sources.ts` |
| Сбор + парсинг лент, ссылок и WP JSON | `src/lib/discovery/collect.ts` |
| LLM-извлечение (`confidence`, дедуп-правила) | `src/lib/discovery/extract.ts` |
| Калибровка уверенности | `src/lib/discovery/score.ts` |
| Хранилище черновиков/каталога | `src/lib/discovery/store.ts` |
| Прод-хранилище в Supabase | `src/lib/discovery/remote.ts` |
| Оркестратор обхода | `src/lib/discovery/run.ts` |
| RAG-эмбеддинги и поиск | `src/lib/rag/embed.ts`, `src/lib/rag/index.ts` |
| UI модерации | `src/components/discovery/DiscoveryPanel.tsx` |

## Источники

`kind: 'rss'` — RSS/Atom, `kind: 'html'` — выдёргивание ссылок из HTML,
`kind: 'wp'` — WordPress REST API (`/wp-json/wp/v2/posts`) для сайтов, где лента
либо отсутствует, либо весит десятки мегабайт.

Проверенные казахстанские источники:

| id | Что | Почему так |
| --- | --- | --- |
| `yessenov-foundation` | стипендии, стажировки, гранты | WP REST `/wp-json/wp/v2/posts`, ~4 КБ вместо 190 КБ у `/feed`; страницы `/news` нет (404) |
| `daryn-kz-ru` | РНПЦ «Дарын», категория «Новости Школьникам» (352 поста) | `?categories=5` через WP REST ≈ 10 КБ вместо 29.6 МБ у `/feed` |
| `daryn-kz-kz` | та же лента на казахском (367 постов) | `?categories=184`, язык `kz` |
| `daryn-kz-olympiads` | поиск «олимпиад» | `?search=` — информационные письма об олимпиадах не попадают в категории |
| `daryn-kz-contests` | поиск «конкурс» | республиканские конкурсы и фестивали |
| `daryn-kz-conferences` | категория «Конференции» (9) | живая, в отличие от «Правил и Положений» (1227), где последний пост — 2021 |

Для WP-источников в `_fields` запрашивается `content`, а не только `excerpt`:
в полном тексте есть дедлайны и классы участия, которых в анонсе нет.
Берётся 1200 символов — этого хватает модели, но не раздувает промпт.

Отбор по доступности (проверялись перед добавлением, все отброшены):
`olympiad.kz` и `olympiada.kz` — домены продаются, `abiturient.kz` — DNS не отвечает,
`grant.kz` — интернет-премия 2014 года, `nauka.kz` — не лента, а страницы-каталоги,
`ustaz.kz` — материалы для учителей, `ort.kz` — противопожарная фирма,
`studyin.kz` — Next.js-приложение без ссылок в HTML, `bilim.kz/feed` — домен-парковка,
`gov.kz` API (`/api/v1/public/...`) — `notAllowed`, `ustaz.kz/feed`, `baq.kz/feed`,
`bilimdinews.kz/feed` — 404/таймаут.

**Баланс источников.** `mlh-events` отдавал 15 из 18 записей каталога, поэтому его `maxItems`
снижен с 20 до 12, а `runDiscovery` больше не обрезает список источников шестью
(`.slice(0, 10)`). После добавления KZ-лент: 9 источников, каталог 25 записей —
MLH 17, «Дарын» 8 (было 15 и 3, то есть 83% → 68% MLH).

**Замер отдачи «Дарын» по поиску:** из 27 классифицированных постов модель приняла 2,
остальное — семинары и письма для учителей. Поэтому у поисковых лент `maxItems` 8/8/6,
а не 20: иначе прогон сжигает бюджет на заведомо чужие записи.
Фестивали педагогических идей модель всё же приняла за возможность для школьника —
их отсекает [`isTargetAudience()`](opportunities-hub/src/lib/discovery/store.ts:364)
по словам «педагог/учител/мұғалім/ұстаз», если в заголовке нет «школьник/оқушы/сынып/класс».

## Второй проход за дедлайном

Анонс в ленте почти никогда не содержит срока подачи, а запись без дедлайна
бесполезна школьнику. Поэтому после классификации
[`runDiscovery()`](opportunities-hub/src/lib/discovery/run.ts:35) берёт записи без дедлайна
(или без классов), дочитывает их страницы и просит модель вытащить только два факта.

- [`fetchDetailText()`](opportunities-hub/src/lib/discovery/collect.ts:216) — вырезает `script/style/nav/footer/form`,
  разворачивает `<br>` и блочные теги в переводы строк, отдаёт до 4000 символов текста.
- [`enrichFromPage()`](opportunities-hub/src/lib/discovery/extract.ts:224) — отдельный вызов модели с промптом
  «только дедлайн и классы, не выдумывать». Правила: диапазон дат → берётся конечная,
  «до 15 марта» без года → ближайший будущий год, студенты вуза → `grade_min: 12`.
- Стоимость ограничена `maxDetailFetch` (по умолчанию 10 страниц за прогон), запросы идут параллельно.
  Ошибки страницы не роняют обход — они копятся в `pageErrors`.
- В отчёте появились поля `enriched` (сколько страниц реально прочитано) и
  `deadlinesFound` (сколько записей получили дедлайн, которого не было в анонсе).

Первый же прогон по 30 записям: `enriched: 5`, `deadlinesFound: 2` — новые казахстанские
олимпиады получили даты 2026-11-19 и 2026-11-20.

Отброшены как недоступные/бесполезные: `hackathon.kz` и `enactus.kz` (SPA,
события рисуются на клиенте — в HTML нет ссылок), `astanahub.com` и `bilimland.kz`
(403), `bolashak.gov.kz`, `edu.gov.kz`, `olympiads.mooc.kz`, `kaznu.kz`,
`zhastar.gov.kz` (не отвечают).

## Дедлайны для уже опубликованного

Второй проход работает не только на входе: у опубликованных записей каталога сроков не было
вовсе, а без даты карточка бесполезна. [`refreshCatalogDeadlines()`](opportunities-hub/src/lib/discovery/run.ts:186)
берёт записи каталога без `deadline` и делает два захода:

1. **Календарь MLH** — [`mlh.ts`](opportunities-hub/src/lib/discovery/mlh.ts:59). Страницы самих
   событий рендерятся JS (часть за Cloudflare: `SheHacks+ 11` — HTTP 402), поэтому второй проход
   по ним давал `found: 0`. Зато `https://www.mlh.com/seasons/2027/events/` (куда редиректит
   `mlh.io/events`) — статичный HTML со schema.org-разметкой: в каждой карточке есть
   `itemProp="startDate"` и `utm_content` с точным названием. Даты читаются без LLM,
   сопоставление — по названию (`mlhKey`) или по хосту ссылки.
2. **Страница записи** — `fetchDetailText` + `enrichFromPage` для тех, кого в календаре нет.

Результат пишется в каталог через [`updateCatalogFacts()`](opportunities-hub/src/lib/discovery/store.ts:239) —
пустыми значениями существующие не затираются, `updated_at` обновляется. Отдельный счётчик
`fromCalendar` показывает, сколько дат пришло из календаря, а не со страницы.

- `POST /api/discover/deadlines {"limit": 24}` или кнопка «Дедлайны каталога» в панели;
- в Supabase-режиме то же делает `remoteUpdateCatalogFacts()`;
- найденный срок, который уже прошёл, в каталог **не** пишется: такая запись сразу
  снимается с публикации (`expired` + `withdrawn` + `expiredSamples`);
- перед проходом вызывается [`expirePublishedInCatalog()`](opportunities-hub/src/lib/discovery/store.ts:246):
  всё опубликованное с прошедшим сроком уходит в `rejected` и исчезает из каталога
  ([`withdrawPublished()`](opportunities-hub/src/lib/discovery/store.ts:227), в Supabase — `remoteWithdrawPublished()`);
- тот же отзыв делает ежедневный крон (`/api/cron/discover` → `withdrawnFromCatalog`),
  так что каталог сам не накапливает мёртвые возможности;
- ошибки страниц (403/402/таймаут) не ломают проход — они в `errors`.

Замер на реальном каталоге (23 записи, ни у одной не было срока): первый проход
`checked: 10, found: 4, updated: 3, expired: 4`, второй `checked: 17, found: 4, updated: 4, expired: 4`
— итого 6 записей получили срок (`McHacks 14` 2026-12-14, `SB Hacks XIII` 2027-01-08,
`Techacks 5.0` 2027-01-10, `HackBI X` / `QWER Hacks` / `nwHacks` 2027-01-15).
Заодно выяснилось, что 5 опубликованных записей уже просрочены (`TechNova`, `Hack Canada 2027`,
`Отбор на IJSO-2026`, `IJSO-2026 National Selection Results`, IELTS от Yessenov) — они проходили
порог публикации до появления отсева. Первые четыре нашли и сняли сами (`withdrawn: 4`,
каталог 23 → 19), IELTS снят автoотзывом после того, как срок записался (`withdrawn: 1`,
каталог 19 → 18). Повторный проход по оставшимся 13 записям без срока дал `found: 0`,
`withdrawn: 0` — отзывать больше нечего.

С подключением календаря MLH проход по тем же 14 записям без срока дал
`checked: 14, found: 9, updated: 11, fromCalendar: 9, expired: 0, errors: []` — сроки появились
у `QHacks` и `ElleHacks` (2027-01-29), `Boilermake XIV` и `Hoya Hacks` (2027-01-22),
`DataHacks` (2027-01-16), `uOttaHack 9` и `UofTHacks` (2027-01-15), `DeltaHacks` (2027-01-09).
Каталог: 8 записей со сроком → 17 из 22. Остались 5 постов Дарына, у которых даты подачи
на странице действительно нет.

Проверено вручную: у постов Дарына («Әбіш оқулары», олимпиада 7–8 классов, «Мұқағали
Мақатаев», «Ата жұртым», гуманитарная олимпиада Freedom Bank) дедлайна в тексте нет вообще.
Единственная дата на всех четырёх страницах — подвал сайта «25 сентября 2026 года – День
общенационального траура», а оба PDF в посте — общие методические рекомендации
(`docs/metod_rekom/*.pdf`), а не регламент конкурса. Срок живёт в приказе, а не в HTML.

Чтобы эти пять записей не жгли по 5 запросов к модели при каждом прогоне крона,
второй проход ставит их на паузу: [`markDeadlineChecked()`](opportunities-hub/src/lib/discovery/store.ts:319)
пишет в `.data/deadline-checks.json` дату проверки, и 14 дней запись не перечитывается
(в отчёте — `parked` и `skipped`). Ручной запуск из панели паузу игнорирует (`force: true`).

Побочная находка: ссылки из HTML-лент приходили с `&` (`...?utm_source=mlh&...`),
и `fetchDetailText` получал 402/fetch failed вместо страницы. Теперь
[`collectFromSources()`](opportunities-hub/src/lib/discovery/collect.ts:238) раскодирует URL
при сборе, а `fetchDetailText` — ещё и на месте, для ссылок, сохранённых раньше.

## Доля каждого источника (fair share)

`limit` в `runDiscovery` — это защита бюджета: сколько сырых записей максимум уходит в модель.
Раньше бюджет резался как `freshItems.slice(0, limit)`, и источники в конце списка не попадали
в модель **никогда**: «Дарын — поиск олимпиад» и «Дарын — Конференции» считались мёртвыми,
хотя ленты живые (20 и 3 поста в ответе WP REST).

Теперь [`takeFairShare()`](opportunities-hub/src/lib/discovery/collect.ts:248) раздаёт бюджет
по кругу между `sourceId`: каждая лента получает свою долю, порядок внутри ленты сохраняется.
Проверка на живом прогоне — `POST /api/discover {"sourceIds":["daryn-kz-olympiads","daryn-kz-conferences"],"limit":6}`:
`collected: 11, classified: 6`, и в одной пачке модели пришли оба источника.

Вывод по существу: ленты Дарына живы, но почти всё в них — информационные письма о семинарах
для учителей и аппаратные новости, поэтому модель их отклоняет (`rejected: 6, offTarget: 0`).
Доля бюджета исправлена, а «пусто в каталоге» — это правильный фильтр, а не мёртвый парсер.

## Чистка архива отказов

Отклонённые записи нужны недолго: чтобы админ увидел, что и почему отсеклось. Потом они
занимают место в `drafts.json`, всплывают в фильтре «Все» и заново читаются каждым прогоном.

- [`purgeRejected({ olderThanDays })`](opportunities-hub/src/lib/discovery/store.ts:295) удаляет
  только `status='rejected'` старше порога (по `reviewedAt ?? foundAt`); черновики и
  опубликованное не трогает никогда, записи с неразборчивой датой оставляет;
- в Supabase — `remotePurgeRejected()` (тот же `status='rejected'` + `updated_at < cutoff`);
- `POST /api/discover/purge {"olderThanDays":30}` или кнопка «Чистить отказы» в панели;
- по умолчанию порог 30 дней, вызывать вручную — не в кроне.

На реальном файле (65 записей, 41 отказ) первый вызов вернул `removed: 0` — все отказы были
моложе суток, и это верное поведение: архив ещё нужен админу.

## Ручной запуск

```sh
curl -X POST http://localhost:3000/api/discover \
  -H 'Content-Type: application/json' \
  -d '{"sourceIds":["daryn-kz-ru","daryn-kz-kz","yessenov-foundation"],"limit":24}'
```

Одобрение/отклонение черновика:

```sh
curl -X PATCH http://localhost:3000/api/discover/<id> \
  -H 'Content-Type: application/json' -d '{"action":"approve"}'
```

Пакетная модерация по порогу уверенности:

```sh
curl -X POST http://localhost:3000/api/discover/batch \
  -H 'Content-Type: application/json' -d '{"action":"approve","threshold":0.6}'
```

Пересчёт уверенности у уже сохранённых записей (идемпотентно):

```sh
curl -X POST http://localhost:3000/api/discover/recalibrate \
  -H 'Content-Type: application/json' -d '{"status":"draft"}'
```

## Уверенность (калибровка)

Модель почти всегда возвращает `confidence >= 0.8`, поэтому её оценка используется лишь
как малая поправка. Итоговый скор считает [`calibrateConfidence()`](opportunities-hub/src/lib/discovery/score.ts:117)
по проверяемым признакам:

| Признак | Влияние |
| --- | --- |
| Базовая оценка (запись прошла отсев) | +0.32 |
| Дедлайн в ближайшие полгода / в прошлом | +0.22 / −0.5 |
| Классы 8–11 / только вуз / не указаны | +0.14 / −0.2 / −0.1 |
| Полное описание, выгоды, требования | до +0.15 |
| Признаки школьной аудитории | до +0.07 |
| Аудитория «вуз/профессионалы» (PhD, professionals…) | до −0.12 |
| Заголовок-подборка («Топ-10…», «How to…») | −0.15 |
| Домен-первоисточник / перепечатка на агрегаторе | +0.05 / −0.04 |

Наблюдаемый диапазон на реальных данных: 0.10–0.77, средняя 0.51. Ориентиры для UI:
`>= 0.6` — зелёный (стоит публиковать), `>= 0.4` — жёлтый, ниже — красный.
При публикации запись с оценкой `>= 0.65` помечается `is_featured`.

## Просроченные отсеиваются сами

[`isExpired()`](opportunities-hub/src/lib/discovery/score.ts:94) проверяет, что срок подачи уже прошёл,
и такие записи не доходят до админа:

- при записи в очередь [`saveExtracted()`](opportunities-hub/src/lib/discovery/store.ts:112) сохраняет
  их сразу со `status: 'rejected'` и `reviewedAt` — в рабочую очередь они не попадают,
  а в отчёте растёт поле `expired` (поле `added` теперь считает только пополнение очереди);
- [`recalibrateDrafts()`](opportunities-hub/src/lib/discovery/store.ts:326) попутно снимает с очереди
  уже накопленные просроченные записи — то есть старый мусор убирается одной кнопкой
  «Пересчитать уверенность»;
- в Supabase-режиме то же самое делает `remoteSaveExtracted()` / `remoteRecalibrateDrafts()`;
- в панели у записи с прошедшей датой виден бейдж «просрочено», а в отчёте — «просрочено отсеяно N».

Проверка на реальных данных: `expired: 3` при сохранении (три записи с датами 2024-01 и 2026-11
не попали в очередь), ручной пересчёт убрал 6 накопленных просроченных, повторный запуск дал
`changed: 0, expired: 0`.

Проверка после подключения KZ-источников: верхушку очереди занимают школьные
казахстанские записи (0.73–0.77), а вузовские/профессиональные программы уходят
вниз (0.13–0.18) — именно то, что нужно каталогу для 8–11 классов.
`rejectedSamples` в `RunReport` показывает первые 6 отказов модели с причиной —
видно в панели под отчётом обхода.

## Внеаудиторное отсеивается на входе

Модель честно ставит `gradeMin 12` вузовским стипендиям, магистратурам и стажировкам
для выпускников — но раньше такие записи всё равно попадали в очередь и ждали ручного
отклонения. Теперь они не доходят до админа, так же как просроченные:

- при сохранении [`saveExtracted()`](opportunities-hub/src/lib/discovery/store.ts:114) ставит
  `status: 'rejected'`, если `!isTargetAudience()` (то есть `gradeMin >= 12`),
  и считает их в отдельном поле `offTarget` (в `added` они не входят);
- [`recalibrateDrafts()`](opportunities-hub/src/lib/discovery/store.ts:342) снимает с очереди
  уже накопленные такие записи — кнопка «Пересчитать уверенность» чистит и их;
- в Supabase-режиме то же делают `remoteSaveExtracted()` / `remoteRecalibrateDrafts()`
  (`grade_min` уже есть в выборке);
- в отчётах панели: `· не для 8–11 классов отсеяно N` — и после обхода, и после пересчёта.
- записи без классов (`gradeMin: null`) не отсеиваются: для школьных конкурсов это норма,
  а ложное отклонение дороже.

Проверка: пересчёт снял все 16 накопленных внеаудиторных (`offTarget: 16`, очередь 16 → 0,
каталог не тронут — 23 записи). Прогон по Yessenov Foundation, откуда пришли стажировки:
`offTarget: 4, expired: 1, added: 0` — в очередь не попала ни одна внеаудиторная запись.

## Порог одобряет только школьников

Публикация по порогу не должна тащить в каталог вузовские стипендии и магистратуры:
они проходят по уверенности, но для 8–11 классов бесполезны. Поэтому у пакетной
модерации есть фильтр аудитории — [`isTargetAudience()`](opportunities-hub/src/lib/discovery/store.ts:266)
(`gradeMin ?? 0 < 12`, то есть `12` и «классы не найдены» порогом не публикуются):

- [`batchReview()`](opportunities-hub/src/lib/discovery/store.ts:271) применяет фильтр только к
  ветке «по порогу»; явный список `ids` его не проходит — ручное решение админа сильнее;
- в Supabase-режиме то же делает `remoteBatchReview()` (в выборку добавлен `grade_min`);
- отклонить уже опубликованную запись теперь можно: `applyReview()` при `action !== 'approve'`
  удаляет запись из `catalog`, то есть публикация отзывается, а не остаётся висеть.

Проверка на 27 опубликованных: четыре записи вне аудитории (PPS Pioneer Scholarship `12`,
Nottingham Developing Solutions Master's `12`, IsDB Scholarship `12`, UNESCO Young Voices `None-None`)
отозваны через `PATCH /api/discover/<id> {"action":"reject"}` — каталог 27 → 23, вне аудитории 0.
Повторный `approve` с порогом 0.4 дал `matched: 0` при 16 записях в очереди (все с `gradeMin 12`),
каталог не изменился. RAG после отзыва по-прежнему цитирует школьные записи:
0.663 Республиканская олимпиада 7–8 классов, 0.487 IJSO-2026, 0.480 «Мұқағали Мақатаев оқулары».

## Одна возможность — одна запись (дедуп ru/kz)

Дарын публикует каждый пост дважды: `…/blog/2026/05/23/ro7-8-korytyndi-2/` и
`…/ru/blog/2026/05/23/ro7-8-korytyndi-ru/`. Каталог показывал один конкурс двумя карточками,
а нормализация заголовка такое не ловит — языки разные.

[`dedupe.ts`](opportunities-hub/src/lib/discovery/dedupe.ts:104) знает два признака дубля:

1. **Ссылка.** `linkKey()` = хост + дата + слаг без языкового суффикса (`-ru`, `-kz`) и номера
   копии (`-2`). Ключи совпали — это дубль, эмбеддинги не нужны.
2. **Заголовок.** Совпало «редкое» слово (Әбіш, Мұқағали) и косинус заголовков ≥ `0.6`.
   Общие слова («конкурс», «олимпиада», «hacks») вынесены в `GENERIC` и не считаются:
   у «QHacks» и «QWER Hacks» косинус 0.762, но это разные хакатоны.

Где работает:

- [`batchReview()`](opportunities-hub/src/lib/discovery/store.ts:430) при `approve` не публикует
  кандидата, если он дублирует опубликованную запись; в отчёте панели появляется
  «не опубликовано дублей уже одобренного N». В Supabase-режиме то же делает `remoteBatchReview()`;
- `POST /api/discover/dedupe` — `{"apply": false}` сухой прогон, `{"apply": true}` снимает дубли
  через `withdrawPublished()`; в панели это кнопка «Дубли».

Первая чистка (25 записей): три пары по ссылке — «Әбіш оқулары», «Мұқағали Мақатаев оқулары»,
республиканская олимпиада 7–8 классов. Каталог 25 → 22, повторный прогон — `duplicates: 0`.

## Доступ к админ-API (ADMIN_TOKEN или Supabase-админ)

`/api/discover*` умеет запускать LLM-обход (это деньги), публиковать, отклонять и снимать
записи. Проверка одна на все роуты — [`requireDiscoveryAdmin()`](src/lib/user/server.ts):
подходит либо `ADMIN_TOKEN` (как раньше), либо Supabase JWT пользователя, у которого
`profiles.is_admin = true`.

Токен `ADMIN_TOKEN` принимается тремя способами:

```sh
curl -H "Authorization: Bearer $ADMIN_TOKEN" 'http://localhost:3000/api/discover'
curl -H "X-Admin-Token: $ADMIN_TOKEN" 'http://localhost:3000/api/discover'
curl 'http://localhost:3000/api/discover?status=draft&token='$ADMIN_TOKEN
```

- `ADMIN_TOKEN` задан → без верного токена 401 (сравнение constant-time, чужой токен и
  обрезанный не проходят); валидный Supabase JWT админа тоже пускает;
- `ADMIN_TOKEN` не задан, `NODE_ENV !== production` → доступ открыт: локальная панель работает
  без лишнего трения;
- `ADMIN_TOKEN` не задан в production → 503. Отказ выбран намеренно: лучше нерабочая панель,
  чем открытый эндпоинт, который публикует мусор и жжёт квоту модели.

Панель [`DiscoveryPanel`](src/components/discovery/DiscoveryPanel.tsx) держит токен в
`localStorage` (`opp-hub-admin-token`) либо берёт Supabase access token, все запросы идут
через один вход `api()`, а поле ввода появляется само, как только сервер ответил 401/503.
Правила проверки покрыты `src/lib/discovery/auth.test.ts` и тестами `src/lib/user/*.test.ts`.

### Как задать токен

Локально (панель запросит его при первом заходе на `/discovery`):

```sh
openssl rand -hex 24                     # сгенерировать
printf '\nADMIN_TOKEN=%s\n' "$(openssl rand -hex 24)" >> .env.local
# дальше: открыть /ru/discovery, вставить токен в поле и нажать «Сохранить»
```

На Vercel (Production и Preview по отдельности):

```sh
vercel env add ADMIN_TOKEN production   # значение — тот же токен
vercel env add ADMIN_TOKEN preview
# после этого передеплоить: vercel --prod
```

Список всех переменных с пояснениями — в [`.env.example`](.env.example). Файл коммитится,
реальных ключей в нём нет.

## Расписание

**Vercel Cron** — `vercel.json` уже содержит `0 6 * * *` на `/api/cron/discover`.
Нужны переменные окружения на проекте: `CRON_SECRET`, `QWEN_API_KEY`, `QWEN_BASE_URL`, `QWEN_MODEL`.

За ночь эндпоинт делает три шага, а не один:

1. `expirePublishedInCatalog()` — снимает с публикации то, у чего срок уже прошёл (без сети, быстро);
2. `runDiscovery({ limit: 24 })` — обход источников и классификация;
3. `refreshCatalogDeadlines({ limit: 24 })` — дочитывает страницы опубликованных записей без срока
   и записывает дату в каталог.

В ответе: `{ report, stats, deadlines, deadlinesUpdated, withdrawnFromCatalog }`, где
`deadlinesUpdated = found - expired` — сколько записей реально получили дату
(найденные просроченные не пишем, их снимаем). Патч пустых фактов не считается: если страница
дала только классы, `updated` вырастет, а `deadlinesUpdated` — нет.

Проверка на каталоге из 22 записей после подключения календаря MLH:
`checked: 14, found: 9, updated: 11, deadlinesUpdated: 9` — у MLH-хакатонов дата берётся
из статичного HTML сезона, а не со страницы события. Пять постов Дарына, у которых срока нет
на странице, остаются без даты — это видно в `found`, а не маскируется числом.

**Локально (launchd, macOS)** — это сейчас единственное место, где поиск идёт сам:

```sh
PROJECT=/ABSOLUTE/PATH/TO/opportunities-hub
sed "s#/ABSOLUTE/PATH/TO/opportunities-hub#${PROJECT}#g" scripts/com.mentoria.discover.plist \
  > ~/Library/LaunchAgents/com.mentoria.discover.plist
plutil -lint ~/Library/LaunchAgents/com.mentoria.discover.plist
launchctl load ~/Library/LaunchAgents/com.mentoria.discover.plist
launchctl list | grep mentoria        # должен появиться com.mentoria.discover
launchctl start com.mentoria.discover # прогон руками, не дожидаясь 06:00
tail -20 /tmp/mentoria-discover.log
```

[`local-cron-discover.sh`](scripts/local-cron-discover.sh:1) сам проверяет, отвечает ли сервер
на порту, и если нет — поднимает `next dev` (PATH у launchd пустой: node берётся из nvm,
npm из homebrew, секрет — из `.env.local`, а не из окружения терминала). Лог подрезается
до 2000 строк, чтобы полный JSON прогонов не рос вечно.

Проверено на реальной установке: задание загружено (`com.mentoria.discover`), прогон по
`launchctl start` прошёл целиком — discovery + дедлайны в одном вызове. Второй прогон дал
`deadlines: { checked: 0, parked: 0, skipped: 5 }`: пять постов Дарына уже помечены как
«страница прочитана, срока нет», поэтому модель по ним больше не вызывается.

Замечание по проду: под аккаунтом `gafuradm` проекта на Vercel нет (`vercel project ls`),
поэтому `ADMIN_TOKEN` и `CRON_SECRET` там пока некуда положить — до появления связанного
проекта прод-крон не заработает, и расписание держится на локальном launchd.

Ручной прогон того же скрипта: `./scripts/local-cron-discover.sh 3000`.

Эндпоинт защищён [`requireCron()`](src/lib/discovery/auth.ts): с `CRON_SECRET` принимает
`Authorization: Bearer $CRON_SECRET`, `X-Cron-Secret` или `?secret=`, иначе отвечает 401.
Если `CRON_SECRET` не задан: в production — 503 (эндпоинт выключен, а не открыт всем),
локально вне production — доступ открыт для разработки.

## Тесты

Детерминированные части платформы покрыты vitest — сеть и LLM в тестах не участвуют
(эмбеддинги и Qwen подменяются через `vi.mock`):

```sh
npm test          # vitest run
npm run test:watch
```

126 тестов в 12 файлах (`src/lib/discovery/*.test.ts`, `src/lib/catalog/filter.test.ts`,
`src/lib/user/store.test.ts`): `isTargetAudience` и `batchReview` (публикация только целевой
аудитории, дубль опубликованного не публикуется), `linkKey`/`findDuplicateGroups` (ru/kz пары
склеиваются, разные хакатоны — нет), `mlhKey`/`parseMlhSeason`/`findMlhDate`, `isExpired`/
`calibrateConfidence`/`scoreTier`, `checkAdmin`/`requireCron` (401/503/пропуск в dev),
`takeFairShare`, `purgeRejected`, `markDeadlineChecked`, парсеры лент (RSS/Atom, HTML, WP,
Devpost, generic API, Telegram), SSRF/`robots.txt`, валидация извлечённых записей, фильтры
каталога и рекомендации, реестр источников, санитизация профиля (без privilege escalation),
избранное, трекер и дедупликация уведомлений.

## Хранилище: файл или Supabase

По умолчанию — файлы в `.data/` (`drafts.json`, `catalog.json`, `sources.json`, `runs.json`,
`source-health.json`, `deadline-checks.json`), без зависимостей. Для прода:

1. Применить миграцию `supabase/migrations/006_platform_upgrade.sql` в Supabase SQL Editor
   (идемпотентна и самодостаточна: расширенные поля `opportunities`, `opportunity_sources`,
   `discovery_runs`, поля профиля и защита `is_admin`, `saved_opportunities`/`application_tracker`
   с TEXT `opportunity_id`, таблицы `application_tracker` и `notifications`, RLS-политики).
2. Прописать окружение:

   ```
   DISCOVERY_STORE=supabase
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<service_role key>
   ```

В этом режиме `store.ts` делегирует операции в `remote.ts`, а пользовательские данные — в
таблицы Supabase. Если `SUPABASE_SERVICE_ROLE_KEY` не задан или схема ещё не расширена,
автоматически используется файловое хранилище (в production на serverless файлы не
переживают перезапуск — поэтому миграция обязательна).

## RAG

`POST /api/chat` забирает `topK=5` записей из каталога (гибридный скор
`0.75 * cosine + 0.25 * keyword`, фильтр по классу ±1), вставляет их в системный промпт
и возвращает `sources` — панель ассистента показывает чипы «Из каталога».
Эмбеддинги кешируются в `.data/embed-cache.json`; если Qwen-эмбеддинги недоступны,
поиск автоматически переключается на ключевые слова.
