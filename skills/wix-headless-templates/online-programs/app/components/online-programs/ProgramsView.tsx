// REFERENCE program listing: program cards in a grid on the @theme tokens. Correct and complete;
// per the skill's model you design and build your own on usePrograms.
import type { ComponentType, ReactNode } from "react";
import { usePrograms } from "../../hooks/online-programs/usePrograms";
import type { ProgramSummary } from "../../wix/online-programs/types";

export interface LinkLikeProps {
  href: string;
  className?: string;
  children?: ReactNode;
}

const PlainLink = ({ href, className, children }: LinkLikeProps) => (
  <a href={href} className={className}>
    {children}
  </a>
);

export interface ProgramCardProps {
  program: ProgramSummary;
  programHref?: (slug: string) => string;
  LinkComponent?: ComponentType<LinkLikeProps>;
}

export function ProgramCard({ program, programHref = (slug) => `/programs/${slug}`, LinkComponent = PlainLink }: ProgramCardProps) {
  return (
    <LinkComponent
      href={programHref(program.slug)}
      className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-background text-foreground no-underline transition-shadow hover:shadow-md"
    >
      {/* The DTO image is 16:9 (programs-core PROGRAM_IMAGE_RATIO). */}
      <div className="aspect-[16/9] bg-secondary">
        {program.imageUrl && <img src={program.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <p className="eyebrow">{program.startLabel}</p>
        <p className="mt-1 text-base font-semibold">{program.title}</p>
        {program.description && <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{program.description}</p>}
        <p className="mt-auto pt-4 text-sm text-muted-foreground">
          {program.stepCount} {program.stepCount === 1 ? "step" : "steps"}
          {program.durationInDays ? ` · ${program.durationInDays} days` : ""}
          {program.price ? ` · ${program.price}` : ""}
        </p>
      </div>
    </LinkComponent>
  );
}

export interface ProgramsViewProps {
  initialPrograms?: ProgramSummary[];
  emptyMessage?: string;
  programHref?: ProgramCardProps["programHref"];
  LinkComponent?: ComponentType<LinkLikeProps>;
  CardComponent?: ComponentType<ProgramCardProps>;
}

export default function ProgramsView({
  initialPrograms,
  emptyMessage = "No programs yet — check back soon.",
  programHref,
  LinkComponent,
  CardComponent = ProgramCard,
}: ProgramsViewProps) {
  const { programs, error } = usePrograms({ initialPrograms });
  return (
    <div>
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}
      {programs === null ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-72 animate-pulse rounded-lg bg-secondary" />
          ))}
        </div>
      ) : programs.length === 0 ? (
        <p className="text-muted-foreground">{emptyMessage}</p>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {programs.map((p) => (
            <CardComponent key={p.id} program={p} programHref={programHref} LinkComponent={LinkComponent} />
          ))}
        </div>
      )}
    </div>
  );
}
