import type { Route } from "next";
import Link from "next/link";

function linkedWords(linked: number): string {
  if (linked === 0) {
    return "Link your accounts and choose a time. Backstage posts it, also when your computer is off.";
  }
  return linked === 1
    ? "One account is linked. Backstage posts at the time you choose, also when your computer is off."
    : `${linked} accounts are linked. Backstage posts at the time you choose, also when your computer is off.`;
}

/** The way to scheduled social posts. */
export function SocialCard({ linked }: { linked: number }) {
  return (
    <section className="ac-card">
      <h2 className="bh-display bh-h3">Social posts</h2>
      <p className="ac-card-body">{linkedWords(linked)}</p>
      <div className="bh-cta-row">
        <Link
          className="bh-btn"
          data-look="ink"
          data-size="sm"
          href={(linked > 0 ? "/social" : "/social/accounts") as Route}
        >
          {linked > 0 ? "See your posts" : "Link an account"}
        </Link>
      </div>
    </section>
  );
}
