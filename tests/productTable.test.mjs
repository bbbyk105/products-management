import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const { default: ProductTable } = await import("@/components/ProductTable");

const render = (product) =>
  renderToStaticMarkup(
    createElement(ProductTable, { products: [product], selectedIds: new Set() }),
  );

test("商品名・価格・日付・商品番号の無い商品は、一覧で未入力と分かる", () => {
  for (const price of [undefined, null, NaN]) {
    const html = render({ id: 1, price, currency: "JPY", image: null });
    // スマホと PC の表示に 4 項目ずつ
    assert.equal(html.match(/未入力/g)?.length, 8);
    assert.doesNotMatch(html, /¥/);
  }
});

test("そろっている商品には未入力を出さない", () => {
  const html = render({
    id: 1,
    purchasedAt: "2026-01-02",
    productCode: "001",
    name: "皿",
    price: 0,
    currency: "JPY",
    image: null,
  });
  assert.doesNotMatch(html, /未入力/);
  assert.match(html, /¥0/);
});
