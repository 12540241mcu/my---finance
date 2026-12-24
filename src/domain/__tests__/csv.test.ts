import { describe, expect, it } from 'vitest';
import { buildCsvContent, escapeCsvCell } from '@/lib/csv';

describe('csv UTF-8 BOM 與 RFC-4180 跳脫', () => {
  it('正確處理逗號、雙引號與換行字元', () => {
    expect(escapeCsvCell('午餐, 咖啡')).toBe('"午餐, 咖啡"');
    expect(escapeCsvCell('備註 "特價"')).toBe('"備註 ""特價"""');
    expect(escapeCsvCell('第一行\n第二行')).toBe('"第一行\n第二行"');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('產出含 UTF-8 BOM 的 Excel 相容 CSV', () => {
    const csv = buildCsvContent(
      ['日期', '備註', '金額'],
      [['2026-12-24', '咖啡,拿鐵', 120]],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe('\uFEFF日期,備註,金額\r\n2026-12-24,"咖啡,拿鐵",120\r\n');
  });
});
