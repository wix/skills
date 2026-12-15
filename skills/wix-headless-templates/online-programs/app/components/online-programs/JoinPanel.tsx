// The join control for one program — wire as-is on the program page. It owns the rules a CTA gets
// wrong when rewritten: nothing while the session or the read is unsettled; a visitor gets the way
// in (log in, with a return to this page) and no call; a member gets "Join" (free), the plan
// checkout (sold through a plan: the hosted Wix checkout, never a hand-built URL), or the state's
// message (awaiting approval, invite only, not for sale, Premium needed). Joined renders `children`
// — the participant view; a member who has not joined gets `preview(join)` under the action (the
// free preview of a program with Freemium on). The session comes from the `members` vertical (its useMember()): pass it.
import type { ReactNode } from "react";
import { useProgramJoin, type MemberSession } from "../../hooks/online-programs/useProgramJoin";
import type { CheckoutOptions, ParticipationClient } from "../../wix/online-programs/participation";
import type { JoinState } from "../../wix/online-programs/types";

export interface JoinPanelProps {
  programId: string;
  /** The members session: `useMember()` from the members vertical. */
  session: MemberSession;
  /** What a joined member sees — usually <ParticipantView participantId={join.participantId} …/>. */
  children: (join: JoinState) => ReactNode;
  /** What a logged-in member who has not joined sees under the action — usually <PreviewView …/> when `program.freePreview`. */
  preview?: (join: JoinState) => ReactNode;
  /** Where a visitor logs in; `{returnTo}` is replaced with the current path. */
  loginHref?: string;
  checkoutOptions?: CheckoutOptions;
  client?: ParticipationClient;
}

const button =
  "rounded-control bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50";

export default function JoinPanel({ programId, session, children, preview, loginHref = "/login?returnTo={returnTo}", checkoutOptions, client }: JoinPanelProps) {
  const { join, loading, busy, error, apply, checkout } = useProgramJoin(programId, session, { client });

  if (loading) {
    return <div className="h-11 w-40 animate-pulse rounded-control bg-secondary" aria-busy="true" />;
  }
  if (!join) {
    // The read settled without an answer: say so (a skeleton forever hides the failure).
    return error
      ? <p role="alert" className="text-sm text-muted-foreground">We could not load this program's sign-up. Please reload the page.</p>
      : <div className="h-11 w-40 animate-pulse rounded-control bg-secondary" aria-busy="true" />;
  }
  if (join.status === "joined") return <>{children(join)}</>;

  let action: ReactNode = null;
  if (join.status === "visitor") {
    const here = typeof window !== "undefined" ? window.location.pathname + window.location.search : "/";
    action = (
      <a href={loginHref.replace("{returnTo}", encodeURIComponent(here))} className={`${button} inline-block no-underline`}>
        Log in to join
      </a>
    );
  } else if (join.status === "can-join") {
    action = (
      <button type="button" className={button} disabled={busy} onClick={() => void apply()}>
        {busy ? "Joining…" : "Join"}
      </button>
    );
  } else if (join.status === "checkout" && join.planIds[0]) {
    action = (
      <button type="button" className={button} disabled={busy} onClick={() => void checkout(join.planIds[0], checkoutOptions)}>
        {busy ? "Redirecting…" : "Get a plan to join"}
      </button>
    );
  }

  return (
    <div className="grid gap-2">
      {action}
      {join.message && join.status !== "visitor" && <p className="text-sm text-muted-foreground">{join.message}</p>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {/* A visitor has no preview (it needs a member), nor does a site that can't add participants. */}
      {preview && join.status !== "visitor" && join.status !== "unavailable" && preview(join)}
    </div>
  );
}
