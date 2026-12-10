"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  CheckCheck,
  Eye,
  Mail,
  MailOpen,
  MessageCircle,
  RefreshCw,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  ADMIN_DATA_UPDATED_EVENT,
  useAdmin,
} from "@/components/admin/admin-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  TablePagination,
  paginateItems,
} from "@/components/ui/table-pagination";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

type MessageStatus = "new" | "read" | "replied" | "archived";
type MessageFilter = "all" | MessageStatus;

type ContactMessageRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  subject: string | null;
  message: string;
  status: MessageStatus;
  created_at: string;
};

function formatDateAr(value: string) {
  return new Date(value).toLocaleDateString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDateTimeAr(value: string) {
  return new Date(value).toLocaleString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusBadge(status: MessageStatus) {
  switch (status) {
    case "new":
      return (
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-black text-amber-700">
          جديد
        </span>
      );
    case "read":
      return (
        <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-black text-sky-700">
          مقروء
        </span>
      );
    case "replied":
      return (
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-black text-emerald-700">
          تم الرد
        </span>
      );
    case "archived":
      return (
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500">
          مؤرشف
        </span>
      );
  }
}

async function fetchContactMessages(): Promise<ContactMessageRow[]> {
  const db = createClient();
  const { data, error } = await db
    .from("contact_messages")
    .select("id, name, email, phone, subject, message, status, created_at")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data || []) as ContactMessageRow[];
}

export default function AdminMessagesPage() {
  const { refreshBadges } = useAdmin();
  const toast = useToast();
  const [messages, setMessages] = useState<ContactMessageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<MessageFilter>("new");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState<MessageStatus | null>(
    null
  );

  useEffect(() => {
    let active = true;
    fetchContactMessages()
      .then((list) => {
        if (active) setMessages(list);
      })
      .catch((err: unknown) => {
        if (active) {
          toast.error(getErrorMessage(err, "تعذر تحميل رسائل التواصل."));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const handleLiveUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: string }>).detail;
      if (detail?.type && detail.type !== "new_contact_message") return;
      fetchContactMessages()
        .then((list) => {
          if (active) setMessages(list);
        })
        .catch(() => {});
    };

    window.addEventListener(ADMIN_DATA_UPDATED_EVENT, handleLiveUpdate);

    return () => {
      active = false;
      window.removeEventListener(ADMIN_DATA_UPDATED_EVENT, handleLiveUpdate);
    };
  }, [toast]);

  async function reloadMessages() {
    setRefreshing(true);
    try {
      const [list] = await Promise.all([
        fetchContactMessages(),
        refreshBadges(),
      ]);
      setMessages(list);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث الرسائل."));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleUpdateStatus(id: string, nextStatus: MessageStatus) {
    setUpdatingStatus(nextStatus);
    try {
      const db = createClient();
      const { error: updErr } = await db
        .from("contact_messages")
        .update({ status: nextStatus })
        .eq("id", id);

      if (updErr) throw updErr;

      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, status: nextStatus } : m))
      );
      await refreshBadges();
      const labels: Record<MessageStatus, string> = {
        new: "جديد",
        read: "مقروء",
        replied: "تم الرد",
        archived: "مؤرشف",
      };
      toast.success(`تم تحديث حالة الرسالة إلى "${labels[nextStatus]}".`);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث حالة الرسالة."));
    } finally {
      setUpdatingStatus(null);
    }
  }

  const counts = useMemo(() => {
    return {
      all: messages.length,
      new: messages.filter((m) => m.status === "new").length,
      read: messages.filter((m) => m.status === "read").length,
      replied: messages.filter((m) => m.status === "replied").length,
      archived: messages.filter((m) => m.status === "archived").length,
    };
  }, [messages]);

  const filtered = useMemo(() => {
    if (filter === "all") return messages;
    return messages.filter((m) => m.status === filter);
  }, [messages, filter]);

  const { paginatedItems: paginatedMessages, safePage } = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const selectedMessage = useMemo(
    () => messages.find((m) => m.id === selectedId) ?? null,
    [messages, selectedId]
  );

  const selectedCleanPhone = (selectedMessage?.phone || "").replace(/\D/g, "");

  return (
    <AdminShell active="/admin/messages">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">
              رسائل تواصل معنا
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              استفسارات الزوار، طلبات الدعم الفني، والملاحظات المرسلة من الصفحة الرئيسية.
            </p>
          </div>
          <button
            type="button"
            onClick={reloadMessages}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث الرسائل
          </button>
        </div>

        {/* فلاتر الحالة */}
        <div className="mt-5 flex flex-wrap gap-2">
          {(
            [
              ["new", `جديد (${counts.new})`],
              ["read", `مقروء (${counts.read})`],
              ["replied", `تم الرد (${counts.replied})`],
              ["archived", `مؤرشف (${counts.archived})`],
              ["all", `الكل (${counts.all})`],
            ] as Array<[MessageFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                filter === key
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* جدول مضغوط بصف واحد لكل رسالة */}
        <Card className="mt-5 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm font-bold text-slate-400">
              جارٍ تحميل الرسائل...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-400">
              <Mail size={36} className="text-slate-200" />
              <p className="text-sm font-bold">
                لا توجد رسائل في هذا التصنيف حالياً.
              </p>
            </div>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-right text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">المرسل</th>
                    <th className="px-4 py-3">الموضوع</th>
                    <th className="px-4 py-3">الرسالة</th>
                    <th className="px-4 py-3">التاريخ</th>
                    <th className="px-4 py-3">الحالة</th>
                    <th className="px-4 py-3 text-left">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedMessages.map((msg) => (
                    <tr
                      key={msg.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <p className="font-black text-slate-900">{msg.name}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400" dir="ltr">
                          {msg.phone || msg.email || "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-slate-700 whitespace-nowrap">
                        {msg.subject || "استفسار عام"}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-xs text-slate-500">
                        <p className="truncate">{msg.message}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateAr(msg.created_at)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {statusBadge(msg.status)}
                      </td>
                      <td className="px-4 py-3 text-left whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedId(msg.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition cursor-pointer"
                        >
                          <Eye size={14} />
                          عرض الرسالة
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              totalItems={filtered.length}
              page={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
            </>
          )}
        </Card>
      </div>

      {/* نافذة عرض الرسالة (لا تغلق بالنقر خارجها) */}
      {selectedMessage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          dir="rtl"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-black text-slate-900">
                  تفاصيل الرسالة
                </h2>
                {statusBadge(selectedMessage.status)}
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                aria-label="إغلاق"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              <div className="grid gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-4 text-xs sm:grid-cols-2">
                <div>
                  <p className="text-slate-400">المرسل</p>
                  <p className="mt-0.5 text-sm font-black text-slate-900">
                    {selectedMessage.name}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">نوع الرسالة</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-800">
                    {selectedMessage.subject || "استفسار عام"}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">رقم الهاتف</p>
                  <p className="mt-0.5 font-bold text-slate-800" dir="ltr">
                    {selectedMessage.phone || "غير مسجل"}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">البريد الإلكتروني</p>
                  <p className="mt-0.5 font-bold text-slate-800" dir="ltr">
                    {selectedMessage.email || "غير مسجل"}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-slate-400">تاريخ الإرسال</p>
                  <p className="mt-0.5 font-bold text-slate-700">
                    {formatDateTimeAr(selectedMessage.created_at)}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-bold text-slate-500">نص الرسالة</p>
                <div className="mt-2 whitespace-pre-wrap rounded-2xl border border-slate-200 bg-white p-4 text-sm leading-7 text-slate-800">
                  {selectedMessage.message}
                </div>
              </div>

              {/* اختصارات الرد */}
              {(selectedCleanPhone || selectedMessage.email) && (
                <div className="flex flex-wrap gap-2">
                  {selectedCleanPhone && (
                    <a
                      href={`https://wa.me/${selectedCleanPhone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition"
                    >
                      <MessageCircle size={15} /> رد عبر واتساب
                    </a>
                  )}
                  {selectedMessage.email && (
                    <a
                      href={`mailto:${selectedMessage.email}?subject=${encodeURIComponent(
                        `رد بخصوص: ${selectedMessage.subject || "تواصلك مع سلتك"}`
                      )}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-700 hover:bg-sky-100 transition"
                    >
                      <Mail size={15} /> رد عبر البريد الإلكتروني
                    </a>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-6 py-4">
              <div className="flex flex-wrap gap-2">
                {selectedMessage.status !== "read" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={updatingStatus !== null}
                    onClick={() => handleUpdateStatus(selectedMessage.id, "read")}
                  >
                    <MailOpen size={14} />
                    {updatingStatus === "read" ? "جارٍ الحفظ..." : "تمت القراءة"}
                  </Button>
                )}
                {selectedMessage.status !== "replied" && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={updatingStatus !== null}
                    onClick={() =>
                      handleUpdateStatus(selectedMessage.id, "replied")
                    }
                  >
                    <CheckCheck size={14} />
                    {updatingStatus === "replied" ? "جارٍ الحفظ..." : "تم الرد"}
                  </Button>
                )}
                {selectedMessage.status !== "archived" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={updatingStatus !== null}
                    onClick={() =>
                      handleUpdateStatus(selectedMessage.id, "archived")
                    }
                  >
                    <Archive size={14} />
                    {updatingStatus === "archived" ? "جارٍ الحفظ..." : "أرشفة"}
                  </Button>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSelectedId(null)}
              >
                إغلاق
              </Button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
