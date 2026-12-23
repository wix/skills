// REFERENCE multi-service surface: on a page the owner wants it on (the brief asked for several
// treatments back to back — mounting it is that wish; the owner's Bookings setting needn't be on), the visitor adds
// appointment services (up to five) from `candidates`, picks the location they share and, per service,
// a staff member and how to pay, then one time when they all fit back to back, fills the booking form,
// and books them all at once. Plain and complete on the @theme tokens; per the skill's model you design
// and build your own on useMultiServiceBooking. The form here is the short version — ServiceBookingView
// shows every field type in full (phone country picker, address parts, choices). Mount client:only.
import { useMultiServiceBooking } from "../../hooks/bookings/useMultiServiceBooking";
import type { ServiceDetail } from "../../wix/bookings/types";

const chip = (selected: boolean, disabled = false) =>
  `rounded-control border px-4 py-1.5 text-sm transition-colors ${
    disabled ? "cursor-not-allowed border-border text-muted-foreground opacity-60" : selected ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:bg-secondary"
  }`;
const heading = "mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground";
const input = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary";

export default function MultiServiceBookingView({ candidates }: { candidates: ServiceDetail[] }) {
  const m = useMultiServiceBooking();

  if (m.confirmed) {
    return (
      <div className="rounded-lg border border-border bg-secondary p-8 text-center">
        <p className="text-lg font-semibold">You're booked!</p>
        <p className="mt-2 text-sm text-muted-foreground">{m.services.map((s) => s.name).join(" + ")}. A confirmation email is on its way.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className={heading}>Add services (up to {m.maxServices})</p>
        <div className="flex flex-wrap gap-2">
          {candidates.map((s) => {
            const refusal = m.refusalFor(s);
            return (
              <button key={s.id} type="button" disabled={!!refusal} title={refusal ?? undefined} className={chip(false, !!refusal)} onClick={() => m.addService(s)}>
                + {s.name}
              </button>
            );
          })}
        </div>
      </div>

      {m.services.length > 0 && (
        <ol className="space-y-3">
          {m.services.map((s, i) => (
            <li key={`${s.id}-${i}`} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{i + 1}. {s.name}{s.durationLabel ? ` · ${s.durationLabel}` : ""}{s.price ? ` · ${s.price}` : ""}</span>
                <button type="button" className="text-xs underline" onClick={() => m.removeService(i)}>Remove</button>
              </div>
              {s.staff.length > 1 && (
                <select className={`${input} mt-2`} value={m.staffIds[i] ?? ""} onChange={(e) => m.setStaffId(i, e.target.value || null)}>
                  <option value="">Any staff member</option>
                  {s.staff.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                </select>
              )}
              {s.paymentOptions.length > 1 && (
                <div className="mt-2 flex gap-2">
                  <button type="button" className={chip(m.payments[i] === "ONLINE")} onClick={() => m.setPaymentOption(i, "ONLINE")}>Pay online</button>
                  <button type="button" className={chip(m.payments[i] === "OFFLINE")} onClick={() => m.setPaymentOption(i, "OFFLINE")}>Pay in person</button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {m.locations.length > 1 && (
        <div>
          <p className={heading}>Location</p>
          <div className="flex flex-wrap gap-2">
            {m.locations.map((l) => (
              <button key={l.id} type="button" className={chip(m.locationId === l.id)} onClick={() => l.id && m.setLocationId(l.id)}>{l.name}</button>
            ))}
          </div>
        </div>
      )}

      {m.services.length >= 2 && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className={heading}>Pick a time{m.timeZoneLabel ? ` · ${m.timeZoneLabel}` : ""}</p>
            <span className="flex gap-2 text-xs">
              <button type="button" className="underline" onClick={m.prevWeek}>Earlier</button>
              <button type="button" className="underline" onClick={m.nextWeek}>Later</button>
            </span>
          </div>
          {m.days === null ? (
            <p className="text-sm text-muted-foreground">Looking for times…</p>
          ) : m.days.length === 0 ? (
            <p className="text-sm text-muted-foreground">No times this week when these fit back to back. Try the next week.</p>
          ) : (
            m.days.map((d) => (
              <div key={d.dayKey} className="mb-3">
                <p className="mb-1 text-sm font-medium">{d.dayLabel}</p>
                <div className="flex flex-wrap gap-2">
                  {d.slots.map((s) => (
                    <button key={s.key} type="button" disabled={!s.bookable} className={chip(m.selectedSlot?.key === s.key, !s.bookable)} onClick={() => m.setSelectedSlot(s)}>{s.label}</button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {m.services.length >= 2 && (
        <div className="grid max-w-md gap-3">
          {m.formFields.map((f) =>
            f.type === "BOOLEAN" ? (
              <label key={f.target} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={m.values[f.target] === "true"} onChange={(e) => m.setValue(f.target, e.target.checked ? "true" : "")} />
                {f.label}{f.required ? " *" : ""}
              </label>
            ) : f.type === "ARRAY" ? (
              <fieldset key={f.target}>
                <legend className={heading}>{f.label}{f.required ? " *" : ""}</legend>
                {(f.options ?? []).map((o) => (
                  <label key={o.value} className="mr-4 inline-flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={(m.lists[f.target] ?? []).includes(o.value)} onChange={() => m.toggleListValue(f.target, o.value)} />
                    {o.label}
                  </label>
                ))}
              </fieldset>
            ) : f.type === "ADDRESS" ? (
              <fieldset key={f.target} className="grid gap-2">
                <legend className={heading}>{f.label}{f.required ? " *" : ""}</legend>
                {(f.addressParts ?? []).map((p) => (
                  <input key={p.sub} placeholder={p.label} className={input} value={m.addresses[f.target]?.[p.sub] ?? ""} onChange={(e) => m.setAddressPart(f.target, p.sub, e.target.value)} />
                ))}
              </fieldset>
            ) : (
              <label key={f.target} className="block">
                <span className={heading}>{f.label}{f.required ? " *" : ""}</span>
                <input
                  type={f.type === "EMAIL" ? "email" : f.type === "PHONE" ? "tel" : f.type === "DATE" ? "date" : "text"}
                  className={input}
                  value={m.values[f.target] ?? ""}
                  onChange={(e) => m.setValue(f.target, e.target.value)}
                />
                {m.fieldErrors[f.target] && <span className="mt-1 block text-xs text-destructive">{m.fieldErrors[f.target]}</span>}
              </label>
            ),
          )}
        </div>
      )}

      {m.services.length >= 2 && (
        <button
          type="button"
          disabled={!m.canBook}
          onClick={() => m.book().catch(() => {})}
          className="rounded-control bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {m.booking ? "Booking…" : `Book ${m.services.length} services`}
        </button>
      )}
      {m.error && <p role="alert" className="text-sm text-destructive">{m.error}</p>}
    </div>
  );
}
