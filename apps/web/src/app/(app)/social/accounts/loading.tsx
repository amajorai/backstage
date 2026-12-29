import { Skeleton } from "@/components/skeleton";
import { SocialHead } from "../head";

export default function AccountsLoading() {
  return (
    <Skeleton label="Loading your accounts" loading>
      <SocialHead
        current="accounts"
        title={
          <>
            Your accounts, <em>linked.</em>
          </>
        }
      >
        Backstage posts to these accounts, and only what you schedule.
      </SocialHead>
      <div className="bh-wrap ac-room">
        <section className="ac-card">
          <h2 className="bh-display bh-h3">Linked accounts</h2>
          <p className="ac-card-body">The accounts you linked</p>
        </section>
        <section className="ac-card">
          <h2 className="bh-display bh-h3">Link an account</h2>
          <p className="ac-card-body">The networks Backstage can post to</p>
        </section>
      </div>
    </Skeleton>
  );
}
