"use client";

import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function TenantLogin() {
  const { subdomain } = useParams<{ subdomain: string }>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  // إذا كان مسجل الدخول ويملك هذا المتجر، وجّهه مباشرة
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return;
      const { data: store } = await supabase
        .from("stores")
        .select("slug")
        .eq("owner_id", user.id)
        .single();
      if (store && store.slug === subdomain) {
        router.replace("/dashboard");
      }
    });
  }, [router, subdomain]);


  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    
    try {
      const supabase = createClient();

      // 1. تسجيل الدخول
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (authError || !authData.user) {
        setError("بيانات الدخول غير صحيحة");
        setLoading(false);
        return;
      }

      // 2. التحقق من الملكية للنطاق الفرعي الحالي
      const { data: store } = await supabase
        .from("stores")
        .select("slug")
        .eq("owner_id", authData.user.id)
        .single();

      if (!store || store.slug !== subdomain) {
        // حساب صحيح لكنه لا يملك هذا المتجر
        await supabase.auth.signOut();
        setError("بيانات الدخول غير صحيحة");
        setLoading(false);
        return;
      }

      // 3. نجاح - توجيه للوحة التحكم
      router.push("/dashboard");
      
    } catch (err) {
      console.error(err);
      setError("حدث خطأ غير متوقع");
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-slate-50 flex items-center justify-center p-5 relative overflow-hidden" dir="rtl">
      {/* Decorative background elements */}
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-emerald-200/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-teal-200/30 rounded-full blur-3xl pointer-events-none" />

      <div className="bg-white/70 backdrop-blur-xl rounded-3xl p-8 md:p-12 w-full max-w-md shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5 relative z-10 transition-all duration-300 hover:shadow-emerald-900/10">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-black text-slate-900">تسجيل الدخول</h1>
          <p className="mt-2 text-sm text-slate-500">
            لإدارة متجر <span className="font-bold text-emerald-600">{subdomain}</span>
          </p>
        </div>
        
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5">البريد الإلكتروني</label>
            <input 
              type="email" 
              required
              value={email} 
              onChange={(e) => setEmail(e.target.value)} 
              placeholder="name@example.com"
              dir="ltr"
              className="w-full h-11 px-4 rounded-xl border border-slate-200 focus:outline-emerald-500 focus:border-emerald-500 text-left"
            />
          </div>
          
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5 relative">
              <div className="flex items-center justify-between">
                <span>كلمة المرور</span>
                <Link href="/forgot-password" className="text-xs font-normal text-emerald-600 hover:text-emerald-700 hover:underline transition-colors">
                  نسيت كلمة المرور؟
                </Link>
              </div>
            </label>
            <input 
              type="password" 
              required
              value={password} 
              onChange={(e) => setPassword(e.target.value)} 
              placeholder="••••••••"
              dir="ltr"
              className="w-full h-11 px-4 rounded-xl border border-slate-200 focus:outline-emerald-500 focus:border-emerald-500 text-left"
            />
          </div>
          
          {error && (
            <div className="bg-rose-50 text-rose-600 text-sm font-bold p-3 rounded-xl border border-rose-100">
              {error}
            </div>
          )}
          
          <Button 
            type="submit" 
            className="w-full h-12 text-md font-bold mt-2" 
            disabled={loading}
          >
            {loading ? "جاري التحقق..." : "دخول للوحة التحكم"}
          </Button>
        </form>
      </div>
    </main>
  );
}
