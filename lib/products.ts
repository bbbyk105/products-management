import { toDateInputValue } from "@/lib/date";
import type { Product } from "@/types/product";

/** 新しい順。日付の無い商品は最後にする */
export function compareByPurchasedAtDesc(a: Product, b: Product): number {
  return (b.purchasedAt ?? "").localeCompare(a.purchasedAt ?? "");
}

/** 価格。無い（数値として保存されていない）ときは undefined */
export function getPrice(product: Product): number | undefined {
  const { price } = product;
  return price === undefined || price === null || Number.isNaN(price) ? undefined : price;
}

/** 価格の順。価格の無い商品はどちらの順でも最後にする */
export const comparePrice =
  (order: "asc" | "desc") =>
  (a: Product, b: Product): number => {
    const [priceA, priceB] = [getPrice(a), getPrice(b)];
    if (priceA === undefined || priceB === undefined) {
      return Number(priceA === undefined) - Number(priceB === undefined);
    }
    return order === "asc" ? priceA - priceB : priceB - priceA;
  };

/** 商品番号と商品名の部分一致 */
export function matchesSearch(product: Product, query: string): boolean {
  const text = query.toLowerCase();
  return [product.productCode, product.name].some((value) =>
    String(value ?? "").toLowerCase().includes(text),
  );
}

/** from・to は空なら絞り込まない。絞り込むときは、日付の無い商品を出さない */
export function isInDateRange(product: Product, from: string, to: string): boolean {
  if (!from && !to) return true;
  const date = product.purchasedAt;
  return Boolean(date) && (!from || date >= from) && (!to || date <= to);
}

/** 書き出すファイルの名前 */
export function exportFileName(name: string, extension: string, now = new Date()): string {
  return `${name}-${toDateInputValue(now)}.${extension}`;
}

function quoteCsv(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** 文字の列。表計算で式と見なされる文字で始まるときは、先頭に ' を付けて文字として扱わせる */
function textCell(value: string | undefined): string {
  const text = value ?? "";
  return quoteCsv(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);
}

export function toCsv(products: Product[]): string {
  const headers = ["仕入れ日", "商品番号", "商品名", "個数", "価格", "通貨"];
  const rows = products.map((product) => [
    textCell(product.purchasedAt),
    textCell(product.productCode),
    textCell(product.name),
    quoteCsv(product.quantity ? String(product.quantity) : ""),
    quoteCsv(getPrice(product)?.toLocaleString() ?? ""),
    textCell(product.currency || "JPY"),
  ]);
  return [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
}
