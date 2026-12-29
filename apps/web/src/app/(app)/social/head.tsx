import { Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import "./social.css";

const ROOMS = [
  { href: "/social", id: "posts", name: "Posts" },
  { href: "/social/accounts", id: "accounts", name: "Accounts" },
] as const;

/** The top of every page about social posts, with the way between them. */
export function SocialHead({
  children,
  current,
  title,
}: {
  /** One line under the title. */
  children: ReactNode;
  current?: "accounts" | "new" | "posts";
  title: ReactNode;
}) {
  return (
    <section className="ac-room-head bh-velvet bh-on-velvet">
      <div className="bh-wrap">
        <span className="bh-eyebrow">Social posts</span>
        <h1 className="bh-display ac-title">{title}</h1>
        <p className="ac-room-email">{children}</p>
        <nav aria-label="Social posts" className="so-nav">
          {ROOMS.map((room) => (
            <Link
              aria-current={room.id === current ? "page" : undefined}
              className="bh-btn"
              data-look="quiet"
              data-size="sm"
              href={room.href}
              key={room.id}
            >
              {room.name}
            </Link>
          ))}
          {current === "new" ? null : (
            <Link
              className="bh-btn"
              data-look="ink"
              data-size="sm"
              href="/social/new"
            >
              <Plus aria-hidden="true" size={16} />
              New post
            </Link>
          )}
        </nav>
      </div>
    </section>
  );
}
