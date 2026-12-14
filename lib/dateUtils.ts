/** 日期工具：相機回報／快速輸入共用 */

export const getLocalDateString = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getMondayOfWeek = (d: Date): Date => {
  const date = new Date(d);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
};

export const getWeekDays = (monday: Date): Date[] => {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
};

export const getMonthGrid = (year: number, month: number): Date[] => {
  const firstDay = new Date(year, month, 1);
  const firstDayOfWeek = firstDay.getDay();
  const startOffset = firstDayOfWeek === 0 ? -6 : 1 - firstDayOfWeek;
  const start = new Date(year, month, 1 + startOffset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
};

export const addDays = (d: Date, n: number): Date => {
  const result = new Date(d);
  result.setDate(result.getDate() + n);
  return result;
};

export const formatWeekRange = (monday: Date): string => {
  const sunday = addDays(monday, 6);
  return `${monday.getMonth() + 1}/${monday.getDate()} ~ ${sunday.getMonth() + 1}/${sunday.getDate()}`;
};

export const getDayOfWeekStr = (date: Date) =>
  ['日', '一', '二', '三', '四', '五', '六'][date.getDay()];

export const formatSelectedDateFull = (dateStr: string) => {
  const [y, m, d] = dateStr.split('-');
  const dateObj = new Date(Number(y), Number(m) - 1, Number(d));
  const wd = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][dateObj.getDay()];
  return `${y}年${Number(m)}月${Number(d)}日 ${wd}`;
};

/**
 * 民國年日期：115.7.19（年.月.日，月日不補零）
 * 西元 − 1911
 */
export const formatRocDate = (input: Date | string): string => {
  let date: Date;
  if (typeof input === 'string') {
    const [y, m, d] = input.split('-').map(Number);
    date = new Date(y, (m || 1) - 1, d || 1);
  } else {
    date = input;
  }
  const rocYear = date.getFullYear() - 1911;
  return `${rocYear}.${date.getMonth() + 1}.${date.getDate()}`;
};
export function formatYearMonthDay(timestamp: number) {
  return getLocalDateString(new Date(timestamp));
}

export function replaceTimestampDate(timestamp: number, day: string) {
  const [year, month, date] = day.split('-').map(Number);
  const result = new Date(timestamp);
  result.setFullYear(year, month - 1, date);
  return result.getTime();
}
