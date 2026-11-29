import "sileo";

declare module "sileo" {
  interface SileoOptions {
    /**
     * Toast id. sileo 0.1.5 honours it at runtime (createToast reads
     * `merged.id`, default "sileo-default") so a later call with the same id
     * replaces the toast, but its published types leave the field out.
     */
    id?: string;
  }
}
