export type Role = 'customer' | 'staff' | 'admin' | 'catalogue';
export const UNITS = ['KG', 'CTN', 'PCS', 'BOX', 'PACK'] as const;
export const ORDER_STATUS = [
  'Pending',
  'Accepted',
  'Preparing',
  'Ready',
  'Out For Delivery',
  'Delivered',
  'Cancelled',
] as const;
export interface PriceSlab {
  /** 'CTN' for a carton slab; pieces when left out (slabs made before cartons). */
  unit?: 'PCS' | 'CTN';
  minQty: number;
  price: number;
}
export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  category: string;
  imageUrl: string;
  stock: number;
  unit: string;
  retailPrice: number;
  promoPrice?: number;
  staffPrice?: number;
  priceSlabs?: PriceSlab[];
  /** 'erp' when the ERP manages the visitor slabs (edit them there). */
  priceSlabsFrom?: string;
  /** Pieces per carton (2+) and the visitor carton price: sold by the carton online. */
  ctnSize?: number;
  ctnPrice?: number;
  /** Sold by the carton only on the website (no single pieces, for anyone). */
  cartonOnly?: boolean;
  purchasePrice?: number;
  minPricePcs?: number;
  minPriceCtn?: number;
  status: 'active' | 'hidden';
  /** Set by the ERP link (stfm-sales): name, photo, price and stock come from the ERP. */
  erpManaged?: boolean;
  erpProductId?: string;
  /** Details shoppers look for (set in the shop's admin; the ERP sync leaves them). */
  brand?: string;
  packSize?: string;
  origin?: string;
  halal?: boolean;
  /** Shown in New arrivals (also every product added in the last weeks). */
  newArrival?: boolean;
  arrivedAt?: TimestampLike | null;
  storage?: '' | 'frozen' | 'chilled' | 'ambient';
  /** Barcodes (EAN/UPC digits) from the ERP, for search and the camera scan. */
  barcodes?: string[];
  /** Fewest pieces a customer may order (cartons count as their pieces); 0 = no minimum. */
  minQty?: number;
}
export interface Settings {
  /** Reorder reminders (functions/reorder.js): push on unless off; WhatsApp through the ERP. */
  reorder?: {enabled?: boolean; whatsapp?: boolean};
  /** Loyalty points (functions/loyalty.js): earn on delivered orders, spend at checkout. */
  loyalty?: {
    enabled?: boolean;
    earnRate?: number;
    redeemRate?: number;
    minRedeem?: number;
    maxShare?: number;
    /** Points for each side when a referred business's first order is delivered. */
    referralPoints?: number;
  };
  companyName: string;
  whatsappNumber: string;
  lowStockThreshold: number;
  currency: string;
  logoUrl?: string;
  supportEmail?: string;
  supportPhone?: string;
  /** Shop / warehouse address, shown in the footer. */
  address?: string;
  /** Google Maps link for "Get directions" (https only). */
  mapUrl?: string;
  /** DuitNow QR payment at checkout: the QR image and the bank details shown with it. */
  qrImageUrl?: string;
  /** Google Analytics 4 measurement ID (G-…) and Meta Pixel ID: Admin → Settings → Marketing. */
  /** Online payment (Billplz) offered at checkout; keys in private/billplz. */
  onlinePay?: boolean;
  gaId?: string;
  metaPixelId?: string;
  bankName?: string;
  bankAccount?: string;
  accountName?: string;
  /** Opening hours, shown on Contact (free text, e.g. "Mon–Sat 8am–6pm"). */
  hours?: string;
  /** Your own "About us" text (blank: the shop's standard one). */
  aboutText?: string;
  /** Delivery rules (functions/delivery.js): minimum order for delivery, delivery weekdays (0 = Sunday; none = every day) and the daily cut-off hour. */
  minOrder?: number;
  deliveryDays?: number[];
  cutoffHour?: number;
  /** Delivery time slots for Standard delivery; max = orders a slot takes per day (0 = no limit). */
  deliverySlots?: {from: string; to: string; max?: number}[];
  /** Delivery fee, by postcode area (feeZones, first match), free above freeDeliveryOver. */
  deliveryFee?: number;
  freeDeliveryOver?: number;
  feeZones?: {name?: string; postcodes: string; fee: number}[];
  /** Only deliver to the postcodes in feeZones. */
  zonesOnly?: boolean;
  /** Languages customers may choose (besides English), once a native speaker checked them. */
  languages?: string[];
}

/** A Firestore Timestamp as read by the web SDK, or missing while a server timestamp is pending. */
export interface TimestampLike {
  toDate: () => Date;
}

export interface OrderItem {
  sku: string;
  name: string;
  qty: number;
  unit: string;
  price: number;
  /** Carton lines: qty cartons of ctnSize pieces each. */
  byCarton?: boolean;
  ctnSize?: number;
  pieces?: number;
  /** If out of stock: replace with similar, call first, or leave out. */
  substitute?: 'similar' | 'call' | 'refund';
}

/** Delivery or pickup details, as cleaned by the createOrder function. */
export interface OrderDelivery {
  name?: string;
  phone?: string;
  company?: string;
  address?: string;
  city?: string;
  state?: string;
  postcode?: string;
  date?: string;
  time?: string;
  collector?: string;
  collectorPhone?: string;
  vehicle?: string;
  instructions?: string;
  notes?: string;
  reason?: string;
  /** The delivery time slot id (e.g. '0900-1200'); time then holds its label. */
  slot?: string;
}

export interface Order {
  id: string;
  customer: {name: string; phone: string; company?: string};
  method: string;
  delivery?: OrderDelivery;
  /** How the customer pays: cash on delivery, or DuitNow QR with their reference and receipt photo. */
  payment?: {
    method: 'cod' | 'qr' | 'online' | 'credit';
    ref?: string;
    receiptPath?: string;
    status?: string;
    billId?: string;
    paidAt?: string;
  };
  /** Loyalty points used (and what they took off), and points earned once delivered. */
  points?: {used: number; value: number};
  loyaltyEarned?: number;
  /** Paid from account credit (functions/store-credit.js), and what is left to pay. */
  creditApplied?: number;
  toPay?: number;
  /** A voucher used at checkout: total is after it, subtotal the goods. */
  discount?: {code: string; amount: number; label: string};
  subtotal?: number;
  /** The delivery fee in the total (amount 0 when free delivery applied). */
  deliveryFee?: {amount: number; zone?: string; free?: boolean};
  items: OrderItem[];
  total: number;
  currency?: string;
  status: (typeof ORDER_STATUS)[number];
  placedBy?: string;
  customerUid?: string;
  message?: string;
  erpOrderId?: string;
  /** Urgent delivery by rented transport: the quote, copied from the ERP. */
  urgent?: {state?: string; charge?: number; transporter?: string; at?: string};
  createdAt?: TimestampLike | null;
}

export interface Banner {
  id: string;
  imageUrl: string;
  title?: string;
  active: boolean;
  order: number;
}
