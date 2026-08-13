"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Redirect legacy /auth route to /login
export default function AuthRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/login");
  }, [router]);

  return null;
}
