/**
 * Tells the user that a setting could not be written. One message at a time:
 * several settings that fail together share it. The toast library is loaded
 * here and not by the settings stores, which almost every module imports.
 */
export async function showSettingNotSaved(
  title: string,
  description: string
): Promise<void> {
  const { toast } = await import("@yusufceng1z/ding-react");
  toast.error(title, { id: "setting-not-saved", description });
}
