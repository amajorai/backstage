// The thumbnail a remix starts from.
import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useState } from "react";
import { thumbnailUrlToDataUrl } from "@/lib/youtube-api";

export function useRemixSource(sourceUrl: string | undefined) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!sourceUrl) {
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    thumbnailUrlToDataUrl(sourceUrl)
      .then((url) => {
        if (!cancelled) {
          setDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          toast.error("Failed to load remix thumbnail");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sourceUrl]);

  return { dataUrl, isLoading };
}
