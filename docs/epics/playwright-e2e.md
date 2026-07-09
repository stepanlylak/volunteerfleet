# Епік: Playwright E2E тести

> **Статус:** Proposed
> **Тип:** Епік / тестова інфраструктура
> **Зачіпає:** `apps/e2e`, `apps/server`, `apps/client`, Docker/CI, документацію
> **Трекінг:** планування ведеться в репозиторії (`docs/epics/`); зовнішній трекер не використовується.
> **Мова документа:** українська (наратив), англійська (код, конфіги, scripts, filenames).

Цей документ є джерелом правди для впровадження Playwright-наскрізних тестів. Декомпозиція на робочі
тікети міститься у [`playwright-e2e/README.md`](playwright-e2e/README.md).

---

## 1. Контекст і проблема

У проєкті вже є Vitest-тести для backend unit/integration сценаріїв і frontend component/hook
сценаріїв. Але немає автоматизованого browser-рівня, який перевіряє реальні користувацькі флови через
frontend, backend, cookies, базу даних і файлову інфраструктуру.

Через це регресії на стику шарів можуть залишатися непоміченими: auth bootstrap, protected routes,
Ant Design interaction flows, responsive UI, public pages, permissions, uploads і звіти.

## 2. Мета

Додати окремий Playwright test layer, який:

- запускається як окремий workspace package;
- використовує ізольоване e2e-середовище;
- автоматизовано піднімає потрібну інфраструктуру локально і в CI;
- перевіряє критичні user journeys у реальному браузері;
- не уповільнює поточний `pnpm test` для unit/component тестів.

## 3. Зафіксовані рішення

1. Playwright живе в окремому пакеті `apps/e2e`.
2. Основний локальний сценарій має бути автоматизований однією командою; ручні підкоманди лишаються
   для дебагу.
3. E2E використовує окрему БД і не працює по dev DB.
4. Тестові дані створюються через fixtures/factories або API/DB helpers, а не повільними UI-кроками.
5. Auth helper логіниться через API, зберігає httpOnly cookies і виставляє frontend session hint.
6. `pnpm test` не запускає Playwright; для цього додається окремий `pnpm test:e2e`.
7. CI workflow для e2e окремий від release workflow.
8. Спершу покриваємо критичні smoke/regression flows, далі розширюємо suite поступово.

## 4. Цільова структура

```text
apps/e2e/
  package.json
  playwright.config.ts
  .env.e2e.example
  tests/
  fixtures/
  helpers/
```

## 5. Основні фази

1. Створити e2e workspace package і базову Playwright конфігурацію.
2. Налаштувати автоматизоване e2e-середовище.
3. Додати fixtures/helpers для auth, API/DB setup і cleanup.
4. Підготувати стабільні селектори там, де це потрібно.
5. Покрити перші критичні сценарії.
6. Додати mobile smoke project.
7. Інтегрувати e2e у CI.
8. Оновити документацію і правила написання тестів.

## 6. Поза обсягом першої версії

- Повне покриття всіх сторінок і ролей.
- Visual regression testing.
- Load/performance testing.
- Cross-browser matrix як обов'язкова PR-вимога.
- Переписування наявних Vitest-тестів.

## 7. Критерії завершення епіку

- `apps/e2e` існує як workspace package.
- Є команда `pnpm test:e2e`.
- Локальний e2e run може підняти потрібне середовище автоматизовано.
- CI запускає Playwright і зберігає artifacts/report на failure.
- Покриті базові auth, vehicle, finance, public і mobile smoke сценарії.
- `docs/testing.md` описує актуальний процес запуску й правила для e2e.
