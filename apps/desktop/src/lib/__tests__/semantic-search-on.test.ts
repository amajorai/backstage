import { describe, expect, test } from "bun:test";
import {
  RELEASE_FEATURES,
  type ReleaseFeatureList,
} from "@/lib/release-features";
import { isSemanticSearchOn } from "@/lib/semantic-search-on";

const SHIPPED: ReleaseFeatureList = {
  ...RELEASE_FEATURES,
  semanticSearch: true,
};
const LEFT_OUT: ReleaseFeatureList = {
  ...RELEASE_FEATURES,
  semanticSearch: false,
};

describe("isSemanticSearchOn", () => {
  test("follows the setting when the build ships search", () => {
    expect(isSemanticSearchOn({ semanticSearchEnabled: true }, SHIPPED)).toBe(
      true
    );
    expect(isSemanticSearchOn({ semanticSearchEnabled: false }, SHIPPED)).toBe(
      false
    );
  });

  test("is off when the build leaves search out, whatever the setting", () => {
    expect(isSemanticSearchOn({ semanticSearchEnabled: true }, LEFT_OUT)).toBe(
      false
    );
  });

  test("reads this build's list by default", () => {
    expect(isSemanticSearchOn({ semanticSearchEnabled: true })).toBe(
      RELEASE_FEATURES.semanticSearch
    );
  });
});
