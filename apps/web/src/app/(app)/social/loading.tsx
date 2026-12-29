import { Skeleton } from "@/components/skeleton";
import { SocialHead } from "./head";
import { PostsSample } from "./posts-sample";

export default function SocialLoading() {
  return (
    <Skeleton label="Loading your posts" loading>
      <SocialHead
        current="posts"
        title={
          <>
            Your posts, <em>on time.</em>
          </>
        }
      >
        Backstage posts them from its server, also when your computer is off.
      </SocialHead>
      <div className="bh-wrap so-room">
        <PostsSample />
      </div>
    </Skeleton>
  );
}
