import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TZ = "Asia/Tokyo";
const { toDateInputValue } = await import("@/lib/date");
const { compareByPurchasedAtDesc, comparePrice, exportFileName, isInDateRange, matchesSearch, toCsv } =
  await import("@/lib/products");

const product = (changes = {}) => ({
  purchasedAt: "2026-01-02",
  productCode: "001",
  name: "皿",
  price: 1200,
  quantity: 2,
  currency: "JPY",
  image: null,
  ...changes,
});

test("日付の初期値は、使っている場所の今日にする", () => {
  assert.equal(toDateInputValue(new Date("2026-01-02T00:30:00+09:00")), "2026-01-02");
  assert.equal(toDateInputValue(new Date("2026-01-02T23:30:00+09:00")), "2026-01-02");
});

test("日付の無い商品があっても、新しい順に並べられる", () => {
  const list = [
    product({ purchasedAt: undefined }),
    product({ purchasedAt: "2026-01-01" }),
    product({ purchasedAt: "2026-01-03" }),
  ];
  assert.deepEqual(
    list.sort(compareByPurchasedAtDesc).map((p) => p.purchasedAt),
    ["2026-01-03", "2026-01-01", undefined],
  );
});

test("CSV はどの列の区切り・引用符・改行も崩れない", () => {
  const [, row] = toCsv([
    product({ productCode: "A,1", name: '大"皿"', currency: "J,PY" }),
  ]).split("\n");
  assert.equal(row, '"2026-01-02","A,1","大""皿""","2","1,200","J,PY"');
  assert.match(toCsv([product({ name: "上\n下" })]), /"上\n下"/);
});

test("CSV の文字の列は、表計算の式として動かない", () => {
  for (const name of ["=1+1", "+1", "-1", "@A1", "\t=1"]) {
    assert.ok(toCsv([product({ name })]).includes(`"'${name}"`), name);
  }
  assert.ok(toCsv([product({ productCode: "=1+1" })]).includes(`"'=1+1"`));
});

test("CSV は日付や商品番号が無くても出せる", () => {
  const csv = toCsv([product({ purchasedAt: undefined, productCode: undefined })]);
  assert.match(csv, /\n"","","皿"/);
});

test("書き出すファイルの名前は、使っている場所の今日にする", () => {
  assert.equal(
    exportFileName("products-backup", "json", new Date("2026-01-02T00:30:00+09:00")),
    "products-backup-2026-01-02.json",
  );
});

test("商品番号や商品名の無い商品があっても検索できる", () => {
  const list = [
    product({ name: undefined, productCode: "A1" }),
    product({ productCode: undefined }),
    product({ name: undefined, productCode: undefined }),
  ];
  assert.deepEqual(list.filter((p) => matchesSearch(p, "a1")), [list[0]]);
  assert.deepEqual(list.filter((p) => matchesSearch(p, "皿")), [list[1]]);
});

test("価格の無い商品は、どちらの順でも最後に並べる", () => {
  const list = [undefined, 300, null, 100, NaN].map((price) => product({ price }));
  const prices = (compare) => [...list].sort(compare).map((p) => p.price);
  assert.deepEqual(prices(comparePrice("asc")).slice(0, 2), [100, 300]);
  assert.deepEqual(prices(comparePrice("desc")).slice(0, 2), [300, 100]);
});

test("CSV は価格や商品名が無くても空のまま出せる", () => {
  for (const price of [undefined, null, NaN]) {
    const [, row] = toCsv([product({ name: undefined, price })]).split("\n");
    assert.equal(row, '"2026-01-02","001","","2","","JPY"');
  }
});

test("日付の無い商品は、日付で絞り込むと出さない", () => {
  for (const purchasedAt of ["", undefined]) {
    const p = product({ purchasedAt });
    assert.equal(isInDateRange(p, "", ""), true);
    assert.equal(isInDateRange(p, "2026-01-01", ""), false);
    assert.equal(isInDateRange(p, "", "2026-01-03"), false);
  }
  assert.equal(isInDateRange(product(), "2026-01-02", "2026-01-02"), true);
  assert.equal(isInDateRange(product(), "2026-01-03", ""), false);
  assert.equal(isInDateRange(product(), "", "2026-01-01"), false);
});
