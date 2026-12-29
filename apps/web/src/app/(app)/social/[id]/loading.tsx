import { Skeleton } from "@/components/skeleton";
import { ComposerSample } from "../composer-sample";
import { SocialHead } from "../head";

export default function PostLoading() {
  return (
    <Skeleton label="Loading the post" loading>
      <SocialHead
        title={
          <>
            Change it, <em>while you can.</em>
          </>
        }
      >
        You can change everything until the post goes out.
      </SocialHead>
      <div className="bh-wrap so-room">
        <ComposerSample />
      </div>
    </Skeleton>
  );
}
