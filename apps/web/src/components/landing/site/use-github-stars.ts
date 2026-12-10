import { useEffect, useState } from "react";

const TRAILING_ZERO_RE = /\.0$/;

/** 950 stays "950"; 1,240 becomes "1.2k"; 3,000 becomes "3k". */
export function formatStars(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(TRAILING_ZERO_RE, "")}k`;
  }
  return String(n);
}

/**
 * The repo's star count: undefined while loading, null when GitHub did not
 * answer or there are no stars yet. The header then says "Star" and shows no
 * number.
 */
export function useGitHubStars(): string | null | undefined {
  const [stars, setStars] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    fetch("https://api.github.com/repos/amajorai/backstage")
      .then((r) => r.json())
      .then((d) => {
        setStars(
          typeof d.stargazers_count === "number" && d.stargazers_count > 0
            ? formatStars(d.stargazers_count)
            : null
        );
      })
      .catch(() => {
        // The star count is decoration. Leave it out when GitHub is unreachable.
        setStars(null);
      });
  }, []);

  return stars;
}
