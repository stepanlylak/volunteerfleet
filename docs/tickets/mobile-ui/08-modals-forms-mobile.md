# 08. Модалки і форми на мобільному

> **Пріоритет:** середній (модалки — основний інструмент вводу даних)
> **Залежить від:** [01](./01-app-shell-mobile-navigation.md)
> **Файли:** `apps/client/src/modals/*.tsx`, `apps/client/src/components/MoneyFields.tsx`, `apps/client/src/components/DonorPicker.tsx`, `apps/client/src/components/files/FileAttachmentField.tsx`

## Поточна реалізація (аналіз)

Усі модалки мають фіксовану ширину: `DocumentFormModal` 520, `ExpenseFormModal` 560,
`DonationFormModal` 560, `GroupEditModal` 520, `StatusTransitionModal` 560,
`StatusHistoryEditModal` 560, `VehicleFormModal` 640, `VehicleGalleryModal` 720,
`DocumentDetailsModal` 720. Antd v5 сам обрізає модалку до `calc(100vw - 32px)`,
тому вони «влазять», але:

- внутрішні горизонтальні розкладки (`Space`, інлайн-поля сум/валют у `MoneyFields`,
  два `InputNumber width 220` у публічній формі `VehicleCardPage.tsx:1048-1055`)
  на вузькій ширині ламаються або тиснуться;
- великі модалки (`VehicleGalleryModal` — 658 рядків, сітка фото; `StatusTransitionModal`,
  `StatusHistoryEditModal` — документні слоти) не проєктувалися під 343px корисної ширини;
- модалка по центру з клавіатурою iOS/Android часто лишає для контенту третину екрана.

## Що зробити

### Мобільний (`< md`)

1. **Загальний патерн:** на мобільному модалки відкривати від верху екрана
   (`style={{ top: 8 }}`) на всю ширину (`width="100vw"`, `max-width: 100%`) з
   `max-height` і внутрішнім скролом body. Реалізувати одним спільним місцем:
   або обгортка-компонент `ResponsiveModal`, або спільні пропси через хелпер —
   на розсуд виконавця, без дублювання в 9 файлах.
2. **Пройтись по кожній модалці на 375px** і виправити внутрішні розкладки:
   - `MoneyFields` (сума + валюта + курс): у стовпчик або сума на всю ширину + валюта поруч;
   - `ExpenseFormModal` / `DonationFormModal`: усі поля на повну ширину; `DonorPicker` і
     `FileAttachmentField` не вилазять за межі;
   - `VehicleFormModal`: поля на повну ширину;
   - `StatusTransitionModal` / `StatusHistoryEditModal`: слоти документів і чекбокси
     переносяться коректно;
   - `VehicleGalleryModal`: сітка фото — 2–3 колонки на мобільному, кнопки завантаження/
     обкладинки доступні тапом (зараз частина дій може бути hover-залежною — перевірити);
   - публічна форма у `VehicleCardPage` (поза `modals/`, але та сама проблема):
     `InputNumber` 220px → `width: 100%` на мобільному.
3. **Touch-перевірка підтверджень:** `Popconfirm` працює по тапу — ок; переконатися, що
   іконки-кнопки без текстових підписів (де підпис лише в `Tooltip`) мають `aria-label`.

### Desktop

Без змін (поточні фіксовані ширини лишаються).

## Критерії приймання

- Кожна модалка зі списку відкривається на 375px без горизонтального скролу,
  всі поля доступні, футер з кнопками видно (з клавіатурою — скролиться).
- Створення витрати, донату, документа, авто, зміна статусу і робота з галереєю
  проходяться на мобільному повністю.
- Desktop-вигляд модалок не змінився.
