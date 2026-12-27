import assert from "node:assert/strict";
import { test } from "node:test";

const { parseBackup, saveBackup } = await import("@/lib/backup");

const importBackup = async (db, data, mode) =>
  saveBackup(db, await parseBackup(data), mode);

// 途中で失敗したら元に戻る、Dexie のトランザクションの代わり
function fakeDb(rows) {
  const db = {
    rows: [...rows],
    products: {
      clear: async () => void (db.rows = []),
      add: async (row) => {
        if (row.id && db.rows.some((r) => r.id === row.id)) throw new Error("ConstraintError");
        db.rows.push(row);
      },
      bulkAdd: async (list) => {
        for (const row of list) await db.products.add(row);
      },
    },
    transaction: async (_mode, _table, run) => {
      const before = [...db.rows];
      try {
        await run();
      } catch (error) {
        db.rows = before;
        throw error;
      }
    },
  };
  return db;
}

const mine = { id: 1, name: "元の商品" };
const item = (changes = {}) => ({
  id: 5,
  purchasedAt: "2026-01-02",
  productCode: "001",
  name: "皿",
  price: 1200,
  quantity: 2,
  currency: "JPY",
  ...changes,
});

test("1 件でも正しくなければ、元の商品を消さずに止める", async () => {
  for (const bad of [
    null,
    item({ name: ["皿"] }),
    item({ price: "高い" }),
    item({ purchasedAt: "きのう" }),
    item({ quantity: "たくさん" }),
    item({ image: "data:broken" }),
  ]) {
    for (const mode of ["replace", "add"]) {
      const db = fakeDb([mine]);
      await assert.rejects(importBackup(db, [item(), bad], mode), JSON.stringify(bad));
      assert.deepEqual(db.rows, [mine]);
    }
  }
});

test("ID が重なるバックアップで置き換えても、元の商品が残る", async () => {
  const db = fakeDb([mine]);
  await assert.rejects(importBackup(db, [item(), item()], "replace"));
  assert.deepEqual(db.rows, [mine]);
});

test("書き込みの途中で失敗しても、元の商品が残る", async () => {
  const db = fakeDb([mine]);
  db.products.add = async () => {
    throw new Error("QuotaExceededError");
  };
  await assert.rejects(importBackup(db, [item()], "replace"));
  assert.deepEqual(db.rows, [mine]);
});

test("画像は通常の保存と同じ ArrayBuffer で保存する", async () => {
  const db = fakeDb([]);
  await importBackup(db, [item({ image: "data:image/jpeg;base64,AQID" })], "replace");
  assert.ok(db.rows[0].image instanceof ArrayBuffer);
  assert.deepEqual([...new Uint8Array(db.rows[0].image)], [1, 2, 3]);
});

test("置き換えは ID を保ち、追加は元の商品を残して新しい ID にする", async () => {
  const replaced = fakeDb([mine]);
  await importBackup(replaced, [item()], "replace");
  assert.deepEqual(replaced.rows, [{ ...item(), image: null }]);

  const added = fakeDb([mine]);
  await importBackup(added, [item({ id: 1 })], "add");
  assert.equal(added.rows.length, 2);
  assert.equal("id" in added.rows[1], false);
});

test("日付や商品番号が無い前のバックアップも読み込める", async () => {
  const db = fakeDb([]);
  await importBackup(db, [{ name: "皿", price: 1200 }], "replace");
  assert.equal(db.rows[0].purchasedAt, "");
  assert.equal(db.rows[0].productCode, "");
  assert.equal(db.rows[0].currency, "JPY");
});

test("商品名や価格の無い商品も、欠けたまま読み込める", async () => {
  for (const blank of [undefined, null, ""]) {
    const db = fakeDb([]);
    await importBackup(db, [item({ name: blank, price: blank }), item({ id: 6 })], "replace");
    assert.equal(db.rows.length, 2);
    assert.equal(db.rows[0].name, "");
    assert.equal(db.rows[0].price, undefined);
  }
});

test("年が 5 桁や 6 桁の日付も、そのまま読み込める", async () => {
  for (const purchasedAt of ["20260-01-02", "202601-01-02"]) {
    const db = fakeDb([]);
    await importBackup(db, [item({ purchasedAt })], "replace");
    assert.equal(db.rows[0].purchasedAt, purchasedAt);
  }
});
