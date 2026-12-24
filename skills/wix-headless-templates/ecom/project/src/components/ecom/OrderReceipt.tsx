// The hosted checkout's thank-you island: wire as-is on /catalog/thank-you (client:only: it reads
// the browser URL). Landing here with `?orderId=` is Wix's success redirect, so it thanks the
// buyer; the order's facts appear only when the order could be read; "paid" only when the order
// says PAID (an offline payment reads as received, not paid). A direct visit gets a neutral page.
import { useOrderReceipt } from "../../hooks/ecom/useOrderReceipt";

export interface OrderReceiptProps {
  catalogHref?: string;
  className?: string;
}

export default function OrderReceipt({ catalogHref = "/catalog", className = "mx-auto max-w-lg py-16 text-center" }: OrderReceiptProps) {
  const { orderId, loading, receipt } = useOrderReceipt();

  if (!orderId) {
    return (
      <div className={className}>
        <h1 className="text-2xl font-semibold tracking-tight">Nothing to confirm here</h1>
        <p className="mt-3 text-sm text-muted-foreground">This page shows an order after checkout.</p>
        <a href={catalogHref} className="mt-6 inline-block text-sm text-foreground underline">Browse the catalog</a>
      </div>
    );
  }

  return (
    <div className={className} aria-busy={loading}>
      {receipt?.orderNumber && <p className="eyebrow">Order {receipt.orderNumber}</p>}
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">
        {receipt?.buyerFirstName ? `Thank you, ${receipt.buyerFirstName}` : loading ? "Checking your order" : "Thank you for your order"}
      </h1>
      {receipt && (
        <>
          <ul className="mx-auto mt-6 max-w-sm space-y-1 text-left text-sm">
            {receipt.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-4"><span className="min-w-0 break-words">{l.name} × {l.quantity}</span><span>{l.price}</span></li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted-foreground">
            {receipt.total ? `Total ${receipt.total}. ` : ""}
            {receipt.paid ? "Payment received." : "Your order was received; payment is not confirmed yet."}
          </p>
        </>
      )}
      {!receipt && !loading && <p className="mt-3 text-sm text-muted-foreground">A confirmation is on its way to your email.</p>}
      <a href={catalogHref} className="mt-6 inline-block text-sm text-muted-foreground underline">Back to the catalog</a>
    </div>
  );
}
