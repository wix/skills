// REFERENCE "My programs": the current member's programs with progress. A visitor sees the prompt
// to log in. The session comes from the members vertical's useMember().
import { useMyPrograms } from "../../hooks/online-programs/useMyPrograms";
import type { MemberSession } from "../../wix/online-programs/program-store";
import type { ParticipationClient } from "../../wix/online-programs/participation";

export interface MyProgramsViewProps {
  session: MemberSession;
  programHref?: (slug: string) => string;
  loginHref?: string;
  client?: ParticipationClient;
}

export default function MyProgramsView({ session, programHref = (slug) => `/programs/${slug}`, loginHref = "/login?returnTo=%2Fmy-programs", client }: MyProgramsViewProps) {
  const { rows, error } = useMyPrograms(session, { client });
  if (!session.loading && !session.loggedIn) {
    return (
      <p className="text-muted-foreground">
        <a href={loginHref} className="underline">Log in</a> to see your programs.
      </p>
    );
  }
  if (rows === null) return <div className="h-24 animate-pulse rounded-lg bg-secondary" aria-busy="true" />;
  return (
    <div className="grid gap-3">
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {rows.length === 0 && !error && <p className="text-muted-foreground">You have not joined a program yet.</p>}
      {rows.map((r) => {
        const body = (
          <>
            <p className="font-semibold">{r.program.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {r.progress.completed} of {r.progress.available} steps · {Math.round(r.progress.percent)}%
            </p>
          </>
        );
        // A SECRET program has no page here: the cached program route serves only what any
        // visitor may see. No link, rather than a link to a 404.
        return r.program.access === "SECRET" ? (
          <div key={r.participantId} className="rounded-lg border border-border p-4 text-foreground">{body}</div>
        ) : (
          <a key={r.participantId} href={programHref(r.program.slug)} className="rounded-lg border border-border p-4 text-foreground no-underline hover:bg-secondary">{body}</a>
        );
      })}
    </div>
  );
}
