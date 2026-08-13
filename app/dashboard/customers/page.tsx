"use client";

import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { MessageCircle } from "lucide-react";

const people = [
  ["سارة أحمد", "967777000111", "3 طلبات", "685 ر.س"],
  ["أمل محمد", "967777000333", "2 طلبات", "480 ر.س"],
  ["نورة علي", "967777000222", "1 طلب", "145 ر.س"]
];

export default function Customers() {
  return (
    <AppShell active="/dashboard/customers">
      <div className="p-5 pb-24 md:p-9">
        <h1 className="text-3xl font-black">العملاء</h1>
        <p className="mt-2 text-sm text-slate-500">سجل بسيط لعملائك وطلباتهم السابقة.</p>
        <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {people.map(p => (
            <Card key={p[0]} className="p-5">
              <div className="flex items-start justify-between">
                <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-100 font-black text-emerald-700">
                  {p[0][0]}
                </span>
                <a
                  href={`https://wa.me/${p[1]}`}
                  target="_blank"
                  className="rounded-lg bg-emerald-50 p-2 text-emerald-600"
                >
                  <MessageCircle size={18} />
                </a>
              </div>
              <h2 className="mt-4 font-black">{p[0]}</h2>
              <p dir="ltr" className="mt-1 text-sm text-slate-400">
                +{p[1]}
              </p>
              <div className="mt-5 flex justify-between border-t pt-4 text-xs">
                <span className="text-slate-500">{p[2]}</span>
                <b className="text-emerald-600">{p[3]}</b>
              </div>
            </Card>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
