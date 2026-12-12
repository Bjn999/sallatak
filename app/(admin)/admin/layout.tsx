import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AdminProvider } from "@/components/admin/admin-context";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, email, role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "admin") {
    redirect("/dashboard");
  }

  const [{ count: pendingDeposits }, { count: newMessages }] =
    await Promise.all([
      supabase
        .from("deposit_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      supabase
        .from("contact_messages")
        .select("id", { count: "exact", head: true })
        .eq("status", "new"),
    ]);

  return (
    <AdminProvider
      key={user.id}
      initialAdmin={{
        id: user.id,
        email: profile?.email || user.email || "",
        fullName: profile?.full_name || "مدير النظام",
      }}
      initialBadges={{
        pendingDeposits: pendingDeposits ?? 0,
        newMessages: newMessages ?? 0,
      }}
    >
      {children}
    </AdminProvider>
  );
}
