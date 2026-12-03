export type ProductLifecycleStatus =
  | "draft"
  | "pending_review"
  | "rejected"
  | "active"
  | "inactive"
  | "archived";

export type ProductAvailabilityStatus =
  | "available"
  | "unavailable"
  | "out_of_stock"
  | "reserved"
  | "made_to_order"
  | "in_stock"
  | "low_stock"
  | "custom_order"
  | "on_enquiry";

export type ProductStockMode =
  | "standard"
  | "made_to_order"
  | "custom_order"
  | "on_enquiry"
  | "unquantified";

export type InventoryMovementType =
  | "initial_seed"
  | "restock"
  | "manual_adjustment"
  | "damage_loss"
  | "branch_transfer_in"
  | "branch_transfer_out"
  | "reservation_hold"
  | "reservation_release";

export interface CatalogueInventoryPolicyConfig {
  lowStockThresholdDefault: number;
  requireModerationBeforePublish: boolean;
  requireCategoryForPublish: boolean;
  requireImageForPublish: boolean;
  allowPublicDisplayWhenOutOfStock: boolean;
  autoDeriveAvailabilityFromInventory: boolean;
  policyStatus: string;
}

export interface ProductInventoryItemDTO {
  id: string;
  shopId: string;
  productId: string;
  branchId: string | null;
  branchName: string | null;
  branchStatus: string | null;
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
  lowStockThreshold: number | null;
  effectiveLowStockThreshold: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  binLocation: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductInventorySummaryDTO {
  trackInventory: boolean;
  stockMode: ProductStockMode;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  locationCount: number;
  branchCount: number;
  unassignedOnHand: number;
  unassignedAvailable: number;
  lowStockLocationCount: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  derivedAvailabilityStatus: ProductAvailabilityStatus | null;
}

export interface InventoryMovementDTO {
  id: string;
  shopId: string;
  productId: string;
  inventoryItemId: string;
  branchId: string | null;
  branchName: string | null;
  movementType: InventoryMovementType;
  quantityDelta: number;
  reservedDelta: number;
  beforeOnHand: number;
  afterOnHand: number;
  beforeReserved: number;
  afterReserved: number;
  reason: string;
  referenceCode: string | null;
  actorId: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface InventoryBranchOptionDTO {
  id: string;
  name: string;
  locality: string | null;
  city: string | null;
  status: "active" | "inactive";
  isPrimary: boolean;
}

export interface ProductInventoryWorkspaceDTO {
  product: {
    id: string;
    shopId: string;
    title: string;
    sku: string | null;
    status: string;
    availabilityStatus: string;
    trackInventory: boolean;
    stockMode: ProductStockMode;
  };
  policy: CatalogueInventoryPolicyConfig;
  summary: ProductInventorySummaryDTO;
  items: ProductInventoryItemDTO[];
  movements: InventoryMovementDTO[];
  branches: InventoryBranchOptionDTO[];
}

export interface ShopInventoryOverviewItemDTO {
  productId: string;
  title: string;
  sku: string | null;
  status: string;
  availabilityStatus: string;
  trackInventory: boolean;
  stockMode: ProductStockMode;
  categoryName: string | null;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  branchCount: number;
  lowStockLocationCount: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  locations: ProductInventoryItemDTO[];
}

