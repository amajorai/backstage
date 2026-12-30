// The drawings beside the steps.
import { HardDrive, Lock, WifiOff } from "lucide-react";
import { StageCard } from "@/components/OnboardingPage";

// Velvet folds, shared by both curtains and the valance above them.
const CURTAIN_FOLDS =
  "repeating-linear-gradient(90deg, #2a070c 0px, #5b121b 7px, #9a2330 13px, #6a1620 19px, #32090e 27px, #2a070c 32px)";

/**
 * First screen of onboarding: the curtains part and your work is on stage.
 * Styles describe the finished scene and the keyframes only describe where
 * it starts, so with reduced motion it simply appears already open.
 */
export function WelcomeIllustration() {
  return (
    <div className="bs-welcome relative h-full w-full overflow-hidden rounded-2xl bg-[#08080a] ring-1 ring-white/10">
      {/* Spotlight from above and its pool on the floor */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(46% 96% at 50% -8%, rgb(255 232 196 / 0.5), rgb(255 232 196 / 0.12) 48%, transparent 74%)",
        }}
      />
      {/* Stage floor */}
      <div className="absolute inset-x-0 bottom-0 h-[24%] border-white/[0.07] border-t bg-linear-to-b from-[#19191c] to-[#0b0b0d]" />
      <div className="absolute bottom-[7%] left-1/2 h-8 w-[50%] -translate-x-1/2 rounded-[50%] bg-[rgb(255_236_205/0.2)] blur-xl" />

      {/* The work on stage */}
      <div className="absolute top-[47%] left-1/2 w-[28%] -translate-x-[120%] -translate-y-1/2 -rotate-6">
        <div className="bs-welcome-rise" style={{ animationDelay: "620ms" }}>
          <StageCard />
        </div>
      </div>
      <div className="absolute top-[47%] left-1/2 w-[28%] translate-x-[20%] -translate-y-1/2 rotate-6">
        <div className="bs-welcome-rise" style={{ animationDelay: "700ms" }}>
          <StageCard />
        </div>
      </div>
      <div className="absolute top-[45%] left-1/2 w-[38%] -translate-x-1/2 -translate-y-1/2">
        <div className="bs-welcome-rise" style={{ animationDelay: "520ms" }}>
          <StageCard accent />
        </div>
      </div>

      {/* Curtains: drawn gathered at the sides, and they start closed */}
      {(["left", "right"] as const).map((side) => (
        <div
          className={`bs-welcome-curtain absolute inset-y-0 w-[51%] ${side === "left" ? "left-0 origin-left" : "right-0 origin-right"}`}
          key={side}
          style={{
            backgroundImage: `linear-gradient(180deg, rgb(0 0 0 / 0.55), transparent 26%, transparent 70%, rgb(0 0 0 / 0.6)), ${CURTAIN_FOLDS}`,
            boxShadow:
              side === "left"
                ? "14px 0 34px rgb(0 0 0 / 0.7)"
                : "-14px 0 34px rgb(0 0 0 / 0.7)",
          }}
        />
      ))}

      {/* Valance across the top */}
      <div
        className="absolute inset-x-0 top-0 h-6 shadow-[0_10px_24px_rgb(0_0_0/0.75)]"
        style={{
          backgroundImage: `linear-gradient(180deg, rgb(0 0 0 / 0.35), rgb(0 0 0 / 0.1)), ${CURTAIN_FOLDS}`,
          backgroundSize: "auto, 22px 100%",
        }}
      />
    </div>
  );
}

export function LocalIllustration() {
  const items = [
    {
      icon: <HardDrive className="size-4 shrink-0 text-muted-foreground" />,
      title: "Your projects",
      desc: "Stored on your device, not in the cloud",
    },
    {
      icon: <Lock className="size-4 shrink-0 text-muted-foreground" />,
      title: "Your API keys",
      desc: "Stored in your OS secure keychain, never transmitted",
    },
    {
      icon: <WifiOff className="size-4 shrink-0 text-muted-foreground" />,
      title: "Works offline",
      desc: "Core editing features work without an internet connection",
    },
  ];

  return (
    <div className="flex w-full flex-col gap-3">
      {items.map((item, i) => (
        <div
          className="flex items-center gap-3 rounded-lg bg-muted/50 px-4 py-3"
          key={item.title}
          style={{
            animation: `fade-slide-up 0.38s ease-out ${120 + i * 80}ms both`,
          }}
        >
          {item.icon}
          <div>
            <p className="font-medium text-sm">{item.title}</p>
            <p className="mt-0.5 text-muted-foreground text-xs">{item.desc}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
