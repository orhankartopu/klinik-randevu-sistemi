"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Save, Globe, Phone, MessageCircle, Stethoscope, Share2, UserSearch, ArrowRight } from "lucide-react";
import {
  createPatient,
  checkPatientByPhone,
  type PatientFormState,
} from "@/lib/actions/patients";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { TR_CITIES, COUNTRIES } from "@/lib/constants";
import { cn } from "@/lib/utils";

type Option = { id: number; name: string };

const CALL_TYPES = [
  { value: "web", label: "İnfo", icon: Globe },
  { value: "telefon", label: "Telefon", icon: Phone },
  { value: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { value: "doktor_sitesi", label: "Doktor Sitesi", icon: Stethoscope },
  { value: "sosyal_medya", label: "Sosyal Medya", icon: Share2 },
];

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="teal" disabled={pending}>
      <Save className="h-4 w-4" />
      {pending ? "Kaydediliyor..." : "Kaydet"}
    </Button>
  );
}

type Prefill = {
  fullName?: string;
  phone?: string;
  callType?: string;
  patientType?: string;
  note?: string;
  inquiryId?: string;
};

export function PatientForm({ insurances, initial }: { insurances: Option[]; initial?: Prefill }) {
  const [state, formAction] = useActionState<PatientFormState, FormData>(
    createPatient,
    {},
  );
  // Kontrollü alanlar — hata dönünce React formu sıfırlasa bile veri korunur.
  // Talepten gelindiyse ("İnfo → Hastaya Çevir") ön-dolu başlar.
  const [callType, setCallType] = useState(initial?.callType || "telefon");
  const [patientType, setPatientType] = useState(initial?.patientType === "yabanci" ? "yabanci" : "turk");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [insuranceId, setInsuranceId] = useState("");
  const [fullName, setFullName] = useState(initial?.fullName ?? "");
  const [tcNo, setTcNo] = useState("");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [phone2, setPhone2] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState(initial?.note ?? "");
  // Mükerrer hasta anlık kontrolü (telefon)
  const [existing, setExisting] = useState<{ id: number; fullName: string } | null>(null);

  useEffect(() => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10) {
      setExisting(null);
      return;
    }
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const res = await checkPatientByPhone(phone);
        if (alive) setExisting(res.found ? { id: res.id, fullName: res.fullName } : null);
      } catch {
        /* sessiz geç */
      }
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [phone]);

  return (
    <form action={formAction} className="space-y-6">
      {existing && (
        <Link
          href={`/hastalar/${existing.id}`}
          className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm transition-colors hover:bg-amber-100"
        >
          <UserSearch className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-amber-800">Bu telefon zaten kayıtlı: {existing.fullName}</p>
            <p className="text-[12px] text-amber-700">Yeni kayıt oluşturmak yerine mevcut hastaya gidin.</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white">
            Hasta detayına git <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </Link>
      )}
      <input type="hidden" name="callType" value={callType} />
      <input type="hidden" name="patientType" value={patientType} />
      {initial?.inquiryId && <input type="hidden" name="inquiryId" value={initial.inquiryId} />}
      <input type="hidden" name="city" value={city} />
      <input type="hidden" name="country" value={country} />
      <input type="hidden" name="insuranceId" value={insuranceId} />

      {/* Çağrı tipi + Uyruk */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          <Label>Çağrı Tipi</Label>
          <div className="flex flex-wrap gap-2">
            {CALL_TYPES.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setCallType(c.value)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors",
                  callType === c.value
                    ? "border-brand-500 bg-brand-50 text-brand-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50",
                )}
              >
                <c.icon className="h-4 w-4" />
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label>Uyruk</Label>
          <div className="flex gap-2">
            {[
              { value: "turk", label: "Türk" },
              { value: "yabanci", label: "Yabancı" },
            ].map((u) => (
              <button
                key={u.value}
                type="button"
                onClick={() => setPatientType(u.value)}
                className={cn(
                  "flex-1 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors sm:flex-none sm:px-6",
                  patientType === u.value
                    ? "border-brand-500 bg-brand-50 text-brand-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50",
                )}
              >
                {u.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="tcNo">
            {patientType === "yabanci" ? "Pasaport No" : "TC No"}
          </Label>
          <Input id="tcNo" name="tcNo" value={tcNo} onChange={(e) => setTcNo(e.target.value)} placeholder="Opsiyonel" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fullName">
            Ad Soyad <span className="text-rose-500">*</span>
          </Label>
          <Input id="fullName" name="fullName" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Ad Soyad" />
        </div>

        <div className="space-y-2">
          <Label htmlFor="phone">
            Cep Telefonu <span className="text-rose-500">*</span>
          </Label>
          <Input id="phone" name="phone" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="5301112233" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone2">Telefon (Sabit)</Label>
          <Input id="phone2" name="phone2" value={phone2} onChange={(e) => setPhone2(e.target.value)} placeholder="2121112233" />
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">E-Posta</Label>
          <Input id="email" name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ornek@mail.com" />
        </div>
        <div className="space-y-2">
          <Label>
            Sigorta Türü <span className="text-rose-500">*</span>
          </Label>
          <Select value={insuranceId} onValueChange={setInsuranceId}>
            <SelectTrigger>
              <SelectValue placeholder="Seçiniz" />
            </SelectTrigger>
            <SelectContent>
              {insurances.map((i) => (
                <SelectItem key={i.id} value={String(i.id)}>
                  {i.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {patientType === "yabanci" ? (
          <div className="space-y-2">
            <Label>Ülke</Label>
            <Combobox
              value={country}
              onChange={setCountry}
              options={COUNTRIES}
              placeholder="Ülke seçiniz"
              searchPlaceholder="Ülke ara..."
            />
          </div>
        ) : (
          <div className="space-y-2">
            <Label>
              İl <span className="text-rose-500">*</span>
            </Label>
            <Combobox
              value={city}
              onChange={setCity}
              options={TR_CITIES}
              placeholder="İl seçiniz"
              searchPlaceholder="İl ara..."
            />
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="note">Not</Label>
        <Textarea id="note" name="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Hasta ile ilgili notlar..." />
      </div>

      {state.error && (
        <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600 ring-1 ring-rose-200">
          {state.error}
        </div>
      )}

      <div className="flex justify-end gap-2 border-t border-slate-100 pt-5">
        <SubmitButton />
      </div>
    </form>
  );
}
