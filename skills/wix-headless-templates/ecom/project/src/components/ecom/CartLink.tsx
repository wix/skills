// The header's cart link with the live item count: wire as-is in the site chrome (client:load).
import { useCart } from "../../hooks/ecom/useCart";

export default function CartLink({ href = "/catalog/cart", className = "text-foreground no-underline transition-colors hover:text-muted-foreground" }: { href?: string; className?: string }) {
  const { itemCount } = useCart();
  return (
    <a href={href} className={className} aria-label={`Cart, ${itemCount} ${itemCount === 1 ? "item" : "items"}`}>
      Cart{itemCount > 0 ? ` (${itemCount})` : ""}
    </a>
  );
}
