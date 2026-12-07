// The provider and model the image page generates with: the one chosen for
// images in Settings > AI, with a picker that switches between that
// provider's image models.

import { useEffect, useState } from "react";
import { imageModelChoices } from "@/lib/ai-providers/catalog";
import { currentImageRoute } from "@/lib/ai-providers/images";
import type { ProviderModelRef } from "@/lib/ai-providers/settings";
import {
  estimateGenerationCost,
  GEMINI_IMAGE_PRICING,
  type GeminiImageModel,
} from "@/lib/gemini-image";

export interface ImageRouteState {
  /** The route from Settings > AI, or null while it is read or when none can run. */
  imageRoute: ProviderModelRef | null;
  /** The model picked on the page. Starts as the route's model. */
  model: string;
  /** The image models of the route's provider, for the picker. */
  modelChoices: { label: string; value: string }[];
  /** True once Settings > AI were read, whatever the result. */
  routeChecked: boolean;
  /** Why no image provider can run right now, to show the user. */
  routeError: string | null;
  setModel: (model: string) => void;
}

export function useImageRoute(): ImageRouteState {
  const [imageRoute, setImageRoute] = useState<ProviderModelRef | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeChecked, setRouteChecked] = useState(false);
  const [model, setModel] = useState<string>("");

  useEffect(() => {
    currentImageRoute()
      .then((route) => {
        setImageRoute(route);
        setModel(route.modelId);
      })
      .catch((err: unknown) => {
        setRouteError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setRouteChecked(true));
  }, []);

  const modelChoices = imageRoute
    ? imageModelChoices(imageRoute.providerId, imageRoute.modelId)
    : [];

  return {
    imageRoute,
    routeError,
    routeChecked,
    model,
    setModel,
    modelChoices,
  };
}

/**
 * The estimated price of a generation, or null when it is not known. Prices
 * are known for the Gemini image models only.
 */
export function estimateRouteCost(
  route: ProviderModelRef | null,
  model: string,
  imageCount: number,
  promptTokens: number,
  inputImageCount: number
): number | null {
  if (route?.providerId !== "google" || !(model in GEMINI_IMAGE_PRICING)) {
    return null;
  }
  return estimateGenerationCost(
    model as GeminiImageModel,
    imageCount,
    promptTokens,
    inputImageCount
  );
}
