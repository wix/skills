// REFERENCE participant view: progress, the outline with each step's access, the opened step's body
// and "Mark as complete" (a QUIZ step: the quiz, ./QuizStep). A locked step shows when it opens (or that the earlier steps come first);
// a hidden step is not rendered. The body HTML comes sanitized from the core (rich-content).
import { useParticipant } from "../../hooks/online-programs/useParticipant";
import QuizStep from "./QuizStep";
import { formatDay } from "../../wix/online-programs/programs-core";
import type { ParticipationClient } from "../../wix/online-programs/participation";
import type { ParticipantStep, ProgramDetail } from "../../wix/online-programs/types";

export interface ParticipantViewProps {
  program: ProgramDetail;
  participantId: string;
  client?: ParticipationClient;
}

// Tailwind v4 arbitrary variants style the core's sanitized HTML (no typography plugin needed).
const BODY_CLASS =
  "mt-4 text-[15px] leading-relaxed text-foreground [&_p]:my-2 [&_h2]:mt-5 [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold " +
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_a]:underline [&_img]:my-3 [&_img]:rounded-lg";

function lockText(step: ParticipantStep): string {
  if (step.lockReason === "order") return "Finish the earlier steps first";
  return step.opensOn ? `Opens ${formatDay(step.opensOn)}` : "Locked";
}

export default function ParticipantView({ program, participantId, client }: ParticipantViewProps) {
  const { sections, progress, current, pendingId, error, open, complete } = useParticipant({ program, participantId, client });

  if (!sections) return <div className="h-40 animate-pulse rounded-lg bg-secondary" aria-busy="true" />;
  const currentStep = current && sections.flatMap((s) => s.steps).find((s) => s.id === current.id);

  return (
    <div className="grid gap-6">
      {progress && (
        <div>
          <p className="text-sm text-muted-foreground">
            {progress.completed} of {progress.available} steps done
          </p>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-primary" style={{ width: `${progress.percent}%` }} />
          </div>
        </div>
      )}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <ol className="grid gap-4">
        {sections.map((section) => (
          <li key={section.id}>
            <p className="eyebrow">{section.title}</p>
            <ul className="mt-2 grid gap-1">
              {section.steps
                .filter((s) => s.access !== "hidden")
                .map((s) => (
                  <li key={s.id}>
                    {s.access === "locked" ? (
                      <p className="flex justify-between rounded-control px-3 py-2 text-sm text-muted-foreground">
                        <span>{s.title}</span>
                        <span>{lockText(s)}</span>
                      </p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void open(s.id)}
                        className={`flex w-full justify-between rounded-control px-3 py-2 text-left text-sm hover:bg-secondary ${current?.id === s.id ? "bg-secondary" : ""}`}
                      >
                        <span>{s.title}</span>
                        <span className="text-muted-foreground">{s.access === "completed" ? "✓ Done" : s.type === "VIDEO" ? "Video" : ""}</span>
                      </button>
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
          {current.type === "QUIZ" && (
            <QuizStep key={current.id} quizId={current.quizId} completed={currentStep?.access === "completed"} complete={(id) => complete(current.id, id)} participantId={participantId} client={client} />
          )}
          {current.type !== "QUIZ" && currentStep?.access !== "completed" && (
            <button
              type="button"
              disabled={pendingId === current.id}
              onClick={() => void complete(current.id)}
              className="mt-6 rounded-control bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {pendingId === current.id ? "Saving…" : "Mark as complete"}
            </button>
          )}
        </article>
      )}
    </div>
  );
}
