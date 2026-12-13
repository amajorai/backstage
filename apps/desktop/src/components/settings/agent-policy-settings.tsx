import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { toast } from "@yusufceng1z/ding-react";
import { useCallback, useEffect, useState } from "react";
import { Skeleton } from "@/components/shared/loading-skeleton";
import {
  type AgentToolPolicy,
  type CallerPolicy,
  getToolPolicy,
  POLICY_CLASSES,
  POLICY_MODE_LABELS,
  type PolicyCallerKey,
  type PolicyClass,
  type PolicyMode,
  setToolPolicy,
} from "@/lib/agent-permissions";
import { RELEASE_FEATURES } from "@/lib/release-features";
import { click as playClick } from "@/lib/sounds";

const ALL_CALLERS: {
  key: PolicyCallerKey;
  label: string;
  help: string;
  shipped: boolean;
}[] = [
  {
    key: "external",
    label: "Agents from outside",
    help: "Claude Code, the Claude Agent SDK, Ryu and anything else that connects with the access token",
    shipped: RELEASE_FEATURES.mcpBridge,
  },
  {
    key: "inApp",
    label: "The assistant in Backstage",
    help: "The agent you chat with in the assistant panel",
    shipped: RELEASE_FEATURES.assistant,
  },
];

/** Only callers whose feature is in this build get a section. */
const CALLERS = ALL_CALLERS.filter((caller) => caller.shipped);

const SAMPLE_CALLER_POLICY = Object.fromEntries(
  POLICY_CLASSES.map((info) => [info.id, info.modes[0]])
) as CallerPolicy;

/** Layout stand-in measured into the skeleton while the real policy loads. */
const SAMPLE_POLICY: AgentToolPolicy = {
  external: SAMPLE_CALLER_POLICY,
  inApp: SAMPLE_CALLER_POLICY,
  schemaVersion: 0,
};

interface PolicySelectProps {
  caller: PolicyCallerKey;
  modes: PolicyMode[];
  onChange: (
    caller: PolicyCallerKey,
    policyClass: PolicyClass,
    mode: PolicyMode
  ) => void;
  policyClass: PolicyClass;
  value: PolicyMode;
}

function PolicySelect({
  caller,
  policyClass,
  modes,
  value,
  onChange,
}: PolicySelectProps) {
  return (
    <Select
      onValueChange={(next) => {
        playClick();
        onChange(caller, policyClass, next as PolicyMode);
      }}
      value={value}
    >
      <SelectTrigger className="w-28 shrink-0" size="sm">
        <SelectValue>{POLICY_MODE_LABELS[value]}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {modes.map((mode) => (
          <SelectItem key={mode} value={mode}>
            {POLICY_MODE_LABELS[mode]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** What agents may do without asking: one choice per caller and kind of tool. */
export function AgentPolicySettings() {
  const [policy, setPolicy] = useState<AgentToolPolicy | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    getToolPolicy()
      .then((loaded) => {
        if (disposed) {
          return;
        }
        if (loaded) {
          setPolicy(loaded);
        } else {
          setLoadError("Backstage gave no answer.");
        }
      })
      .catch((error) => {
        if (!disposed) {
          setLoadError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      disposed = true;
    };
  }, []);

  const handleChange = useCallback(
    async (
      caller: PolicyCallerKey,
      policyClass: PolicyClass,
      mode: PolicyMode
    ) => {
      const classPatch: Partial<CallerPolicy> = {};
      classPatch[policyClass] = mode;
      const patch: Partial<Record<PolicyCallerKey, Partial<CallerPolicy>>> = {};
      patch[caller] = classPatch;
      try {
        setPolicy(await setToolPolicy(patch));
      } catch (error) {
        toast.error("Could not save the permission", {
          description: String(error),
        });
      }
    },
    []
  );

  if (loadError) {
    return (
      <p className="px-2 text-destructive text-sm" role="alert">
        The permissions could not be read. {loadError}
      </p>
    );
  }

  return (
    <Skeleton label="Loading agent permissions" loading={!policy}>
      <PolicyList onChange={handleChange} policy={policy ?? SAMPLE_POLICY} />
    </Skeleton>
  );
}

interface PolicyListProps {
  onChange: PolicySelectProps["onChange"];
  policy: AgentToolPolicy;
}

function PolicyList({ policy, onChange }: PolicyListProps) {
  return (
    <div className="space-y-2">
      <h3 className="pl-2 font-medium text-muted-foreground text-xs">
        What agents may do
      </h3>
      {CALLERS.map((caller) => (
        <section
          className="space-y-2 rounded-xl bg-[var(--bs-glass-solid)] px-4 py-3"
          key={caller.key}
        >
          <header>
            <h4 className="font-medium text-sm">{caller.label}</h4>
            <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
              {caller.help}
            </p>
          </header>
          <ul className="space-y-2">
            {POLICY_CLASSES.map((info) => (
              <li
                className="flex items-center justify-between gap-4"
                key={info.id}
              >
                <div className="min-w-0">
                  <p className="text-sm">{info.label}</p>
                  <p className="text-muted-foreground text-xs leading-snug">
                    {info.help}
                  </p>
                </div>
                <PolicySelect
                  caller={caller.key}
                  modes={info.modes}
                  onChange={onChange}
                  policyClass={info.id}
                  value={policy[caller.key][info.id]}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="pl-4 text-muted-foreground text-xs leading-snug">
        "Ask me" shows a prompt in this window and waits two minutes for your
        answer. Every tool call is written to the agent log with its name and
        result, without its content.
      </p>
    </div>
  );
}
