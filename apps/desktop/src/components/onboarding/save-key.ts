import { toast } from "@yusufceng1z/ding-react";
import { messageOf } from "@/lib/error-message";

/**
 * Saves a key typed in the first setup and says why when it fails, so the
 * step can keep the key. True once it is saved.
 */
export const saveKey = async (
  what: string,
  save: () => Promise<void>
): Promise<boolean> => {
  try {
    await save();
    return true;
  } catch (error) {
    toast.error(`Could not save the ${what}`, {
      description: messageOf(error),
    });
    return false;
  }
};
