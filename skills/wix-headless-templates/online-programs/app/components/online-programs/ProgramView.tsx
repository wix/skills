// REFERENCE program page body: the join panel, then — once joined — the participant view; before
// that, a member gets the free preview when the program has one (Freemium on). Takes the
// members session as a prop (this vertical does not ship it): on Astro mount a two-line wrapper that
// calls the members vertical's useMember() and passes it (INSTRUCTIONS.md shows it). Without a
// session it renders the visitor state ("Log in to join"), which is correct for a site with no login.
import JoinPanel from "./JoinPanel";
import ParticipantView from "./ParticipantView";
import PreviewView from "./PreviewView";
import type { MemberSession } from "../../wix/online-programs/program-store";
import type { CheckoutOptions, ParticipationClient } from "../../wix/online-programs/participation";
import type { ProgramDetail } from "../../wix/online-programs/types";

export interface ProgramViewProps {
  program: ProgramDetail;
  session?: MemberSession;
  loginHref?: string;
  checkoutOptions?: CheckoutOptions;
  client?: ParticipationClient;
}

const VISITOR: MemberSession = { loggedIn: false, loading: false };

export default function ProgramView({ program, session = VISITOR, loginHref, checkoutOptions, client }: ProgramViewProps) {
  return (
    <JoinPanel
      programId={program.id}
      session={session}
      loginHref={loginHref}
      checkoutOptions={checkoutOptions}
      client={client}
      preview={program.freePreview ? () => <PreviewView program={program} client={client} /> : undefined}
    >
      {(join) => <ParticipantView program={program} participantId={join.participantId!} client={client} />}
    </JoinPanel>
  );
}
