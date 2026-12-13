/** Shared by the (client) product form and the (server) pages that render it. */

export type ProductFormValues = {
  name: string;
  sku: string;
  barcode: string;
  categoryId: string;
  unit: string;
  packSize: string;
  costPrice: string;
  sellingPrice: string;
  minSellingPrice: string;
  taxable: boolean;
  reorderLevel: string;
  description: string;
};

export const EMPTY_PRODUCT: ProductFormValues = {
  name: "",
  sku: "",
  barcode: "",
  categoryId: "",
  unit: "pcs",
  packSize: "1",
  costPrice: "",
  sellingPrice: "",
  minSellingPrice: "",
  taxable: false,
  reorderLevel: "0",
  description: "",
};
