"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Which icon shows is pure CSS (the `dark:` variant follows next-themes'
// class on <html>), so server and client render the same markup.
const icon =
  "absolute inset-0 size-4 transition-[opacity,scale,filter] ease-out motion-reduce:transition-opacity";
const shown = "scale-100 opacity-100 blur-0 duration-250";
const hidden = "scale-75 opacity-0 blur-[4px] duration-150";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="shrink-0"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      aria-label="Ganti tema terang atau gelap"
    >
      <span className="relative size-4">
        <Sun
          aria-hidden
          className={cn(
            icon,
            hidden,
            "dark:scale-100 dark:opacity-100 dark:blur-0 dark:duration-250",
          )}
        />
        <Moon
          aria-hidden
          className={cn(
            icon,
            shown,
            "dark:scale-75 dark:opacity-0 dark:blur-[4px] dark:duration-150",
          )}
        />
      </span>
    </Button>
  );
}
