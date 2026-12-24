// The eCom DTOs: plain data, money pre-formatted, images as https URLs. Every stack renders from
// these; nothing here is a raw Wix entity.

/** One sellable item of a catalog collection (a CMS collection with the Catalog plugin). */
export interface CatalogItem {
  /** The data item's id: the `catalogItemId` a cart line references. */
  id: string;
  /** The collection the item lives in: sent beside the id on every add. */
  collectionId: string;
  name: string;
  /** Plain text; "" when none. */
  description: string;
  /** Formatted price in the site currency ("$18.50"); the bare number when the currency is unknown. */
  price: string;
  /** The price as a number, for sorting and filtering only. */
  priceAmount: number;
  /** "" when the item has no image. */
  imageUrl: string;
  /** "" when none. */
  sku: string;
  /** The units left; null when the item carries no quantity (a catalog that does not track stock). */
  availableQuantity: number | null;
  /** False when the quantity is 0. The cart has the last word: Wix refuses an add over the stock. */
  inStock: boolean;
}

export interface CatalogQuery {
  /** The collection to read; default "Catalog" (the seed's default). */
  collectionId?: string;
  /** 1 to 100; default 50. */
  limit?: number;
  skip?: number;
  /** Default "name". */
  sort?: "name" | "priceAsc" | "priceDesc" | "newest";
}

export interface CatalogPage {
  items: CatalogItem[];
  hasNext: boolean;
}

export interface CartAmount {
  name: string;
  /** Formatted. */
  amount: string;
}

export interface CartLine {
  /** The LINE id: what updateQuantity and removeLine take. Never the item id. */
  lineItemId: string;
  /** The catalog item's id; "" on a custom line. */
  itemId: string;
  name: string;
  quantity: number;
  /** Formatted price of one unit. */
  unitPrice: string;
  /** Formatted price of the line. */
  linePrice: string;
  /** The units the catalog still has for this line; null when not tracked. */
  availableQuantity: number | null;
  /** "" when the line has no image. */
  imageUrl: string;
  /** Extra lines under the name ("Engraving: For Dana"); [] when none. */
  descriptionLines: string[];
  /** False when the catalog no longer sells the line as it is: checkout refuses the cart. */
  available: boolean;
  /** A line a server priced (a custom item), not a catalog item. */
  custom: boolean;
}

export interface Cart {
  /** "" before the visitor's first add. */
  id: string;
  lines: CartLine[];
  /** Sum of line quantities. */
  itemCount: number;
  /** Formatted, from the cart estimate; "" until the cart has lines. */
  subtotal: string;
  /** Formatted cart-level discount (a coupon or a rule); "" when none. */
  discount: string;
  fees: CartAmount[];
  taxes: CartAmount[];
  /** Line prices already include tax: render no tax row then. */
  pricesIncludeTax: boolean;
  /** Formatted total before delivery (delivery resolves at checkout); "" when unknown. */
  total: string;
  /** The applied coupon; null when none. */
  coupon: { id: string; code: string } | null;
  currency: string;
}

/** Where the hosted checkout returns to. Paths of this site, with or without a leading slash. */
export interface CheckoutPaths {
  /** After a completed order; Wix appends `?orderId=`. Default "/catalog/thank-you". */
  thankYou?: string;
  /** When the buyer leaves the checkout. Default "/catalog/cart". */
  cart?: string;
}

export interface ReceiptLine {
  name: string;
  quantity: number;
  /** Formatted line total. */
  price: string;
}

/** The order behind a completed checkout, as the thank-you page shows it. */
export interface OrderReceipt {
  /** "" until Wix numbers the order. */
  orderNumber: string;
  buyerFirstName: string;
  /** Formatted. */
  total: string;
  /** True only when the order says PAID; an offline payment reads false. */
  paid: boolean;
  lines: ReceiptLine[];
}
