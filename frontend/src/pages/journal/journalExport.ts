
import { strToU8, zipSync } from 'fflate';
import type { JournalRow } from '../../entities/journalModel';

type Cell = string | number;

const ACTION_LABELS: Record<JournalRow['action'], string> = {
  issue: 'Выдача',
  return: 'Возврат',
};

function escapeXml(value: Cell): string {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnName(index: number): string {
  let number = index + 1;
  let name = '';

  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }

  return name;
}

function createWorksheet(
  rows: Cell[][],
  widths: number[],
  withFilter = false,
): string {
  const columns = widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
    )
    .join('');

  const sheetRows = rows
    .map((row, rowIndex) => {
      const rowNumber = rowIndex + 1;

      const cells = row
        .map((value, columnIndex) => {
          const reference = `${columnName(columnIndex)}${rowNumber}`;

          return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
        })
        .join('');

      return `<row r="${rowNumber}">${cells}</row>`;
    })
    .join('');

  const lastCell = `${columnName(widths.length - 1)}${Math.max(1, rows.length)}`;

  const autoFilter =
    withFilter && rows.length > 1
      ? `<autoFilter ref="A1:${lastCell}"/>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${columns}</cols>
  <sheetData>${sheetRows}</sheetData>
  ${autoFilter}
</worksheet>`;
}

function getTimezoneInfo(date: Date): string {
  const timezone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'Не определён';

  // getTimezoneOffset() has the opposite sign to the GMT offset.
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absoluteOffset = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absoluteOffset / 60)).padStart(2, '0');
  const minutes = String(absoluteOffset % 60).padStart(2, '0');

  return `${timezone} (GMT${sign}${hours}:${minutes})`;
}

function getSheetName(companyName: string): string {
  const suffix = companyName
    .replace(/[\\/?*[\]:]/g, '')
    .trim();

  // Excel worksheet names cannot exceed 31 characters.
  return `Журнал ${suffix}`.slice(0, 31) || 'Журнал операций';
}

function createWorkbook(
  rows: JournalRow[],
  companyName: string,
): Uint8Array {
  const createdAt = new Date();

  const journalRows: Cell[][] = [
    [
      'ID записи',
      'Время операции',
      'Действие',
      'Инструмент',
      'Сотрудник',
      'Состояние инструмента',
      'Результат проверки',
      'Код проверки',
    ],
    ...rows.map((row) => [
      row.id,
      row.time,
      ACTION_LABELS[row.action],
      row.toolName,
      row.employee,
      row.condition.label,
      row.validation.label,
      row.validation.flag,
    ]),
  ];

  const serviceRows: Cell[][] = [
    ['Параметр', 'Значение'],
    ['Сервис', 'AccountThis'],
    ['Компания', companyName],
    [
      'Назначение',
      'Учёт инструментов компании и контроль операций их выдачи и возврата сотрудникам.',
    ],
    [
      'Описание',
      'Сотрудники фиксируют выдачу и возврат инструментов с помощью QR-кодов. Сервис сохраняет историю операций и результаты проверок.',
    ],
    [
      'Источник данных',
      `Журнал операций компании «${companyName}» — GET /api/logs (все действия)`,
    ],
    ['Количество записей', rows.length],
    ['Дата и время формирования', createdAt.toLocaleString('ru-RU')],
    ['Часовой пояс', getTimezoneInfo(createdAt)],
  ];

  const sheetName = getSheetName(companyName);

  const parts: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`),

    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),

    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/>
    <sheet name="О сервисе" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`),

    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`),

    'xl/worksheets/sheet1.xml': strToU8(
      createWorksheet(journalRows, [12, 22, 16, 32, 24, 24, 34, 26], true),
    ),

    'xl/worksheets/sheet2.xml': strToU8(
      createWorksheet(serviceRows, [28, 100]),
    ),
  };

  return zipSync(parts, { level: 6 });
}

export function downloadJournalWorkbook(
  rows: JournalRow[],
  companyName: string,
): void {
  const workbook = createWorkbook(rows, companyName);

  const blob = new Blob([workbook.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download =
    `account-this-journal-${new Date().toISOString().slice(0, 10)}.xlsx`;

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
