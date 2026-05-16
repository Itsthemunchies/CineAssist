import * as React from "react";
import { cn } from "@/lib/utils";

export function ScrollArea({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("relative overflow-auto", className)} {...props}>
      <div data-radix-scroll-area-viewport className="h-full w-full">
        {children}
      </div>
    </div>
  );
}
