// REFERENCE cart surface (client:only: the cart is the visitor's, read in the browser). Correct
// and plain: lines with a stepper and a remove, the coupon, the estimate's totals, the checkout
// action. Redesign the markup; keep what it reads and calls (useCart).
import { useState } from "react";
import { useCart } from "../../hooks/ecom/useCart";
import type { CheckoutPaths } from "../../wix/ecom/types";

export interface CartViewProps {
  catalogHref?: string;
  /** Where the hosted checkout returns to; the defaults are the Astro routes. */
  paths?: CheckoutPaths;
}

export default function CartView({ catalogHref = "/catalog", paths }: CartViewProps) {
  const { cart, busy, error, updateQuantity, removeLine, applyCoupon, removeCoupon, checkout } = useCart();
  const [code, setCode] = useState("");

  if (!cart) return <p className="py-16 text-center text-muted-foreground">Loading your cart…</p>;
  if (!cart.lines.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-muted-foreground">Your cart is empty.</p>
        <a href={catalogHref} className="mt-4 inline-block text-sm text-foreground underline">Browse the catalog</a>
      </div>
    );
  }

  const swallow = (p: Promise<void>): void => void p.catch(() => {});

  return (
    <div className="grid gap-10 lg:grid-cols-[3fr_2fr]" aria-busy={busy}>
      <ul className="divide-y divide-border">
        {cart.lines.map((line) => (
          <li key={line.lineItemId} className="flex gap-4 py-4">
            {line.imageUrl && <img src={line.imageUrl} alt="" className="h-20 w-20 flex-none rounded-md object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="break-words font-semibold text-foreground">{line.name}</p>
              {line.descriptionLines.map((d) => <p key={d} className="text-sm text-muted-foreground">{d}</p>)}
              {!line.available && <p className="text-sm text-destructive">No longer available</p>}
              <div className="mt-2 flex items-center gap-3 text-sm">
                <button type="button" disabled={busy} aria-label={`One less ${line.name}`} className="h-8 w-8 rounded-control border border-border" onClick={() => swallow(updateQuantity(line.lineItemId, line.quantity - 1))}>−</button>
                <span aria-live="polite">{line.quantity}</span>
                <button type="button" disabled={busy || (line.availableQuantity != null && line.quantity >= line.availableQuantity)} aria-label={`One more ${line.name}`} className="h-8 w-8 rounded-control border border-border disabled:opacity-50" onClick={() => swallow(updateQuantity(line.lineItemId, line.quantity + 1))}>+</button>
                <button type="button" disabled={busy} className="text-muted-foreground underline" onClick={() => swallow(removeLine(line.lineItemId))}>Remove</button>
              </div>
            </div>
            <p className="flex-none text-sm font-semibold text-foreground">{line.linePrice}</p>
          </li>
        ))}
      </ul>

      <aside className="rounded-lg border border-border bg-background p-6 lg:self-start">
        {cart.coupon ? (
          <p className="mb-4 flex items-center justify-between text-sm">
            <span>Code {cart.coupon.code}</span>
            <button type="button" disabled={busy} className="text-muted-foreground underline" onClick={() => swallow(removeCoupon())}>Remove</button>
          </p>
        ) : (
          <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); swallow(applyCoupon(code).then(() => setCode(""))); }}>
            <input value={code} onChange={(e) => setCode(e.target.value)} aria-label="Promo code" placeholder="Promo code" className="min-w-0 flex-1 rounded-control border border-border bg-background px-3 py-2 text-sm" />
            <button type="submit" disabled={busy || !code.trim()} className="rounded-control border border-border px-4 py-2 text-sm disabled:opacity-50">Apply</button>
          </form>
        )}
        <dl className="space-y-2 text-sm">
          {cart.subtotal && <div className="flex justify-between"><dt>Subtotal</dt><dd>{cart.subtotal}</dd></div>}
          {cart.discount && <div className="flex justify-between"><dt>Discount</dt><dd>−{cart.discount}</dd></div>}
          {cart.fees.map((f) => <div key={f.name} className="flex justify-between"><dt>{f.name}</dt><dd>{f.amount}</dd></div>)}
          {!cart.pricesIncludeTax && cart.taxes.map((t) => <div key={t.name} className="flex justify-between"><dt>{t.name}</dt><dd>{t.amount}</dd></div>)}
          {cart.total && <div className="flex justify-between border-t border-border pt-2 font-semibold"><dt>Total</dt><dd>{cart.total}</dd></div>}
        </dl>
        <p className="mt-2 text-xs text-muted-foreground">Delivery is calculated at checkout.</p>
        {error && <p className="mt-4 text-sm text-destructive" role="alert">{error}</p>}
        <button type="button" disabled={busy} className="mt-6 w-full rounded-control bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50" onClick={() => swallow(checkout({ paths }))}>
          {busy ? "One moment…" : "Checkout"}
        </button>
      </aside>
    </div>
  );
}
