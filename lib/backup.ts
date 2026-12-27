import type { db as productsDb } from "@/lib/db";
import type { Product } from "@/types/product";

export type ImportMode = "replace" | "add";

/** 画面にそのまま出せる、読み込めない理由 */
export class BackupError extends Error {}

const isBlank = (value: unknown) =>
  value === undefined || value === null || value === "";

function toNumber(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const number = value === "" ? NaN : Number(value);
  return Number.isFinite(number) ? number : null;
}

async function parseItem(value: unknown, position: number): Promise<Product> {
  const fail = (reason: string): never => {
    throw new BackupError(`${position}件目: ${reason}`);
  };
  if (typeof value !== "object" || value === null) {
    return fail("商品のデータではありません");
  }
  const item = value as Record<string, unknown>;

  // 前の版で保存できた、項目の欠けた商品も読み込めるよう、空は欠けたまま残す
  const name = isBlank(item.name) ? "" : item.name;
  if (typeof name !== "string") return fail("商品名が正しくありません");
  const price = isBlank(item.price) ? undefined : toNumber(item.price);
  if (price === null) return fail("価格が数値ではありません");
  const quantity = isBlank(item.quantity) ? undefined : toNumber(item.quantity);
  if (quantity === null) return fail("個数が数値ではありません");

  const purchasedAt = isBlank(item.purchasedAt) ? "" : item.purchasedAt;
  if (
    typeof purchasedAt !== "string" ||
    // 日付の入力欄では、6 桁までの年を入れられる
    !/^(\d{4,6}-\d{2}-\d{2})?$/.test(purchasedAt)
  ) {
    return fail("仕入れ日が正しくありません");
  }

  let image: ArrayBuffer | null = null;
  if (!isBlank(item.image)) {
    if (typeof item.image !== "string" || !item.image.startsWith("data:")) {
      return fail("画像を読み込めません");
    }
    try {
      image = await (await fetch(item.image)).arrayBuffer();
    } catch {
      return fail("画像を読み込めません");
    }
  }

  const product: Product = {
    purchasedAt,
    productCode: isBlank(item.productCode) ? "" : String(item.productCode),
    name,
    price,
    quantity,
    currency:
      typeof item.currency === "string" && item.currency ? item.currency : "JPY",
    image,
  };
  if (isBlank(item.id)) return product;
  if (!Number.isInteger(item.id)) return fail("ID が正しくありません");
  return { ...product, id: item.id as number };
}

/** 全件を確認してから返す。1 件でも正しくなければ BackupError */
export async function parseBackup(data: unknown): Promise<Product[]> {
  if (!Array.isArray(data)) {
    throw new BackupError("商品の一覧が入ったファイルではありません");
  }
  const products: Product[] = [];
  const ids = new Set<number>();
  for (const [index, value] of data.entries()) {
    const product = await parseItem(value, index + 1);
    if (product.id !== undefined) {
      if (ids.has(product.id)) {
        throw new BackupError(`${index + 1}件目: ID が重複しています`);
      }
      ids.add(product.id);
    }
    products.push(product);
  }
  return products;
}

/** 1 つのトランザクションで書き込む。途中で失敗したら、元のデータのまま残る */
export async function saveBackup(
  db: typeof productsDb,
  products: Product[],
  mode: ImportMode
): Promise<void> {
  await db.transaction("rw", db.products, async () => {
    if (mode === "replace") {
      await db.products.clear();
      await db.products.bulkAdd(products);
      return;
    }
    await db.products.bulkAdd(
      products.map((product) => {
        const added = { ...product };
        delete added.id;
        return added;
      })
    );
  });
}
