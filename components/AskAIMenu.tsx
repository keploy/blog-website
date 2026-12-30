import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { AI_TOOLS, useSummarizePrompt } from "./SummarizeWithAI";

/** Sparkle button for the share row: opens the current post in an AI assistant. */
export default function AskAIMenu({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const encodedPrompt = useSummarizePrompt();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Understand with AI"
        aria-expanded={open}
        title="Understand with AI"
        className={`${className} border border-orange-300 bg-orange-50 text-[#ED5D0F]`}
      >
        <Sparkles className="h-[18px] w-[18px]" />
      </button>

      {open && (
        <div
          data-testid="ask-ai-menu"
          className="absolute right-0 top-full z-50 mt-2 w-52 rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg"
        >
          <p className="px-3 pb-1 pt-1.5 text-xs font-semibold text-gray-500">Understand with AI</p>
          {AI_TOOLS.map((tool) => (
            <a
              key={tool.label}
              href={tool.href(encodedPrompt)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-gray-800 transition-colors hover:bg-orange-50 focus-visible:bg-orange-50 focus-visible:outline-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={tool.iconUrl} alt="" width={18} height={18} className="h-[18px] w-[18px] object-contain" />
              {tool.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
