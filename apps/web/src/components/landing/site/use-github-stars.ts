import { useEffect, useState } from "react";

const TRAILING_ZERO_RE = /\.0$/;

/** 950 stays "950"; 1,240 becomes "1.2k"; 3,000 becomes "3k". */
export function formatStars(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(TRAILING_ZERO_RE, "")}k`;
  }
  return String(n);
}

/** The repo's star count, or null while loading or when GitHub is unreachable. */
export function useGitHubStars(): string | null {
  const [stars, setStars] = useState<string | null>(null);

  useEffect(() => {
    fetch("https://api.github.com/repos/amajorai/backstage")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d.stargazers_count === "number") {
          setStars(formatStars(d.stargazers_count));
        }
      })
      .catch(() => {
        // The star count is decoration. Leave it out when GitHub is unreachable.
      });
  }, []);

  return stars;
}
