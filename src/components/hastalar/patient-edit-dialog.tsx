"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Pencil, Globe, Phone, MessageCircle, Stethoscope, Share2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Combobox } from "@/components/ui/combobox";
import { TR_CITIES, COUNTRIES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { updatePatient } from "@/lib/actions/patients";

type Option = { id: number; name: string };

export type PatientEditValues = {
  fullName: string;
  patientType: "turk" | "yabanci";
  callType: "web" | "telefon" | "whatsapp" | "doktor_sitesi" | "sosyal_medya";
  tcNo: string | null;
  phone: string;
  phone2: string | null;
  email: string | null;
  city: string | null;
  country: string | null;
  insuranceId: number | null;
  note: string | null;
};

const CALL_TYPES = [
  { value: "web", label: "İnfo", icon: Globe },
  { value: "telefon", label: "Telefon", icon: Phone },
  { value: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { value: "doktor_sitesi", label: "Doktor Sitesi", icon: Stethoscope },
  { value: "sosyal_medya", label: "Sosyal Medya", icon: Share2 },
];

export function PatientEditDialog({
  patientId,
  patient,
  insurances,
}: {
  patientId: number;
  patient: PatientEditValues;
  insurances: Option[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const [callType, setCallType] = useState(patient.callType);
  const [patientType, setPatientType] = useState(patient.patientType);
  const [city, setCity] = useState(patient.city ?? "");
  const [country, setCountry] = useState(patient.country ?? "");
  const [insuranceId, setInsuranceId] = useState(
    patient.insuranceId ? String(patient.insuranceId) : "",
  );

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const res = await updatePatient(patientId, fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Hasta bilgileri güncellendi.");
        setOpen(false);
        router.refresh();
      }
    });
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-xs font-medium text-white ring-1 ring-white/30 transition-colors hover:bg-white/30"
      >
        <Pencil className="h-3.5 w-3.5" />
        Düzenle
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Hasta Bilgilerini Düzenle</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-5">
            <input type="hidden" name="callType" value={callType} />
            <input type="hidden" name="patientType" value={patientType} />
            <input type="hidden" name="city" value={city} />
            <input type="hidden" name="country" value={country} />
            <input type="hidden" name="insuranceId" value={insuranceId} />

            {/* Çağrı tipi + Uyruk */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Çağrı Tipi</Label>
                <div className="flex flex-wrap gap-2">
                  {CALL_TYPES.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setCallType(c.value as PatientEditValues["callType"])}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors",
                        callType === c.value
                          ? "border-brand-500 bg-brand-50 text-brand-700"
                          : "border-slate-200 text-slate-600 hover:bg-slate-50",
                      )}
                    >
                      <c.icon className="h-3.5 w-3.5" />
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
                      onClick={() => setPatientType(u.value as PatientEditValues["patientType"])}
                      className={cn(
                        "flex-1 rounded-xl border px-4 py-2 text-sm font-medium transition-colors",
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

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="e-fullName">Ad Soyad <span className="text-rose-500">*</span></Label>
                <Input id="e-fullName" name="fullName" required defaultValue={patient.fullName} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="e-tcNo">{patientType === "yabanci" ? "Pasaport No" : "TC No"}</Label>
                <Input id="e-tcNo" name="tcNo" defaultValue={patient.tcNo ?? ""} placeholder="Opsiyonel" />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="e-phone">Cep Telefonu <span className="text-rose-500">*</span></Label>
                <Input id="e-phone" name="phone" required defaultValue={patient.phone} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="e-phone2">Telefon (Sabit)</Label>
                <Input id="e-phone2" name="phone2" defaultValue={patient.phone2 ?? ""} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="e-email">E-Posta</Label>
                <Input id="e-email" name="email" type="email" defaultValue={patient.email ?? ""} />
              </div>
              <div className="space-y-1.5">
                <Label>Sigorta Türü <span className="text-rose-500">*</span></Label>
                <Select value={insuranceId} onValueChange={setInsuranceId}>
                  <SelectTrigger><SelectValue placeholder="Seçiniz" /></SelectTrigger>
                  <SelectContent>
                    {insurances.map((i) => (
                      <SelectItem key={i.id} value={String(i.id)}>{i.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {patientType === "yabanci" ? (
                <div className="space-y-1.5">
                  <Label>Ülke <span className="text-rose-500">*</span></Label>
                  <Combobox
                    value={country}
                    onChange={setCountry}
                    options={COUNTRIES}
                    placeholder="Ülke seçiniz"
                    searchPlaceholder="Ülke ara..."
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label>İl <span className="text-rose-500">*</span></Label>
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

            <div className="space-y-1.5">
              <Label htmlFor="e-note">Not</Label>
              <Textarea id="e-note" name="note" defaultValue={patient.note ?? ""} placeholder="Hasta ile ilgili notlar..." />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button>
              <Button type="submit" variant="teal" disabled={pending}>
                {pending ? "Kaydediliyor..." : "Kaydet"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
