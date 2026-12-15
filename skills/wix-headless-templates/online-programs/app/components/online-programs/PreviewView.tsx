// REFERENCE free-preview view, for a logged-in member who has not joined a program with Freemium on:
// the outline, the steps in the preview to open ("Free preview"), the others locked until the member
// joins (the join panel above offers "Join" or "Get a plan to join"). Read-only: no "Mark as
// complete" and no progress (a preview has no participant). The body HTML comes sanitized from the core.
import { useFreePreview } from "../../hooks/online-programs/useFreePreview";
import type { ParticipationClient } from "../../wix/online-programs/participation";
import type { ProgramDetail } from "../../wix/online-programs/types";

export interface PreviewViewProps {
  program: ProgramDetail;
  client?: ParticipationClient;
}

// Tailwind v4 arbitrary variants style the core's sanitized HTML (no typography plugin needed).
const BODY_CLASS =
  "mt-4 text-[15px] leading-relaxed text-foreground [&_p]:my-2 [&_h2]:mt-5 [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold " +
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_a]:underline [&_img]:my-3 [&_img]:rounded-lg";

export default function PreviewView({ program, client }: PreviewViewProps) {
  const { current, pendingId, error, open } = useFreePreview({ program, client });

  return (
    <div className="grid gap-6">
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <ol className="grid gap-4">
        {program.sections.map((section) => (
          <li key={section.id}>
            <p className="eyebrow">{section.title}</p>
            <ul className="mt-2 grid gap-1">
              {section.steps.map((s) => (
                <li key={s.id}>
                  {s.preview ? (
                    <button
                      type="button"
                      disabled={pendingId === s.id}
                      onClick={() => void open(s.id)}
                      className={`flex w-full justify-between rounded-control px-3 py-2 text-left text-sm hover:bg-secondary ${current?.id === s.id ? "bg-secondary" : ""}`}
                    >
                      <span>{s.title}</span>
                      <span className="text-muted-foreground">{pendingId === s.id ? "Opening…" : "Free preview"}</span>
                    </button>
                  ) : (
                    <p className="flex justify-between rounded-control px-3 py-2 text-sm text-muted-foreground">
                      <span>{s.title}</span>
                      <span>Join to unlock</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {current && (
        <article className="rounded-lg border border-border p-6">
          <h2 className="text-lg font-semibold">{current.title}</h2>
          {current.videoUrl && <video src={current.videoUrl} controls className="mt-4 w-full rounded-lg" />}
          {current.html && <div className={BODY_CLASS} dangerouslySetInnerHTML={{ __html: current.html }} />}
          {current.type === "QUIZ" && <p className="mt-4 text-sm text-muted-foreground">Join the program to take this quiz.</p>}
        </article>
      )}
    </div>
  );
}
