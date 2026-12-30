import { Button } from "@repo/ui/button";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { AiMockup } from "@/components/onboarding/AiMockup";
import { BgRemovalStep } from "@/components/onboarding/bg-removal-step";
import {
  FeedbackStep,
  PrivacyStep,
} from "@/components/onboarding/closing-steps";
import { EditorMockup } from "@/components/onboarding/EditorMockup";
import { ExploreMockup } from "@/components/onboarding/ExploreMockup";
import { GalleryMockup } from "@/components/onboarding/GalleryMockup";
import {
  LocalIllustration,
  WelcomeIllustration,
} from "@/components/onboarding/illustrations";
import { AiKeyStep, YoutubeKeyStep } from "@/components/onboarding/key-steps";
import {
  PreferencesStep,
  StartupStep,
} from "@/components/onboarding/preferences-step";
import { SmartSearchStep } from "@/components/onboarding/smart-search-step";
import { UpdateStep } from "@/components/onboarding/update-step";
import { Toaster } from "@/components/ui/toaster";
import { RELEASE_FEATURES } from "@/lib/release-features";
import * as sounds from "@/lib/sounds";

interface OnboardingPageProps {
  onComplete: () => void;
}

const ALL_STEPS = [
  {
    id: "welcome",
    title: "This is your Backstage",
    subtitle: "The workspace where your creative work lives and grows",
  },
  {
    id: "local",
    title: "Your work stays on your device",
    subtitle: "Backstage runs locally. Your files never leave your machine",
  },
  {
    id: "gallery",
    title: "Your projects, all in one place",
    subtitle: "Everything you make, organized exactly the way your brain works",
  },
  {
    id: "editor",
    title: "Edit anything, exactly how you want",
    subtitle: "Your canvas. Your layers. Built to move as fast as you think",
  },
  {
    id: "ai",
    title: "AI that works for you",
    subtitle: "Generate images, remove backgrounds and remix ideas",
  },
  {
    id: "explore",
    title: "Find what inspires you",
    subtitle:
      "Browse YouTube for creative fuel. Extract frames and make them yours",
  },
  {
    id: "preferences",
    title: "Make it yours",
    subtitle: "Set up Backstage to match how you work",
  },
  {
    id: "startup",
    title: "Start your way",
    subtitle: "Control how Backstage behaves when your computer starts",
  },
  {
    id: "gemini",
    title: "Add an AI provider",
    subtitle:
      "Generate images and rename projects with the AI provider you choose",
  },
  {
    id: "smartsearch",
    title: "Find work by how it looks",
    subtitle: "Describe a project in your own words and Backstage finds it",
  },
  {
    id: "youtube",
    title: "Enable Discovery",
    subtitle:
      "Explore real thumbnails on YouTube for inspiration or ask AI to remix them directly",
  },
  {
    id: "bgremoval",
    title: "Background removal engine",
    subtitle: "Choose how Backstage removes backgrounds from your images",
  },
  {
    id: "privacy",
    title: "Your data, your rules",
    subtitle: "Choose what Backstage remembers and shares",
  },
  { id: "update", title: "", subtitle: "" },
  {
    id: "feedback",
    title: "We're listening",
    subtitle: "Let us know what features you want or bugs you find",
  },
] as const;

// A build without semantic search skips its step.
const STEPS = ALL_STEPS.filter(
  (step) => step.id !== "smartsearch" || RELEASE_FEATURES.semanticSearch
);

// The 2026 accent gradient. It is stretched to four times the card and
// drifts slowly, so only two or three of its colours show at any moment.
const ACCENT_GRADIENT =
  "linear-gradient(90deg in oklch, oklch(0.831 0.139 72) 0%, oklch(0.699 0.226 351.9) 14%, oklch(0.674 0.289 320.6) 29%, oklch(0.649 0.189 276) 43%, oklch(0.878 0.138 202.9) 57%, oklch(0.896 0.184 152.9) 71%, oklch(0.938 0.2 122.8) 86%, oklch(0.831 0.139 72) 100%)";

/** A blank project, drawn as a few shapes: a subject and two lines of title. */
export function StageCard({ accent = false }: { accent?: boolean }) {
  return (
    <div
      className={`relative aspect-video w-full overflow-hidden rounded-lg shadow-[0_18px_40px_rgb(0_0_0/0.6)] ring-1 ring-white/15 ${accent ? "bs-welcome-drift" : ""}`}
      style={
        accent
          ? {
              backgroundImage: ACCENT_GRADIENT,
              backgroundSize: "400% 100%",
              // Opens on the indigo-to-cyan stretch, which sits best
              // against the red velvet.
              backgroundPosition: "53.333% 0",
            }
          : { background: "#1b1b1f" }
      }
    >
      <div
        className={`absolute top-[18%] right-[9%] aspect-square w-[30%] rounded-full ${accent ? "bg-white/90" : "bg-white/15"}`}
      />
      <div
        className={`absolute bottom-[34%] left-[9%] h-[13%] w-[46%] rounded-full ${accent ? "bg-white/95" : "bg-white/20"}`}
      />
      <div
        className={`absolute bottom-[16%] left-[9%] h-[9%] w-[30%] rounded-full ${accent ? "bg-white/60" : "bg-white/10"}`}
      />
    </div>
  );
}

export function OnboardingPage({ onComplete }: OnboardingPageProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [animDir, setAnimDir] = useState<"forward" | "backward">("forward");
  const [animKey, setAnimKey] = useState(0);

  const step = STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === STEPS.length - 1;
  const isUpdateStep = step.id === "update";
  const isWelcomeStep = step.id === "welcome";
  const isLocalStep = step.id === "local";
  const isPreferencesStep = step.id === "preferences";
  const isStartupStep = step.id === "startup";
  const isGeminiStep = step.id === "gemini";
  const isSmartSearchStep = step.id === "smartsearch";
  const isYoutubeStep = step.id === "youtube";
  const isBgRemovalStep = step.id === "bgremoval";
  const isPrivacyStep = step.id === "privacy";
  const isFeedbackStep = step.id === "feedback";
  const hasMockup =
    step.id === "gallery" ||
    step.id === "editor" ||
    step.id === "ai" ||
    step.id === "explore";

  const go = (dir: "forward" | "backward", nextIndex: number) => {
    setAnimDir(dir);
    setStepIndex(Math.max(0, Math.min(STEPS.length - 1, nextIndex)));
    setAnimKey((k) => k + 1);
  };

  const handleNext = () => {
    if (!isLast) go("forward", stepIndex + 1);
  };
  const handleBack = () => {
    if (!isFirst) go("backward", stepIndex - 1);
  };

  // Arrow keys move between steps, except while typing in a field (API keys).
  const keyNavRef = useRef({ handleNext, handleBack });
  keyNavRef.current = { handleNext, handleBack };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        keyNavRef.current.handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        keyNavRef.current.handleBack();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const animStyle: React.CSSProperties = {
    animation:
      animDir === "forward"
        ? "onboard-slide-right 0.32s cubic-bezier(0.25, 0.46, 0.45, 0.94) both"
        : "onboard-slide-left 0.32s cubic-bezier(0.25, 0.46, 0.45, 0.94) both",
  };

  return (
    <div className="flex h-screen flex-col bg-muted">
      <Toaster />
      <style>{`
        @keyframes onboard-slide-right {
          from { opacity: 0; transform: translateX(40px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        @keyframes onboard-slide-left {
          from { opacity: 0; transform: translateX(-40px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        @keyframes fade-slide-up {
          from { opacity: 0; transform: translateY(14px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .bs-welcome-curtain {
          transform: scaleX(0.3);
          animation: bs-curtain-open 1.3s cubic-bezier(0.22, 1, 0.36, 1) 0.3s both;
        }
        @keyframes bs-curtain-open {
          from { transform: scaleX(1); }
        }
        .bs-welcome-rise {
          animation: bs-stage-rise 0.7s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        @keyframes bs-stage-rise {
          from { opacity: 0; transform: translateY(18px) scale(0.95); }
        }
        .bs-welcome-drift {
          animation: bs-accent-drift 120s linear infinite;
        }
        @keyframes bs-accent-drift {
          to { background-position: 186.667% 0; }
        }
        @media (prefers-reduced-motion: reduce) {
          .bs-welcome * { animation: none !important; }
        }
      `}</style>

      {/* Titlebar drag region */}
      <div
        className="relative flex h-10 shrink-0 items-center pr-[148px] pl-[96px]"
        data-tauri-drag-region=""
      />

      {/* Content card */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <div
          className="flex flex-1 items-center justify-center overflow-y-auto p-8"
          key={animKey}
          style={animStyle}
        >
          {isUpdateStep && <UpdateStep />}

          {!isUpdateStep && (
            <div
              className={`flex w-full flex-col gap-6 ${hasMockup || isWelcomeStep ? "max-w-xl" : "max-w-md"}`}
            >
              <div
                style={{ animation: "fade-slide-up 0.38s ease-out 0ms both" }}
              >
                {/* The two steps that ask for another service's key show
                    that service's logo. */}
                {isGeminiStep || isYoutubeStep ? (
                  <BrandLogo
                    className="mb-4 size-11 rounded-xl"
                    name={isGeminiStep ? "gemini" : "youtube"}
                  />
                ) : null}
                {/* The first screen gets a real headline; later steps keep the
                    quieter title-and-continuation pair. */}
                <h1
                  className={
                    isWelcomeStep
                      ? "font-semibold text-4xl tracking-tight"
                      : "font-medium text-xl"
                  }
                >
                  {step.title}
                </h1>
                <p
                  className={
                    isWelcomeStep
                      ? "mt-2 text-lg text-muted-foreground"
                      : "font-medium text-muted-foreground text-xl"
                  }
                >
                  {step.subtitle}
                </p>
              </div>

              {isWelcomeStep && (
                <div className="h-72">
                  <WelcomeIllustration />
                </div>
              )}

              {isLocalStep && <LocalIllustration />}

              {hasMockup && (
                <div
                  className="h-72"
                  style={{
                    animation: "fade-slide-up 0.42s ease-out 120ms both",
                  }}
                >
                  {step.id === "gallery" && <GalleryMockup />}
                  {step.id === "editor" && <EditorMockup />}
                  {step.id === "ai" && <AiMockup />}
                  {step.id === "explore" && <ExploreMockup />}
                </div>
              )}

              {isPreferencesStep && <PreferencesStep />}
              {isStartupStep && <StartupStep />}
              {isGeminiStep && <AiKeyStep />}
              {isSmartSearchStep && <SmartSearchStep />}
              {isYoutubeStep && <YoutubeKeyStep />}
              {isBgRemovalStep && <BgRemovalStep />}
              {isPrivacyStep && <PrivacyStep />}
              {isFeedbackStep && <FeedbackStep />}
            </div>
          )}
        </div>
      </div>

      {/* Bottom bar */}
      <div className="mx-1 mb-1">
        <div className="relative flex h-12 items-center bg-muted px-4">
          <button
            className="flex items-center gap-1 rounded-md px-3 py-1.5 text-muted-foreground text-sm transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
            disabled={isFirst}
            onClick={() => {
              sounds.click();
              handleBack();
            }}
            type="button"
          >
            <ArrowLeft className="size-4" />
            Back
          </button>

          <div className="absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5">
            {STEPS.map((s, i) => (
              <button
                aria-label={`Step ${i + 1}`}
                className={`rounded-full transition-all duration-200 ${
                  i === stepIndex
                    ? "h-1.5 w-5 bg-foreground"
                    : i < stepIndex
                      ? "size-1.5 bg-foreground/40"
                      : "size-1.5 bg-foreground/15"
                }`}
                key={s.id}
                onClick={() => {
                  sounds.click();
                  go(i > stepIndex ? "forward" : "backward", i);
                }}
                type="button"
              />
            ))}
          </div>

          {isLast ? (
            <div className="ml-auto">
              <Button
                onClick={() => {
                  sounds.success();
                  onComplete();
                }}
                size="sm"
                variant="contrast"
              >
                Get Started
              </Button>
            </div>
          ) : (
            <div className="ml-auto flex items-center gap-1">
              <button
                className="rounded-md px-3 py-1.5 text-muted-foreground text-sm transition-colors hover:text-foreground"
                onClick={() => {
                  sounds.click();
                  onComplete();
                }}
                type="button"
              >
                Skip setup
              </button>
              <Button
                className="gap-1 pr-2"
                onClick={() => {
                  sounds.click();
                  handleNext();
                }}
                size="sm"
                variant="contrast"
              >
                Next
                <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
