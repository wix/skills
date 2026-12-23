// REFERENCE class timetable: every service's class sessions for a week (or a day), a Day / Week switch,
// the pagers, location and staff filters (only with two or more options), each day with its sessions
// (time, class, staff, location, seats; "Full" when not bookable) linking to the service page with the
// session picked — on the @theme tokens. Correct and complete; per the skill's model you design and
// build your own on useTimetable. Mount client:only — the times are in the zone the site shows.
import { useTimetable } from "../../hooks/bookings/useTimetable";

const chip = (selected: boolean) =>
  `rounded-control border px-4 py-1.5 text-sm transition-colors ${selected ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:bg-secondary"}`;
const heading = "mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground";

export interface TimetableViewProps {
  /** "week" (default) or "day". */
  view?: "day" | "week";
  /** The service page for a slug (default `/services/<slug>`); each session adds its date and time. */
  serviceHref?: (slug: string) => string;
}

export default function TimetableView({ view: initialView, serviceHref }: TimetableViewProps) {
  const { days, view, setView, next, prev, locations, locationId, setLocationId, staff, staffId, setStaffId, timeZoneLabel, error } = useTimetable({ view: initialView, serviceHref });

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <button type="button" onClick={prev} className={chip(false)} aria-label="Earlier">
          Earlier
        </button>
        <button type="button" onClick={next} className={chip(false)} aria-label="Later">
          Later
        </button>
        <span className="mx-2 h-5 w-px bg-border" aria-hidden="true" />
        {(["week", "day"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} className={chip(view === v)} onClick={() => setView(v)}>
            {v === "week" ? "Week" : "Day"}
          </button>
        ))}
        {timeZoneLabel && <span className="ml-auto text-xs text-muted-foreground">Times in {timeZoneLabel}</span>}
      </div>

      {locations.length > 1 && (
        <div className="mb-4">
          <p className={heading}>Location</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Location">
            <button type="button" role="radio" aria-checked={locationId === null} className={chip(locationId === null)} onClick={() => setLocationId(null)}>
              All locations
            </button>
            {locations.map((l) => (
              <button key={l.id} type="button" role="radio" aria-checked={locationId === l.id} className={chip(locationId === l.id)} onClick={() => setLocationId(l.id)}>
                {l.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {staff.length > 1 && (
        <div className="mb-6">
          <p className={heading}>Staff</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Staff">
            <button type="button" role="radio" aria-checked={staffId === null} className={chip(staffId === null)} onClick={() => setStaffId(null)}>
              Everyone
            </button>
            {staff.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={staffId === m.id} className={chip(staffId === m.id)} onClick={() => setStaffId(m.id)}>
                {m.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p role="alert" className="mb-4 text-sm text-destructive">The timetable couldn't be loaded. Try again in a moment.</p>}

      {days === null ? (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-md bg-secondary" />
          ))}
        </div>
      ) : days.every((d) => d.sessions.length === 0) && !error ? (
        <p className="py-12 text-center text-muted-foreground">No classes {view === "week" ? "this week" : "on this day"}.</p>
      ) : (
        <div className="space-y-6">
          {days.map((day) => (
            <section key={day.dayKey}>
              <h3 className="mb-2 text-sm font-semibold">{day.dayLabel}</h3>
              {day.sessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No classes</p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {day.sessions.map((s) => (
                    <li key={s.key}>
                      <a href={s.href} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm text-foreground no-underline hover:bg-secondary">
                        <span className="w-32 shrink-0 tabular-nums">
                          {s.label}
                          {s.endLabel ? `–${s.endLabel}` : ""}
                        </span>
                        <span className="font-medium">{s.serviceName}</span>
                        {s.staff.length > 0 && <span className="text-muted-foreground">{s.staff.map((m) => m.name).join(", ")}</span>}
                        {s.location?.name && <span className="text-muted-foreground">{s.location.name}</span>}
                        <span className="ml-auto text-xs text-muted-foreground">
                          {!s.bookable ? (s.waitlistCapacity ? "Full, waitlist" : "Full") : s.remainingCapacity != null ? `${s.remainingCapacity} left` : ""}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
