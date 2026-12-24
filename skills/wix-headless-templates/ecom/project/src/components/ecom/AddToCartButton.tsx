// The add control of one catalog item: wire as-is on a card or an item page (client:load). It
// disables itself while its own add is in flight, reads "Sold out" for an item with no stock, and
// shows Wix's refusal (not enough left) under the button.
import { useState } from "react";
import { useCart } from "../../hooks/ecom/useCart";
import type { CatalogItem } from "../../wix/ecom/types";

export interface AddToCartButtonProps {
  item: Pick<CatalogItem, "id" | "collectionId" | "inStock">;
  quantity?: number;
  label?: string;
  /** Where "View cart" points after an add. */
  cartHref?: string;
  className?: string;
}

export default function AddToCartButton({
  item,
  quantity = 1,
  label = "Add to cart",
  cartHref = "/catalog/cart",
  className = "rounded-control bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50",
}: AddToCartButtonProps) {
  const { addItem, pendingItemId } = useCart();
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = pendingItemId === item.id;

  async function add(): Promise<void> {
    setError(null);
    try {
      await addItem(item.id, quantity, item.collectionId);
      setAdded(true);
    } catch (e) {
      setAdded(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div>
      <button type="button" className={className} disabled={!item.inStock || pending} aria-busy={pending} onClick={add}>
        {!item.inStock ? "Sold out" : pending ? "Adding…" : label}
      </button>
      {added && !error && (
        <p className="mt-2 text-sm text-muted-foreground" role="status">
          Added. <a href={cartHref} className="text-foreground underline">View cart</a>
        </p>
      )}
      {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}
