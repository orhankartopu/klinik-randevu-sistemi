import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { AiAssistantClient } from "@/components/yonetim/ai-assistant-client";
import { VoiceAdvisorClient } from "@/components/yonetim/voice-advisor-client";
import { cn } from "@/lib/utils";

type SP = Record<string, string | string[] | undefined>;

/** AI Asistan: verine yazılı veya sesli sor (?mode=yazili|sesli). Tek motor, iki mod. */
export default async function AiAsistanPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") notFound();

  const sp = await searchParams;
  const mode = (typeof sp.mode === "string" ? sp.mode : "yazili") === "sesli" ? "sesli" : "yazili";

  return (
    <div>
      {/* Mod seçici */}
      <div className="mb-4 inline-flex rounded-xl bg-slate-100 p-1">
        <ModeLink href="?mode=yazili" active={mode === "yazili"} label="⌨️ Yazılı" />
        <ModeLink href="?mode=sesli" active={mode === "sesli"} label="🎙️ Sesli" />
      </div>

      {mode === "sesli" ? <VoiceAdvisorClient /> : <AiAssistantClient />}
    </div>
  );
}

function ModeLink({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "rounded-lg px-4 py-2 text-sm font-semibold transition-colors",
        active ? "bg-white text-brand-600 shadow-sm" : "text-slate-500 hover:text-slate-700",
      )}
    >
      {label}
    </Link>
  );
}
