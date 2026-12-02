import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { DashboardTabs } from "./dashboard-tabs";

export default async function DashboardPage() {
  const session = await authClient.getSession({
    fetchOptions: {
      headers: await headers(),
      throw: true,
    },
  });

  if (!session?.user) {
    redirect("/login");
  }

  const { data: customerState } = await authClient.customer.state({
    fetchOptions: {
      headers: await headers(),
    },
  });

  return (
    <>
      <section className="db-head bs-on-stage">
        <div aria-hidden="true" className="db-head-bg" />
        <div className="bs-wrap db-head-row">
          <span aria-hidden="true" className="db-star">
            <svg fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 1.8l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9l7.1-.6z" />
            </svg>
          </span>
          <div>
            <span className="bs-label sd-kicker">Dressing room</span>
            <h1 className="bs-display">
              Welcome, <em>{session.user.name}.</em>
            </h1>
          </div>
        </div>
      </section>

      <div className="bs-wrap db-body">
        <DashboardTabs customerState={customerState} session={session} />
      </div>
    </>
  );
}
