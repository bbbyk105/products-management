/** 使っている場所の日付を、日付の入力欄の形（YYYY-MM-DD）にする */
export function toDateInputValue(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
