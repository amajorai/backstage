import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { lookUpPost } from "@/lib/social/server";
import { canEdit } from "@/lib/social/status";
import { Composer } from "../composer";
import { SocialGate, SocialShut } from "../gate";
import { SocialHead } from "../head";
import { SinglePost } from "./single-post";

export const metadata: Metadata = { title: "Social post" };

/** One post: the form while it can change, and how it went after that. */
export default async function PostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <SocialGate>
      {async ({ accounts }) => {
        const post = await lookUpPost(id);
        if (post === "missing") {
          notFound();
        }
        if (post === "unavailable") {
          return <SocialShut reason="unavailable" />;
        }
        const open = canEdit(post);
        return (
          <>
            <SocialHead
              title={
                open ? (
                  <>
                    Change it, <em>while you can.</em>
                  </>
                ) : (
                  <>
                    One post, <em>as it went.</em>
                  </>
                )
              }
            >
              {open
                ? "You can change everything until the post goes out."
                : "This post went out, so its words are fixed."}
            </SocialHead>
            <div className="bh-wrap so-room">
              {open ? (
                <Composer accounts={accounts} post={post} />
              ) : (
                <SinglePost first={post} />
              )}
            </div>
          </>
        );
      }}
    </SocialGate>
  );
}
