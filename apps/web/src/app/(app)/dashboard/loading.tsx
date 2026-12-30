import { Skeleton } from "@/components/skeleton";
import Dashboard from "./dashboard";
import { SettingsTab } from "./settings-tab";

/**
 * While the server reads the session and the purchase, the dressing room is
 * drawn as a skeleton of itself. The name and email below are layout only:
 * Skullet draws them as bars and never shows the text.
 */
export default function DashboardLoading() {
  return (
    <Skeleton label="Loading your account" loading>
      <section className="ac-room-head bh-velvet bh-on-velvet">
        <div className="bh-wrap">
          <span className="bh-eyebrow">Your dressing room</span>
          <h1 className="bh-display ac-title">
            Hello, <em>Sample.</em>
          </h1>
          <p className="ac-room-email">sample@example.com</p>
        </div>
      </section>
      <div className="bh-wrap ac-room">
        <Dashboard email="sample@example.com" ownership="owned" />
        <SettingsTab />
      </div>
    </Skeleton>
  );
}
