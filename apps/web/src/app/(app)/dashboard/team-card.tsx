"use client";

import { toast } from "@yusufceng1z/ding-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LocalTime } from "@/components/local-time";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { releaseSeat } from "@/lib/together/api";
import {
  MOMENT,
  memberName,
  seatsWords,
  type Team,
  type TeamMember,
} from "@/lib/together/team";
import { ConfirmDialog } from "../social/confirm-dialog";

function MemberRow({ member, teamId }: { member: TeamMember; teamId: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = memberName(member);

  async function release() {
    playClick();
    setBusy(true);
    const problem = await releaseSeat(teamId, member.id);
    setBusy(false);
    if (problem) {
      playError();
      toast.error(problem);
      return;
    }
    playSuccess();
    toast.success("The seat is free.");
    setAsking(false);
    router.refresh();
  }

  return (
    <li>
      <div>
        <strong>{name}</strong>
        <p>
          Since <LocalTime format={MOMENT} iso={member.since} />
        </p>
      </div>
      <button
        aria-label={`Free the seat of ${name}`}
        className="bh-btn"
        data-look="quiet"
        data-size="sm"
        onClick={() => {
          playClick();
          setAsking(true);
        }}
        type="button"
      >
        Free seat
      </button>
      <ConfirmDialog
        action="Free seat"
        body={`It has the seat since ${new Date(member.since).toLocaleString("en-GB", MOMENT)}. To use Backstage there again, somebody has to enter the license key. A session that runs now can go on for up to a day.`}
        busy={busy}
        onConfirm={release}
        onOpenChange={setAsking}
        open={asking}
        stay="Keep it"
        title={`Free the seat of ${name}?`}
      />
    </li>
  );
}

/** The seats of a Team plan: how many are used, by whom, and freeing one. */
export function TeamCard({ team }: { team: Team }) {
  return (
    <section className="ac-card">
      <span className="bh-sign ac-card-kicker">Team</span>
      <h2 className="bh-display bh-h3">{seatsWords(team)}</h2>
      <p className="ac-card-body">
        Each computer that opens Backstage with your license key takes a seat.
        Free one to use it on another computer.
      </p>
      {team.members.length > 0 ? (
        <ul className="ac-settings">
          {team.members.map((member) => (
            <MemberRow key={member.id} member={member} teamId={team.id} />
          ))}
        </ul>
      ) : null}
      <p className="ac-card-foot">
        License {team.displayKey}
        {team.expiresAt ? (
          <>
            , runs until <LocalTime format={MOMENT} iso={team.expiresAt} />
          </>
        ) : null}
      </p>
    </section>
  );
}
