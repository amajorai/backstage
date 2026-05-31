import { buttonVariants } from "@repo/ui/button";
import { GalleryThumbnails } from "lucide-react";
import { cn } from "@/lib/utils";

export default function SuccessPage() {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex w-full items-start">
          <GalleryThumbnails
            className="fill-foreground text-foreground"
            size={40}
            strokeWidth={3}
          />
        </div>

        <div>
          <h1 className="font-medium text-xl">Connected to Backstage</h1>
          <p className="font-medium text-muted-foreground text-xl">
            Your account is ready. Return to the app to get started.
          </p>
        </div>

        <a
          className={cn(
            buttonVariants({ variant: "contrast", size: "lg" }),
            "h-14 w-full"
          )}
          href="backstage://connected"
        >
          Open Backstage
        </a>
      </div>
    </div>
  );
}
