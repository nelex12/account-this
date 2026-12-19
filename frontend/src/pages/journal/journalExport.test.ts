import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { downloadJournalWorkbook } from './journalExport';
import type { JournalRow } from '../../entities/journalModel';

const sampleRows: JournalRow[] = [
  {
    id: 42,
    time: '19.12.2026 14:30',
    timestamp: 1_797_690_600,
    action: 'issue',
    toolName: 'Перфоратор & дрель <A>',
    toolId: 'tool-1',
    employee: 'Иванов "Иван"',
    condition: { label: 'Поврежден', color: 'warning' },
    validation: { flag: 'TIME_DRIFT', label: 'Расхождение времени', color: 'warning' },
  },
  {
    id: 43,
    time: '19.12.2026 15:00',
    timestamp: 1_797_692_400,
    action: 'return',
    toolName: 'Шуруповёрт',
    toolId: 'tool-2',
    employee: 'Петров Пётр',
    condition: { label: 'Исправен', color: 'success' },
    validation: { flag: 'VALID', label: 'Проверено', color: 'success' },
  },
];

describe('downloadJournalWorkbook', () => {
  let downloadedBlob: Blob | undefined;
  const anchor = { href: '', download: '', click: vi.fn(), remove: vi.fn() };

  afterEach(() => {
    anchor.click.mockClear();
    anchor.remove.mockClear();
    downloadedBlob = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function exportAndRead(rows: JournalRow[], companyName: string) {
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => {
        downloadedBlob = blob;
        return 'blob:test';
      }),
      revokeObjectURL: vi.fn(),
    });
    vi.stubGlobal('document', {
      createElement: vi.fn(() => anchor),
      body: { appendChild: vi.fn() },
    });
    vi.stubGlobal('window', { setTimeout: vi.fn() });

    downloadJournalWorkbook(rows, companyName);
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(anchor.remove).toHaveBeenCalledOnce();
    expect(downloadedBlob).toBeInstanceOf(Blob);

    const archive = unzipSync(new Uint8Array(await downloadedBlob!.arrayBuffer()));
    return Object.fromEntries(
      Object.entries(archive).map(([path, bytes]) => [path, strFromU8(bytes)]),
    );
  }

  it('exports every journal row, both action labels and all displayed fields', async () => {
    const files = await exportAndRead(sampleRows, 'ООО Ромашка');
    const sheet = files['xl/worksheets/sheet1.xml'];

    expect(sheet).toContain('42');
    expect(sheet).toContain('Выдача');
    expect(sheet).toContain('Возврат');
    expect(sheet).toContain('Перфоратор &amp; дрель &lt;A&gt;');
    expect(sheet).toContain('Иванов &quot;Иван&quot;');
    expect(sheet).toContain('Расхождение времени');
    expect(sheet).toContain('TIME_DRIFT');
    expect(sheet).toContain('<autoFilter ref="A1:H3"/>');
    expect(sheet).toContain('topLeftCell="A2"');
  });

  it('includes company and service metadata, including the timezone', async () => {
    const files = await exportAndRead(sampleRows, 'ООО Ромашка');
    const workbook = files['xl/workbook.xml'];
    const metadata = files['xl/worksheets/sheet2.xml'];

    expect(workbook).toContain('Журнал ООО Ромашка');
    expect(workbook).toContain('О сервисе');
    expect(metadata).toContain('AccountThis');
    expect(metadata).toContain('ООО Ромашка');
    expect(metadata).toContain('GET /api/logs');
    expect(metadata).toContain('Количество записей');
    expect(metadata).toMatch(/GMT[+-]\d{2}:\d{2}/);
  });

  it('exports an empty journal without an invalid filter range', async () => {
    const files = await exportAndRead([], 'Компания');
    const sheet = files['xl/worksheets/sheet1.xml'];

    expect(sheet).toContain('ID записи');
    expect(sheet).not.toContain('<autoFilter');
    expect(files['xl/worksheets/sheet2.xml']).toContain('Количество записей');
  });

  it('removes Excel-forbidden characters from the worksheet name', async () => {
    const files = await exportAndRead([], 'Компания/Очень:Длинное*Название');
    const workbook = files['xl/workbook.xml'];

    expect(workbook).not.toContain('/Очень:');
    expect(workbook).not.toContain('*');
    const name = workbook.match(/<sheet name="([^"]+)"/)?.[1] ?? '';
    expect(name.length).toBeLessThanOrEqual(31);
  });
});
