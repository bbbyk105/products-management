"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Container,
  Row,
  Col,
  Button,
  Form,
  Card,
  Alert,
  Modal,
} from "react-bootstrap";
import {
  BackupError,
  parseBackup,
  saveBackup,
  type ImportMode,
} from "@/lib/backup";
import { db } from "@/lib/db";
import {
  compareByPurchasedAtDesc,
  comparePrice,
  exportFileName,
  getPrice,
  isInDateRange,
  matchesSearch,
  toCsv,
} from "@/lib/products";
import { Product, SortOrder, getCurrencySymbol } from "@/types/product";
import { blobToDataUrl } from "@/utils/imageUtils";
import ProductModal from "@/components/ProductModal";
import ProductTable from "@/components/ProductTable";

export default function Home() {
  const [products, setProducts] = useState<Product[]>([]);
  const [filteredProducts, setFilteredProducts] = useState<Product[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | undefined>();
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("purchasedAtDesc");
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [pendingImport, setPendingImport] = useState<Product[] | null>(null);
  const [importing, setImporting] = useState(false);

  // 商品を読み込む
  const loadProducts = useCallback(async () => {
    try {
      setLoading(true);
      const allProducts = await db.products.toArray();

      // ArrayBufferをBlobに変換してからData URLに変換
      const productsWithUrls = await Promise.all(
        allProducts.map(async (product) => {
          if (product.image) {
            let imageBlob: Blob | null = null;
            
            if (product.image instanceof Blob) {
              imageBlob = product.image;
            } else if (product.image instanceof ArrayBuffer) {
              // ArrayBufferをBlobに変換
              imageBlob = new Blob([product.image], { type: 'image/jpeg' });
            }
            
            if (imageBlob) {
              const imageUrl = await blobToDataUrl(imageBlob);
              return { ...product, image: imageBlob, imageUrl };
            }
          }
          return product;
        })
      );

      setProducts(productsWithUrls);
    } catch (error) {
      console.error("Error loading products:", error);
      alert("商品の読み込みに失敗しました");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  // フィルタリング・ソート・検索を適用
  useEffect(() => {
    // フィルタリングが変更されたら選択状態をクリア
    setSelectedIds(new Set());

    let filtered = [...products];

    // 検索（商品番号と商品名の部分一致）
    if (searchQuery) {
      filtered = filtered.filter((p) => matchesSearch(p, searchQuery));
    }

    // 日付フィルタ
    filtered = filtered.filter((p) => isInDateRange(p, dateFrom, dateTo));

    // ソート
    filtered.sort((a, b) => {
      switch (sortOrder) {
        case "purchasedAtDesc":
          return compareByPurchasedAtDesc(a, b);
        case "priceAsc":
          return comparePrice("asc")(a, b);
        case "priceDesc":
          return comparePrice("desc")(a, b);
        default:
          return 0;
      }
    });

    setFilteredProducts(filtered);
  }, [products, searchQuery, dateFrom, dateTo, sortOrder]);

  // BlobをIndexedDBで保存可能な形式に正規化（ArrayBufferに変換）
  const normalizeBlobForIndexedDB = async (image: Blob | ArrayBuffer | null): Promise<ArrayBuffer | null> => {
    if (!image) return null;
    
    // 既にArrayBufferの場合はそのまま返す
    if (image instanceof ArrayBuffer) {
      return image;
    }
    
    // Blobの場合はArrayBufferに変換
    if (!(image instanceof Blob)) {
      throw new Error(`予期しない型です: ${typeof image}`);
    }
    
    try {
      console.log('[保存前正規化] 開始:', {
        blobSize: image.size,
        blobType: image.type,
      });

      // BlobをArrayBufferに変換して保存
      // IndexedDBではArrayBufferの方が確実に保存できる
      const arrayBuffer = await image.arrayBuffer();
      
      console.log('[保存前正規化] 完了:', {
        arrayBufferSize: arrayBuffer.byteLength,
      });

      return arrayBuffer;
    } catch (error) {
      console.error("[保存前正規化] エラー詳細:", {
        error,
        errorType: typeof error,
        errorName: error instanceof Error ? error.name : 'N/A',
        errorMessage: error instanceof Error ? error.message : String(error),
        errorStack: error instanceof Error ? error.stack : 'N/A',
        blobSize: image.size,
        blobType: image.type,
      });
      throw error;
    }
  };

  // ArrayBufferをBlobに変換（表示用）
  const arrayBufferToBlob = (arrayBuffer: ArrayBuffer | null, type: string = 'image/jpeg'): Blob | null => {
    if (!arrayBuffer) return null;
    return new Blob([arrayBuffer], { type });
  };

  // 商品を保存
  const handleSave = async (productData: Omit<Product, "id" | "imageUrl">) => {
    try {
      console.log('[商品保存] 開始:', {
        productName: productData.name,
        hasImage: !!productData.image,
        imageSize: productData.image instanceof Blob ? productData.image.size : productData.image instanceof ArrayBuffer ? productData.image.byteLength : undefined,
        imageType: productData.image instanceof Blob ? productData.image.type : productData.image instanceof ArrayBuffer ? 'ArrayBuffer' : undefined,
      });

      // 画像BlobをArrayBufferに変換（IndexedDBで保存可能な形式に変換）
      const imageArrayBuffer = productData.image 
        ? await normalizeBlobForIndexedDB(productData.image) 
        : null;

      console.log('[商品保存] 画像変換完了:', {
        hasArrayBuffer: !!imageArrayBuffer,
        arrayBufferSize: imageArrayBuffer?.byteLength,
      });

      // ArrayBufferとして保存（型定義を一時的に拡張）
      const normalizedProductData: any = {
        ...productData,
        image: imageArrayBuffer, // ArrayBufferとして保存
      };

      console.log('[商品保存] データベースに保存開始');
      
      if (editingProduct?.id) {
        await db.products.update(editingProduct.id, normalizedProductData);
        console.log('[商品保存] 更新完了:', editingProduct.id);
      } else {
        const id = await db.products.add(normalizedProductData);
        console.log('[商品保存] 追加完了:', id);
      }
      
      await loadProducts();
      setEditingProduct(undefined);
      console.log('[商品保存] 完了');
    } catch (error) {
      console.error("[商品保存] エラー詳細:", {
        error,
        errorType: typeof error,
        errorName: error instanceof Error ? error.name : 'N/A',
        errorMessage: error instanceof Error ? error.message : String(error),
        errorStack: error instanceof Error ? error.stack : 'N/A',
        productName: productData.name,
        hasImage: !!productData.image,
      });
      throw error;
    }
  };

  // 商品を編集
  const handleEdit = (product: Product) => {
    setEditingProduct(product);
    setShowModal(true);
  };

  // 商品を削除
  const handleDelete = async (id: number) => {
    try {
      await db.products.delete(id);
      // 選択状態からも削除
      setSelectedIds((prev) => {
        const newSet = new Set(prev);
        newSet.delete(id);
        return newSet;
      });
      await loadProducts();
    } catch (error) {
      console.error("Error deleting product:", error);
      alert("削除に失敗しました");
    }
  };

  // 複数商品を削除
  const handleDeleteMultiple = async () => {
    if (selectedIds.size === 0) {
      alert("削除する商品を選択してください");
      return;
    }

    if (!confirm(`${selectedIds.size}件の商品を削除しますか？`)) {
      return;
    }

    try {
      await Promise.all(
        Array.from(selectedIds).map((id) => db.products.delete(id))
      );
      setSelectedIds(new Set());
      await loadProducts();
    } catch (error) {
      console.error("Error deleting products:", error);
      alert("削除に失敗しました");
    }
  };

  // 商品の選択状態を変更
  const handleSelect = (id: number, selected: boolean) => {
    setSelectedIds((prev) => {
      const newSet = new Set(prev);
      if (selected) {
        newSet.add(id);
      } else {
        newSet.delete(id);
      }
      return newSet;
    });
  };

  // 全選択/全解除
  const handleSelectAll = (selected: boolean) => {
    if (selected) {
      const allIds = new Set(
        filteredProducts
          .map((p) => p.id)
          .filter((id): id is number => id !== undefined)
      );
      setSelectedIds(allIds);
    } else {
      setSelectedIds(new Set());
    }
  };

  // モーダルを閉じる
  const handleCloseModal = () => {
    setShowModal(false);
    setEditingProduct(undefined);
  };

  // モーダルを開く（新規追加）
  const handleAddNew = () => {
    setEditingProduct(undefined);
    setShowModal(true);
  };

  // JSONエクスポート
  const handleExportJSON = async () => {
    try {
      const allProducts = await db.products.toArray();
      const exportData = await Promise.all(
        allProducts.map(async (product) => {
          const data: {
            id?: number;
            purchasedAt: string;
            productCode: string;
            name: string;
            price?: number;
            quantity?: number;
            currency?: string;
            image?: string;
          } = {
            id: product.id,
            purchasedAt: product.purchasedAt,
            productCode: product.productCode,
            name: product.name,
            price: getPrice(product),
            quantity: product.quantity,
            currency: product.currency || "JPY",
          };
          if (product.image) {
            let imageBlob: Blob | null = null;
            if (product.image instanceof ArrayBuffer) {
              imageBlob = new Blob([product.image], { type: 'image/jpeg' });
            } else if (product.image instanceof Blob) {
              imageBlob = product.image;
            }
            if (imageBlob) {
              data.image = await blobToDataUrl(imageBlob);
            }
          }
          return data;
        })
      );

      const json = JSON.stringify(exportData, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = exportFileName("products-backup", "json");
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error exporting JSON:", error);
      alert("エクスポートに失敗しました");
    }
  };

  // JSONインポート（全件を確認してから、追加か置き換えかを選んでもらう）
  const handleImportJSON = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;

    try {
      setPendingImport(await parseBackup(JSON.parse(await file.text())));
    } catch (error) {
      console.error("Error reading JSON:", error);
      const reason =
        error instanceof BackupError
          ? error.message
          : "JSONファイルとして読み取れません";
      alert(`インポートできませんでした。データは変わっていません。\n${reason}`);
    } finally {
      // ファイル入力のリセット
      input.value = "";
    }
  };

  const handleConfirmImport = async (mode: ImportMode) => {
    if (!pendingImport) return;
    try {
      setImporting(true);
      await saveBackup(db, pendingImport, mode);
      setPendingImport(null);
      await loadProducts();
      alert("インポートが完了しました");
    } catch (error) {
      console.error("Error importing JSON:", error);
      alert("インポートに失敗しました。データは変わっていません。");
    } finally {
      setImporting(false);
    }
  };

  // CSVエクスポート
  const handleExportCSV = async () => {
    try {
      const allProducts = await db.products.toArray();
      const csvContent = toCsv(allProducts);

      // BOMを追加してExcelで正しく表示されるようにする
      const bom = "\uFEFF";
      const blob = new Blob([bom + csvContent], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = exportFileName("products", "csv");
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error exporting CSV:", error);
      alert("CSVエクスポートに失敗しました");
    }
  };

  return (
    <Container fluid className="py-3 py-md-4 px-3 px-md-4">
      <Row>
        <Col>
          <h1 className="mb-3 mb-md-4 h3 h-md-2">仕入れ商品管理</h1>

          <Alert variant="info" className="small mb-3 mb-md-4">
            ⚠️
            このアプリはブラウザに保存されます。消える可能性があるのでExport推奨
          </Alert>

          {/* 操作ボタン */}
          <div className="mb-3 mb-md-4 d-flex flex-column flex-md-row flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={handleAddNew}
              className="w-100 w-md-auto"
              size="sm"
              style={{ maxWidth: "200px" }}
            >
              + 商品を追加
            </Button>
            <Button
              variant="success"
              onClick={handleExportJSON}
              className="w-100 w-md-auto"
              size="sm"
              style={{ maxWidth: "200px" }}
            >
              JSONエクスポート
            </Button>
            <label
              className="btn btn-success btn-sm mb-0 w-100 w-md-auto"
              style={{ maxWidth: "200px" }}
            >
              JSONインポート
              <input
                type="file"
                accept=".json"
                onChange={handleImportJSON}
                style={{ display: "none" }}
              />
            </label>
            <Button
              variant="info"
              onClick={handleExportCSV}
              className="w-100 w-md-auto"
              size="sm"
              style={{ maxWidth: "200px" }}
            >
              CSVエクスポート
            </Button>
          </div>

          {/* 検索・フィルタ・ソート */}
          <Card className="mb-3 mb-md-4">
            <Card.Body className="p-3 p-md-4">
              <Row className="g-3">
                <Col xs={12} md={4}>
                  <Form.Label className="small fw-bold">
                    検索（商品番号・商品名）
                  </Form.Label>
                  <Form.Control
                    type="text"
                    placeholder="検索..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    size="sm"
                    className="md-size-normal"
                  />
                </Col>
                <Col xs={6} md={3}>
                  <Form.Label className="small fw-bold">開始日</Form.Label>
                  <Form.Control
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    size="sm"
                    className="md-size-normal"
                  />
                </Col>
                <Col xs={6} md={3}>
                  <Form.Label className="small fw-bold">終了日</Form.Label>
                  <Form.Control
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    size="sm"
                    className="md-size-normal"
                  />
                </Col>
                <Col xs={12} md={2}>
                  <Form.Label className="small fw-bold">並び替え</Form.Label>
                  <Form.Select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                    size="sm"
                    className="md-size-normal"
                  >
                    <option value="purchasedAtDesc">
                      仕入れ日（新しい順）
                    </option>
                    <option value="priceAsc">価格（安い順）</option>
                    <option value="priceDesc">価格（高い順）</option>
                  </Form.Select>
                </Col>
              </Row>
            </Card.Body>
          </Card>

          {/* 商品一覧 */}
          {loading ? (
            <div className="text-center py-5">
              <div className="spinner-border" role="status">
                <span className="visually-hidden">読み込み中...</span>
              </div>
            </div>
          ) : (
            <>
              <div className="mb-2 mb-md-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                <strong className="small">
                  表示件数: {filteredProducts.length}件
                  {selectedIds.size > 0 && (
                    <span className="text-primary ms-2">
                      （{selectedIds.size}件選択中）
                    </span>
                  )}
                </strong>
                {selectedIds.size > 0 && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={handleDeleteMultiple}
                    className="w-100 w-md-auto"
                  >
                    選択した商品を削除 ({selectedIds.size})
                  </Button>
                )}
              </div>
              <ProductTable
                products={filteredProducts}
                selectedIds={selectedIds}
                onSelect={handleSelect}
                onSelectAll={handleSelectAll}
                onEdit={handleEdit}
                onDelete={handleDelete}
              />
            </>
          )}

          {/* モーダル */}
          <ProductModal
            show={showModal}
            onHide={handleCloseModal}
            onSave={handleSave}
            product={editingProduct}
          />

          <Modal
            show={pendingImport !== null}
            onHide={() => {
              if (!importing) setPendingImport(null);
            }}
            centered
          >
            <Modal.Header closeButton>
              <Modal.Title className="h5">JSONインポート</Modal.Title>
            </Modal.Header>
            <Modal.Body>
              {pendingImport?.length ?? 0}件の商品をインポートします。
              {products.length > 0 &&
                `「置き換え」を選ぶと、今の商品${products.length}件は削除されます。`}
            </Modal.Body>
            <Modal.Footer>
              <Button
                variant="secondary"
                onClick={() => setPendingImport(null)}
                disabled={importing}
              >
                キャンセル
              </Button>
              <Button
                variant="outline-danger"
                onClick={() => handleConfirmImport("replace")}
                disabled={importing}
              >
                置き換え
              </Button>
              <Button
                variant="primary"
                onClick={() => handleConfirmImport("add")}
                disabled={importing}
              >
                追加
              </Button>
            </Modal.Footer>
          </Modal>
        </Col>
      </Row>
    </Container>
  );
}
