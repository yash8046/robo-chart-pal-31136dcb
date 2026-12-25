import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const mark = (d: string, tone: string, motion: string) => (
  <span className={`grid h-5 w-5 place-items-center rounded-full ${tone} ${motion}`}>
    <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d.split("|").map(p => <path key={p} d={p} pathLength={1} />)}
    </svg>
  </span>
);

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  // On phones at the top: the lower edge holds the tab bar and the Buy and Sell buttons.
  const phone = useIsMobile();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      style={{ fontFamily: "inherit" }}
      position={phone ? "top-center" : "bottom-right"}
      mobileOffset={{ top: "calc(var(--app-safe-area-inset-top, 0px) + 10px)", left: 12, right: 12 }}
      icons={{
        success: mark("M3.5 8.5l3 3 6-7", "bg-gain/15 text-gain", "toast-mark"),
        error: mark("M4.5 4.5l7 7|M11.5 4.5l-7 7", "bg-loss/15 text-loss", "toast-shake"),
      }}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-2xl group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
