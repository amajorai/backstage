import { Skeleton } from "@/components/skeleton";
import { ComposerSample } from "../composer-sample";
import { SocialHead } from "../head";

export default function NewPostLoading() {
  return (
    <Skeleton label="Loading the form" loading>
      <SocialHead
        current="new"
        title={
          <>
            Write once, <em>post everywhere.</em>
          </>
        }
      >
        Backstage posts it from its server at the time you choose.
      </SocialHead>
      <div className="bh-wrap so-room">
        <ComposerSample />
      </div>
    </Skeleton>
  );
}
